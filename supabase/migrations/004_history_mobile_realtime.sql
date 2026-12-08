begin;

-- History is retained and marked inactive instead of being physically destroyed.
alter table public.attendance add column if not exists cleared_at timestamptz;
alter table public.attendance add column if not exists cleared_by uuid references public.profiles(id);
alter table public.fine_payments add column if not exists status public.record_status not null default 'confirmed';
alter table public.fine_payments add column if not exists voided_at timestamptz;
alter table public.fine_payments add column if not exists voided_by uuid references public.profiles(id);
alter table public.fine_payment_refunds add column if not exists status public.record_status not null default 'confirmed';
alter table public.fine_payment_refunds add column if not exists voided_at timestamptz;
alter table public.fine_payment_refunds add column if not exists voided_by uuid references public.profiles(id);

create table if not exists public.fine_history_revisions (
  id uuid primary key default gen_random_uuid(),
  record_type text not null check(record_type in ('payment','refund')),
  record_id uuid not null,
  action text not null check(action in ('void','correct')),
  previous jsonb not null,
  changed_by uuid not null default auth.uid() references public.profiles(id),
  changed_at timestamptz not null default now()
);

-- Only allocations owned by active payment/refund records affect a charge.
create or replace view public.fine_charge_summary as
select fc.id,fc.member_id,fc.fine_date,fc.amount,
  greatest(
    coalesce((select sum(a.amount) from public.fine_payment_allocations a join public.fine_payments p on p.id=a.payment_id where a.fine_charge_id=fc.id and p.status='confirmed'),0)
    - coalesce((select sum(r.amount) from public.fine_refund_allocations r join public.fine_payment_refunds f on f.id=r.refund_id where r.fine_charge_id=fc.id and f.status='confirmed'),0),
    0
  )::bigint paid,
  case when fc.voided_at is not null then 0 else greatest(
    fc.amount
    - coalesce((select sum(a.amount) from public.fine_payment_allocations a join public.fine_payments p on p.id=a.payment_id where a.fine_charge_id=fc.id and p.status='confirmed'),0)
    + coalesce((select sum(r.amount) from public.fine_refund_allocations r join public.fine_payment_refunds f on f.id=r.refund_id where r.fine_charge_id=fc.id and f.status='confirmed'),0),
    0
  ) end::bigint outstanding,
  (fc.voided_at is not null) voided,
  fc.created_at,
  fc.activated_at
from public.fine_charges fc;

create or replace view public.member_fine_summary as
select m.id member_id,
  coalesce((select sum(fc.amount) from public.fine_charges fc where fc.member_id=m.id and fc.voided_at is null and fc.activated_at > coalesce((select max(fr.created_at) from public.fine_resets fr where fr.member_id=m.id or fr.member_id is null),'-infinity'::timestamptz)),0)::bigint accumulated_fine,
  coalesce((select sum(v.outstanding) from public.fine_charge_summary v where v.member_id=m.id and not v.voided),0)::bigint outstanding_fine,
  coalesce((select sum(v.paid) from public.fine_charge_summary v where v.member_id=m.id and v.voided),0)::bigint refundable_fine
from public.members m;

create or replace function public.set_attendance_status(p_member_id uuid,p_attendance_date date,p_status public.attendance_status) returns void language plpgsql security definer set search_path=public as $$
begin
  if not public.can_manage('attendance') then raise exception 'Not authorized to manage attendance'; end if;
  if not exists(select 1 from public.members where id=p_member_id and active) then raise exception 'Active member not found'; end if;
  insert into public.attendance(member_id,attendance_date,status) values(p_member_id,p_attendance_date,p_status)
  on conflict(member_id,attendance_date) do update set status=excluded.status,cleared_at=null,cleared_by=null,updated_at=now();
end $$;

create or replace function public.set_all_present(p_attendance_date date) returns void language plpgsql security definer set search_path=public as $$
begin
  if not public.can_manage('attendance') then raise exception 'Not authorized to manage attendance'; end if;
  insert into public.attendance(member_id,attendance_date,status)
  select id,p_attendance_date,'present'::public.attendance_status from public.members where active
  on conflict(member_id,attendance_date) do update set status='present',cleared_at=null,cleared_by=null,updated_at=now();
end $$;

create or replace function public.clear_attendance(p_member_id uuid,p_attendance_date date) returns void language plpgsql security definer set search_path=public as $$
declare v_attendance_id uuid;
begin
  if not public.can_manage('attendance') then raise exception 'Not authorized to clear attendance'; end if;
  select id into v_attendance_id from public.attendance where member_id=p_member_id and attendance_date=p_attendance_date and cleared_at is null for update;
  if not found then return; end if;
  update public.fine_charges set voided_at=coalesce(voided_at,now()) where attendance_id=v_attendance_id;
  update public.attendance set cleared_at=now(),cleared_by=auth.uid(),updated_at=now() where id=v_attendance_id;
end $$;

create or replace function public.clear_attendance_date(p_attendance_date date) returns void language plpgsql security definer set search_path=public as $$
begin
  if not public.can_manage('attendance') then raise exception 'Not authorized to clear attendance'; end if;
  update public.fine_charges fc set voided_at=coalesce(fc.voided_at,now())
  from public.attendance a where a.id=fc.attendance_id and a.attendance_date=p_attendance_date and a.cleared_at is null;
  update public.attendance set cleared_at=now(),cleared_by=auth.uid(),updated_at=now() where attendance_date=p_attendance_date and cleared_at is null;
