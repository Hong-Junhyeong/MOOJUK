begin;

alter table public.fine_charges add column if not exists activated_at timestamptz;
update public.fine_charges set activated_at = created_at where activated_at is null;
alter table public.fine_charges alter column activated_at set default now();
alter table public.fine_charges alter column activated_at set not null;

create table public.fine_payment_refunds (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.members(id) on delete restrict,
  amount bigint not null check(amount > 0 and amount = trunc(amount)),
  note text not null default '',
  idempotency_key uuid not null unique,
  refunded_by uuid not null default auth.uid() references public.profiles(id),
  refunded_at timestamptz not null default now()
);

create table public.fine_refund_allocations (
  refund_id uuid not null references public.fine_payment_refunds(id) on delete restrict,
  fine_charge_id uuid not null references public.fine_charges(id) on delete restrict,
  amount bigint not null check(amount > 0),
  primary key(refund_id,fine_charge_id)
);

create table public.finance_transaction_revisions (
  id uuid primary key default gen_random_uuid(),
  transaction_id uuid not null references public.finance_transactions(id) on delete restrict,
  action text not null check(action in ('edit','void')),
  previous jsonb not null,
  changed_by uuid not null default auth.uid() references public.profiles(id),
  changed_at timestamptz not null default now()
);

create table public.opening_balance_history (
  id uuid primary key default gen_random_uuid(),
  previous_amount bigint not null check(previous_amount >= 0),
  new_amount bigint not null check(new_amount >= 0),
  changed_by uuid not null default auth.uid() references public.profiles(id),
  changed_at timestamptz not null default now()
);

-- Earlier versions represented opening-balance changes as income or expense.
-- Keep those records for audit, but void them so the setting is the only source of truth.
update public.finance_transactions
set status = 'voided', voided_at = coalesce(voided_at, now()), voided_by = coalesce(voided_by, auth.uid())
where category = 'Opening balance' and status = 'confirmed';

create or replace function public.sync_fine_charge() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'absent' then
    insert into public.fine_charges(attendance_id, member_id, fine_date, amount, voided_at, activated_at)
    values(new.id, new.member_id, new.attendance_date, 5000, null, now())
    on conflict(attendance_id) do update
      set member_id = excluded.member_id,
          fine_date = excluded.fine_date,
          activated_at = case when public.fine_charges.voided_at is not null then now() else public.fine_charges.activated_at end,
          voided_at = null;
  else
    update public.fine_charges
    set voided_at = coalesce(voided_at, now())
    where attendance_id = new.id;
  end if;
  return new;
end $$;

create or replace view public.fine_charge_summary as
select fc.id,fc.member_id,fc.fine_date,fc.amount,
  greatest(coalesce((select sum(a.amount) from public.fine_payment_allocations a where a.fine_charge_id=fc.id),0)-coalesce((select sum(r.amount) from public.fine_refund_allocations r where r.fine_charge_id=fc.id),0),0)::bigint paid,
  case when fc.voided_at is not null then 0 else greatest(fc.amount-coalesce((select sum(a.amount) from public.fine_payment_allocations a where a.fine_charge_id=fc.id),0)+coalesce((select sum(r.amount) from public.fine_refund_allocations r where r.fine_charge_id=fc.id),0),0) end::bigint outstanding,
  (fc.voided_at is not null) voided,
  fc.created_at,
  fc.activated_at
from public.fine_charges fc;

create or replace view public.member_fine_summary as
select m.id member_id,
  coalesce((
    select sum(fc.amount)
    from public.fine_charges fc
    where fc.member_id=m.id
      and fc.voided_at is null
      and fc.activated_at > coalesce((
        select max(fr.created_at)
        from public.fine_resets fr
        where fr.member_id=m.id or fr.member_id is null
      ),'-infinity'::timestamptz)
  ),0)::bigint accumulated_fine,
  coalesce((select sum(v.outstanding) from public.fine_charge_summary v where v.member_id=m.id and not v.voided),0)::bigint outstanding_fine,
  greatest(
    coalesce((select sum(v.paid) from public.fine_charge_summary v where v.member_id=m.id and v.voided),0),
    0
  )::bigint refundable_fine
