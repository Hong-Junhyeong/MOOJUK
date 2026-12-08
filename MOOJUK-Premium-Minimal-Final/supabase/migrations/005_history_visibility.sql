begin;

-- Financial validity and user-facing history visibility are independent.
alter table public.finance_transactions add column if not exists history_visibility text not null default 'visible';
alter table public.fine_payments add column if not exists history_visibility text not null default 'visible';
alter table public.fine_payment_refunds add column if not exists history_visibility text not null default 'visible';

alter table public.finance_transactions drop constraint if exists finance_transactions_history_visibility_check;
alter table public.fine_payments drop constraint if exists fine_payments_history_visibility_check;
alter table public.fine_payment_refunds drop constraint if exists fine_payment_refunds_history_visibility_check;
alter table public.finance_transactions add constraint finance_transactions_history_visibility_check check(history_visibility in ('visible','trash','hidden'));
alter table public.fine_payments add constraint fine_payments_history_visibility_check check(history_visibility in ('visible','trash','hidden'));
alter table public.fine_payment_refunds add constraint fine_payment_refunds_history_visibility_check check(history_visibility in ('visible','trash','hidden'));

create table if not exists public.history_visibility_revisions (
  id uuid primary key default gen_random_uuid(),
  record_type text not null check(record_type in ('payment','refund','transaction')),
  record_id uuid not null,
  previous_visibility text not null check(previous_visibility in ('visible','trash','hidden')),
  new_visibility text not null check(new_visibility in ('visible','trash','hidden')),
  changed_by uuid not null default auth.uid() references public.profiles(id),
  changed_at timestamptz not null default now()
);

create or replace function public.set_financial_history_visibility(p_record_type text,p_record_id uuid,p_visibility text) returns void language plpgsql security definer set search_path=public as $$
declare v_previous text; v_source_type text; v_source_id uuid;
begin
  if not public.can_manage('finance') then raise exception 'Not authorized to manage financial history'; end if;
  if p_record_type not in ('payment','refund','transaction') then raise exception 'Invalid history record type'; end if;
  if p_visibility not in ('visible','trash','hidden') then raise exception 'Invalid history visibility'; end if;

  if p_record_type='payment' then
    select history_visibility into v_previous from public.fine_payments where id=p_record_id for update;
    if not found then raise exception 'Payment history record not found'; end if;
    update public.fine_payments set history_visibility=p_visibility where id=p_record_id;
    update public.finance_transactions set history_visibility=p_visibility where source_type='fine_payment' and source_id=p_record_id;
  elsif p_record_type='refund' then
    select history_visibility into v_previous from public.fine_payment_refunds where id=p_record_id for update;
    if not found then raise exception 'Refund history record not found'; end if;
    update public.fine_payment_refunds set history_visibility=p_visibility where id=p_record_id;
    update public.finance_transactions set history_visibility=p_visibility where source_type='fine_refund' and source_id=p_record_id;
  else
    select history_visibility,source_type,source_id into v_previous,v_source_type,v_source_id from public.finance_transactions where id=p_record_id for update;
    if not found then raise exception 'Transaction history record not found'; end if;
    update public.finance_transactions set history_visibility=p_visibility where id=p_record_id;
    if v_source_type='fine_payment' and v_source_id is not null then update public.fine_payments set history_visibility=p_visibility where id=v_source_id; end if;
    if v_source_type='fine_refund' and v_source_id is not null then update public.fine_payment_refunds set history_visibility=p_visibility where id=v_source_id; end if;
  end if;

  if v_previous <> p_visibility then
    insert into public.history_visibility_revisions(record_type,record_id,previous_visibility,new_visibility) values(p_record_type,p_record_id,v_previous,p_visibility);
  end if;
end $$;

-- The earlier global test reset was not part of the intended history workflow.
drop function if exists public.reset_test_data();
delete from public.app_settings where key='environment';

alter table public.history_visibility_revisions enable row level security;
create policy history_visibility_private on public.history_visibility_revisions for select to authenticated using(public.can_manage('finance'));

revoke all on function public.set_financial_history_visibility(text,uuid,text) from public;
grant execute on function public.set_financial_history_visibility(text,uuid,text) to authenticated;

commit;