end $$;

create or replace function public.cancel_fine_payment(p_payment_id uuid,p_action text default 'void') returns void language plpgsql security definer set search_path=public as $$
declare v_payment public.fine_payments%rowtype;
begin
  if not public.can_manage('finance') then raise exception 'Not authorized to cancel payments'; end if;
  if p_action not in ('void','correct') then raise exception 'Invalid history action'; end if;
  select * into v_payment from public.fine_payments where id=p_payment_id for update;
  if not found or v_payment.status<>'confirmed' then raise exception 'Payment is already cancelled or missing'; end if;
  if exists(
    select 1 from public.fine_payment_allocations pa
    join public.fine_refund_allocations ra on ra.fine_charge_id=pa.fine_charge_id
    join public.fine_payment_refunds r on r.id=ra.refund_id and r.status='confirmed'
    where pa.payment_id=p_payment_id
  ) then raise exception 'Cancel the related refund before cancelling this payment'; end if;
  insert into public.fine_history_revisions(record_type,record_id,action,previous) values('payment',p_payment_id,p_action,to_jsonb(v_payment));
  update public.fine_payments set status='voided',voided_at=now(),voided_by=auth.uid() where id=p_payment_id;
  update public.finance_transactions set status='voided',voided_at=now(),voided_by=auth.uid() where source_type='fine_payment' and source_id=p_payment_id and status='confirmed';
end $$;

create or replace function public.correct_fine_payment(p_payment_id uuid,p_amount bigint,p_note text,p_idempotency_key uuid) returns uuid language plpgsql security definer set search_path=public as $$
declare v_member_id uuid; v_new_id uuid;
begin
  if not public.can_manage('finance') then raise exception 'Not authorized to correct payments'; end if;
  select member_id into v_member_id from public.fine_payments where id=p_payment_id and status='confirmed';
  if not found then raise exception 'Active payment not found'; end if;
  perform public.cancel_fine_payment(p_payment_id,'correct');
  v_new_id := public.record_fine_payment(v_member_id,p_amount,p_note,p_idempotency_key);
  return v_new_id;
end $$;

create or replace function public.cancel_fine_refund(p_refund_id uuid,p_action text default 'void') returns void language plpgsql security definer set search_path=public as $$
declare v_refund public.fine_payment_refunds%rowtype;
begin
  if not public.can_manage('finance') then raise exception 'Not authorized to cancel refunds'; end if;
  if p_action not in ('void','correct') then raise exception 'Invalid history action'; end if;
  select * into v_refund from public.fine_payment_refunds where id=p_refund_id for update;
  if not found or v_refund.status<>'confirmed' then raise exception 'Refund is already cancelled or missing'; end if;
  insert into public.fine_history_revisions(record_type,record_id,action,previous) values('refund',p_refund_id,p_action,to_jsonb(v_refund));
  update public.fine_payment_refunds set status='voided',voided_at=now(),voided_by=auth.uid() where id=p_refund_id;
  update public.finance_transactions set status='voided',voided_at=now(),voided_by=auth.uid() where source_type='fine_refund' and source_id=p_refund_id and status='confirmed';
end $$;

create or replace function public.correct_fine_refund(p_refund_id uuid,p_amount bigint,p_note text,p_idempotency_key uuid) returns uuid language plpgsql security definer set search_path=public as $$
declare v_member_id uuid; v_new_id uuid;
begin
  if not public.can_manage('finance') then raise exception 'Not authorized to correct refunds'; end if;
  select member_id into v_member_id from public.fine_payment_refunds where id=p_refund_id and status='confirmed';
  if not found then raise exception 'Active refund not found'; end if;
  perform public.cancel_fine_refund(p_refund_id,'correct');
  v_new_id := public.record_fine_refund(v_member_id,p_amount,p_note,p_idempotency_key);
  return v_new_id;
end $$;

alter table public.fine_history_revisions enable row level security;
create policy fine_history_private on public.fine_history_revisions for select to authenticated using(public.can_manage('finance') or public.can_manage('attendance'));

revoke all on function public.clear_attendance(uuid,date) from public;
revoke all on function public.clear_attendance_date(date) from public;
revoke all on function public.cancel_fine_payment(uuid,text) from public;
revoke all on function public.correct_fine_payment(uuid,bigint,text,uuid) from public;
revoke all on function public.cancel_fine_refund(uuid,text) from public;
revoke all on function public.correct_fine_refund(uuid,bigint,text,uuid) from public;
grant execute on function public.clear_attendance(uuid,date) to authenticated;
grant execute on function public.clear_attendance_date(date) to authenticated;
grant execute on function public.cancel_fine_payment(uuid,text) to authenticated;
grant execute on function public.correct_fine_payment(uuid,bigint,text,uuid) to authenticated;
grant execute on function public.cancel_fine_refund(uuid,text) to authenticated;
grant execute on function public.correct_fine_refund(uuid,bigint,text,uuid) to authenticated;

-- Realtime must publish base-table changes; clients refresh all derived views after an event.
do $$
declare t text;
begin
  foreach t in array array['members','attendance','fine_charges','fine_resets','fine_payments','fine_payment_refunds','finance_transactions','app_settings','notices','podium_announcements','cleaning_areas','cleaning_tasks','academic_assignments','academic_completions']
  loop
    if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename=t) then
      execute format('alter publication supabase_realtime add table public.%I',t);
    end if;
  end loop;
end $$;

commit;