from public.members m;

create or replace function public.record_fine_payment(p_member_id uuid,p_amount bigint,p_note text,p_idempotency_key uuid) returns uuid language plpgsql security definer set search_path = public as $$
declare v_payment_id uuid; v_remaining bigint := p_amount; v_outstanding bigint; v_apply bigint; rec record;
begin
  if not (public.can_manage('finance') or public.can_manage('attendance')) then raise exception 'Not authorized to record fine payments'; end if;
  if p_amount <= 0 then raise exception 'Payment must be positive'; end if;
  select coalesce(sum(v.outstanding),0) into v_outstanding from public.fine_charge_summary v where v.member_id=p_member_id and not v.voided;
  if p_amount > v_outstanding then raise exception 'Payment exceeds outstanding fine balance'; end if;
  insert into public.fine_payments(member_id,amount,note,idempotency_key)
  values(p_member_id,p_amount,coalesce(p_note,''),p_idempotency_key) returning id into v_payment_id;
  for rec in select v.id,v.outstanding from public.fine_charge_summary v join public.fine_charges fc on fc.id=v.id where v.member_id=p_member_id and not v.voided and v.outstanding>0 order by v.fine_date,fc.created_at for update of fc loop
    exit when v_remaining=0;
    v_apply := least(v_remaining,rec.outstanding);
    insert into public.fine_payment_allocations(payment_id,fine_charge_id,amount) values(v_payment_id,rec.id,v_apply);
    v_remaining := v_remaining-v_apply;
  end loop;
  insert into public.finance_transactions(direction,fund,amount,category,description,source_type,source_id,idempotency_key)
  values('income','general',p_amount,'Fine payment',coalesce(nullif(trim(p_note),''),'Fine payment'),'fine_payment',v_payment_id,p_idempotency_key);
  return v_payment_id;
exception when unique_violation then
  select id into v_payment_id from public.fine_payments where idempotency_key=p_idempotency_key;
  return v_payment_id;
end $$;

create or replace function public.set_opening_balance(p_amount bigint) returns void language plpgsql security definer set search_path = public as $$
declare v_previous bigint;
begin
  if not public.is_admin() then raise exception 'Only administrators can set the opening balance'; end if;
  if p_amount < 0 then raise exception 'Opening balance cannot be negative'; end if;
  select coalesce((value #>> '{}')::bigint,0) into v_previous from public.app_settings where key='opening_balance' for update;
  if p_amount <> v_previous then
    insert into public.opening_balance_history(previous_amount,new_amount) values(v_previous,p_amount);
  end if;
  insert into public.app_settings(key,value,updated_by,updated_at) values('opening_balance',to_jsonb(p_amount),auth.uid(),now())
  on conflict(key) do update set value=excluded.value,updated_by=excluded.updated_by,updated_at=excluded.updated_at;
end $$;

create or replace function public.edit_finance_transaction(p_transaction_id uuid,p_occurred_on date,p_amount bigint,p_description text) returns void language plpgsql security definer set search_path = public as $$
declare v_old public.finance_transactions%rowtype;
begin
  if not public.can_manage('finance') then raise exception 'Not authorized to edit transactions'; end if;
  if p_amount <= 0 then raise exception 'Amount must be positive'; end if;
  if length(trim(p_description)) = 0 then raise exception 'Description is required'; end if;
  select * into v_old from public.finance_transactions where id=p_transaction_id for update;
  if not found or v_old.status <> 'confirmed' or v_old.source_type is not null then raise exception 'Only confirmed manual transactions can be edited'; end if;
  insert into public.finance_transaction_revisions(transaction_id,action,previous)
  values(v_old.id,'edit',jsonb_build_object('occurred_on',v_old.occurred_on,'amount',v_old.amount,'description',v_old.description));
  update public.finance_transactions set occurred_on=p_occurred_on,amount=p_amount,description=trim(p_description) where id=p_transaction_id;
end $$;

create or replace function public.void_finance_transaction(p_transaction_id uuid) returns void language plpgsql security definer set search_path = public as $$
declare v_old public.finance_transactions%rowtype;
begin
  if not public.can_manage('finance') then raise exception 'Not authorized to void transactions'; end if;
  select * into v_old from public.finance_transactions where id=p_transaction_id for update;
  if not found or v_old.source_type is not null or v_old.status <> 'confirmed' then raise exception 'Transaction cannot be voided'; end if;
  insert into public.finance_transaction_revisions(transaction_id,action,previous) values(v_old.id,'void',to_jsonb(v_old));
  update public.finance_transactions set status='voided',voided_at=now(),voided_by=auth.uid() where id=p_transaction_id;
end $$;

create or replace function public.record_fine_refund(p_member_id uuid,p_amount bigint,p_note text,p_idempotency_key uuid) returns uuid language plpgsql security definer set search_path = public as $$
declare v_refund_id uuid; v_refundable bigint; v_remaining bigint := p_amount; v_apply bigint; rec record;
begin
  if not public.can_manage('finance') then raise exception 'Not authorized to record fine refunds'; end if;
  if p_amount <= 0 then raise exception 'Refund must be positive'; end if;
  select coalesce(sum(v.paid),0) into v_refundable from public.fine_charge_summary v where v.member_id=p_member_id and v.voided;
  if p_amount > v_refundable then raise exception 'Refund exceeds the available fine adjustment'; end if;
  insert into public.fine_payment_refunds(member_id,amount,note,idempotency_key)
  values(p_member_id,p_amount,coalesce(p_note,''),p_idempotency_key) returning id into v_refund_id;
  for rec in select v.id,v.paid from public.fine_charge_summary v join public.fine_charges fc on fc.id=v.id where v.member_id=p_member_id and v.voided and v.paid>0 order by v.fine_date,fc.created_at for update of fc loop
    exit when v_remaining=0;
    v_apply := least(v_remaining,rec.paid);
    insert into public.fine_refund_allocations(refund_id,fine_charge_id,amount) values(v_refund_id,rec.id,v_apply);
    v_remaining := v_remaining-v_apply;
  end loop;
  insert into public.finance_transactions(direction,fund,amount,category,description,source_type,source_id,idempotency_key)
  values('expense','general',p_amount,'Fine refund',coalesce(nullif(trim(p_note),''),'Fine refund'),'fine_refund',v_refund_id,p_idempotency_key);
  return v_refund_id;
exception when unique_violation then
  select id into v_refund_id from public.fine_payment_refunds where idempotency_key=p_idempotency_key;
  return v_refund_id;
end $$;

alter table public.fine_payment_refunds enable row level security;
alter table public.fine_refund_allocations enable row level security;
alter table public.finance_transaction_revisions enable row level security;
alter table public.opening_balance_history enable row level security;

create policy fine_refunds_private on public.fine_payment_refunds for select to authenticated using(public.can_manage('finance') or public.can_manage('attendance'));
create policy fine_refund_allocations_private on public.fine_refund_allocations for select to authenticated using(public.can_manage('finance') or public.can_manage('attendance'));
create policy revisions_private on public.finance_transaction_revisions for select to authenticated using(public.can_manage('finance'));
create policy opening_history_private on public.opening_balance_history for select to authenticated using(public.is_admin());

revoke all on function public.edit_finance_transaction(uuid,date,bigint,text) from public;
grant execute on function public.edit_finance_transaction(uuid,date,bigint,text) to authenticated;
revoke all on function public.record_fine_refund(uuid,bigint,text,uuid) from public;
grant execute on function public.record_fine_refund(uuid,bigint,text,uuid) to authenticated;

commit;
