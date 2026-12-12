begin;

-- Retire future attendance fines without touching historical charges or payments.
drop trigger if exists attendance_fine_sync on public.attendance;
create or replace function public.sync_fine_charge() returns trigger language plpgsql security definer set search_path=public as $$
begin
  return new;
end $$;
create or replace function public.clear_attendance(p_member_id uuid,p_attendance_date date) returns void language plpgsql security definer set search_path=public as $$
begin
  if not public.can_manage('attendance') then raise exception 'Not authorized'; end if;
  update public.attendance set cleared_at=now(),cleared_by=auth.uid(),updated_at=now()
  where member_id=p_member_id and attendance_date=p_attendance_date and cleared_at is null;
end $$;
create or replace function public.clear_attendance_date(p_attendance_date date) returns void language plpgsql security definer set search_path=public as $$
begin
  if not public.can_manage('attendance') then raise exception 'Not authorized'; end if;
  update public.attendance set cleared_at=now(),cleared_by=auth.uid(),updated_at=now()
  where attendance_date=p_attendance_date and cleared_at is null;
end $$;
-- Previously granted fine entry points are closed; historical records remain untouched.
revoke execute on function public.record_fine_payment(uuid,bigint,text,uuid) from authenticated;
revoke execute on function public.record_fine_refund(uuid,bigint,text,uuid) from authenticated;
revoke execute on function public.correct_fine_payment(uuid,bigint,text,uuid) from authenticated;
revoke execute on function public.correct_fine_refund(uuid,bigint,text,uuid) from authenticated;
revoke execute on function public.cancel_fine_payment(uuid,text) from authenticated;
revoke execute on function public.cancel_fine_refund(uuid,text) from authenticated;
revoke execute on function public.reset_accumulated_fines(uuid) from authenticated;
revoke execute on function public.set_financial_history_visibility(text,uuid,text) from authenticated;
revoke execute on function public.set_payment_history_visibility_bulk(uuid[],text) from authenticated;
revoke all on function public.sync_fine_charge() from public,anon,authenticated;

alter table public.finance_transactions add column if not exists note text not null default '';
create table public.finance_month_resets (
  id uuid primary key default gen_random_uuid(),
  month_start date not null check (extract(day from month_start)=1),
  cutoff_at timestamptz not null default clock_timestamp(),
  reset_by uuid not null default auth.uid() references public.profiles(id)
);
create index finance_month_resets_month_cutoff on public.finance_month_resets(month_start,cutoff_at desc);
alter table public.finance_month_resets enable row level security;
create policy finance_month_resets_read on public.finance_month_resets for select to authenticated using(public.is_authorized());
revoke all on public.finance_month_resets from anon;
grant select on public.finance_month_resets to authenticated;

-- This calculation includes all confirmed general-fund ledger rows, including historical
-- payments and balance adjustments, regardless of month resets or history visibility.
create function public.get_operating_balance() returns bigint language plpgsql stable security definer set search_path=public as $$
declare v_opening bigint; v_net bigint;
begin
  if not public.is_authorized() then raise exception 'Not authorized'; end if;
  select coalesce((value #>> '{}')::bigint,0) into v_opening from public.app_settings where key='opening_balance';
  select coalesce(sum(case when direction='income' then amount else -amount end),0) into v_net
    from public.finance_transactions where fund='general' and status='confirmed'
    and category<>'Opening balance' and source_type is distinct from 'opening_balance';
  return coalesce(v_opening,0)+v_net;
end $$;

create function public.get_household_month(p_month date) returns jsonb language plpgsql stable security definer set search_path=public as $$
declare v_cutoff timestamptz; v_result jsonb;
begin
  if not public.is_authorized() then raise exception 'Not authorized'; end if;
  if p_month is null or extract(day from p_month)<>1 then raise exception 'Select the first day of a month'; end if;
  select max(cutoff_at) into v_cutoff from public.finance_month_resets where month_start=p_month;
  select jsonb_build_object(
    'income',coalesce(sum(amount) filter(where direction='income'),0),
    'expenses',coalesce(sum(amount) filter(where direction='expense'),0),
    'transactions',coalesce(jsonb_agg(to_jsonb(t) order by occurred_on desc,created_at desc,id desc),'[]'::jsonb)) into v_result
  from public.finance_transactions t
  where occurred_on>=p_month and occurred_on<(p_month+interval '1 month')::date
    and fund='general' and status='confirmed' and source_type is null
    and category<>'Opening balance' and history_visibility='visible'
    and (v_cutoff is null or created_at>v_cutoff);
  return v_result;
end $$;

create function public.reset_household_month(p_month date) returns void language plpgsql security definer set search_path=public as $$
begin
  if not public.can_manage('finance') then raise exception 'Not authorized'; end if;
  if p_month is null or extract(day from p_month)<>1 then raise exception 'Select the first day of a month'; end if;
  perform pg_advisory_xact_lock(hashtext('moojuk_household_month'),hashtext(p_month::text));
  insert into public.finance_month_resets(month_start) values(p_month);
end $$;

create function public.add_household_transaction(p_date date,p_direction public.transaction_direction,p_amount bigint,p_description text,p_category text,p_note text,p_key uuid) returns uuid language plpgsql security definer set search_path=public as $$
declare v_id uuid;
begin
  if not public.can_manage('finance') then raise exception 'Not authorized'; end if;
  if p_date is null or p_direction is null or p_amount is null or p_amount<=0 or p_key is null or length(trim(coalesce(p_description,'')))=0 then raise exception 'Date, description and a positive whole-won amount are required'; end if;
  if lower(trim(coalesce(p_category,'')))='opening balance' then raise exception 'Opening balance is not a household category'; end if;
  perform pg_advisory_xact_lock(hashtext('moojuk_household_month'),hashtext(date_trunc('month',p_date)::date::text));
  insert into public.finance_transactions(occurred_on,direction,fund,amount,category,description,note,status,idempotency_key,created_at)
  values(p_date,p_direction,'general',p_amount,coalesce(nullif(trim(p_category),''),'Other'),trim(p_description),coalesce(trim(p_note),''),'confirmed',p_key,clock_timestamp())
  on conflict(idempotency_key) do nothing returning id into v_id;
  if v_id is null then
    select id into v_id from public.finance_transactions where idempotency_key=p_key and source_type is null;
    if v_id is null then raise exception 'Duplicate transaction key'; end if;
  end if;
  return v_id;
end $$;

create function public.edit_household_transaction(p_id uuid,p_date date,p_amount bigint,p_description text,p_category text,p_note text) returns void language plpgsql security definer set search_path=public as $$
declare v_old public.finance_transactions%rowtype;
begin
  if not public.can_manage('finance') then raise exception 'Not authorized'; end if;
  if p_date is null or p_amount is null or p_amount<=0 or length(trim(coalesce(p_description,'')))=0 then raise exception 'Date, description and a positive whole-won amount are required'; end if;
  if lower(trim(coalesce(p_category,'')))='opening balance' then raise exception 'Opening balance is not a household category'; end if;
  select * into v_old from public.finance_transactions where id=p_id for update;
  if not found or v_old.status<>'confirmed' or v_old.source_type is not null or v_old.fund<>'general' then raise exception 'Transaction cannot be edited'; end if;
  insert into public.finance_transaction_revisions(transaction_id,action,previous) values(p_id,'edit',to_jsonb(v_old));
  update public.finance_transactions set occurred_on=p_date,amount=p_amount,description=trim(p_description),category=coalesce(nullif(trim(p_category),''),'Other'),note=coalesce(trim(p_note),'') where id=p_id;
end $$;

-- Direct insertion remains limited to finance managers and ordinary general-fund rows.
drop policy if exists transactions_manage on public.finance_transactions;
create policy transactions_manage on public.finance_transactions for insert to authenticated
  with check(public.can_manage('finance') and fund='general' and source_type is null and status='confirmed' and category<>'Opening balance');

create table public.whereabouts_status (
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  location text not null check(length(trim(location)) between 1 and 120),
  activity text not null check(length(trim(activity)) between 1 and 120),
  updated_at timestamptz not null default now()
);
-- Profile RLS exposes only the caller's own row to ordinary members; this
-- guarded helper checks the status owner's approval without widening profile reads.
create function public.is_approved_whereabouts_owner(p_profile_id uuid) returns boolean
language sql stable security definer set search_path=public as $$
  select public.is_authorized() and exists(
    select 1 from public.profiles p where p.id=p_profile_id and p.account_status='approved'
  )
$$;
alter table public.whereabouts_status enable row level security;
create policy whereabouts_current_read on public.whereabouts_status for select to authenticated
  using(public.is_approved_whereabouts_owner(profile_id) and updated_at>=(((now() at time zone 'Asia/Seoul')::date)::timestamp at time zone 'Asia/Seoul'));
revoke all on public.whereabouts_status from anon;
grant select on public.whereabouts_status to authenticated;

create function public.list_current_whereabouts() returns table(profile_id uuid,display_name text,location text,activity text,updated_at timestamptz) language plpgsql stable security definer set search_path=public as $$
begin
  if not public.is_authorized() then raise exception 'Not authorized'; end if;
  return query select p.id,p.display_name,s.location,s.activity,s.updated_at
  from public.profiles p left join public.whereabouts_status s on s.profile_id=p.id
    and s.updated_at>=(((now() at time zone 'Asia/Seoul')::date)::timestamp at time zone 'Asia/Seoul')
  where p.account_status='approved' order by lower(p.display_name),p.id;
end $$;
create function public.set_my_whereabouts(p_location text,p_activity text) returns void language plpgsql security definer set search_path=public as $$
begin
  if not public.is_authorized() then raise exception 'Not authorized'; end if;
  if length(trim(coalesce(p_location,''))) not between 1 and 120 or length(trim(coalesce(p_activity,''))) not between 1 and 120 then raise exception 'Enter a location and an activity (up to 120 characters each)'; end if;
  insert into public.whereabouts_status(profile_id,location,activity,updated_at) values(auth.uid(),trim(p_location),trim(p_activity),clock_timestamp())
  on conflict(profile_id) do update set location=excluded.location,activity=excluded.activity,updated_at=excluded.updated_at;
end $$;
create function public.clear_my_whereabouts() returns void language plpgsql security definer set search_path=public as $$
begin
  if not public.is_authorized() then raise exception 'Not authorized'; end if;
  delete from public.whereabouts_status where profile_id=auth.uid();
end $$;

create table public.economist_subscription_participants (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid unique references public.profiles(id) on delete set null,
  name text,
  subscribed boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((profile_id is null and name is not null and length(trim(name))>0) or profile_id is not null)
);
create unique index economist_subscription_manual_name on public.economist_subscription_participants(lower(trim(name))) where profile_id is null;
alter table public.economist_subscription_participants enable row level security;
create policy economist_subscription_read on public.economist_subscription_participants for select to authenticated using(public.is_authorized());
revoke all on public.economist_subscription_participants from anon;
grant select on public.economist_subscription_participants to authenticated;

create function public.list_economist_subscriptions() returns table(id uuid,profile_id uuid,name text,subscribed boolean,manual boolean) language plpgsql stable security definer set search_path=public as $$
begin
  if not public.is_authorized() then raise exception 'Not authorized'; end if;
  return query
    select s.id,p.id,p.display_name,coalesce(s.subscribed,false),false
    from public.profiles p left join public.economist_subscription_participants s on s.profile_id=p.id
    where p.account_status='approved'
    union all
    select m.id,null::uuid,m.name,m.subscribed,true
    from public.economist_subscription_participants m where m.profile_id is null;
end $$;
create function public.manage_economist_subscription(p_action text,p_id uuid default null,p_profile_id uuid default null,p_name text default null,p_subscribed boolean default false) returns void language plpgsql security definer set search_path=public as $$
declare v_row public.economist_subscription_participants%rowtype; v_existing uuid;
begin
  if not public.can_manage('academic') then raise exception 'Not authorized'; end if;
  if p_action='add' then
    if length(trim(coalesce(p_name,'')))=0 then raise exception 'Enter a name'; end if;
    if exists(select 1 from public.profiles where account_status='approved' and lower(trim(display_name))=lower(trim(p_name))) then raise exception 'Use the existing account instead'; end if;
    insert into public.economist_subscription_participants(name,subscribed) values(trim(p_name),p_subscribed);
  elsif p_action='toggle' then
    if p_profile_id is not null then
      if not exists(select 1 from public.profiles where id=p_profile_id and account_status='approved') then raise exception 'Approved account not found'; end if;
      insert into public.economist_subscription_participants(profile_id,subscribed) values(p_profile_id,p_subscribed)
      on conflict(profile_id) do update set subscribed=excluded.subscribed,updated_at=now();
    else
      update public.economist_subscription_participants set subscribed=p_subscribed,updated_at=now() where id=p_id and profile_id is null;
      if not found then raise exception 'Person not found'; end if;
    end if;
  elsif p_action='rename' then
    if length(trim(coalesce(p_name,'')))=0 then raise exception 'Enter a name'; end if;
    update public.economist_subscription_participants set name=trim(p_name),updated_at=now() where id=p_id and profile_id is null;
    if not found then raise exception 'Person not found'; end if;
  elsif p_action='delete' then
    delete from public.economist_subscription_participants where id=p_id and profile_id is null;
    if not found then raise exception 'Person not found'; end if;
  elsif p_action='link' then
    if not exists(select 1 from public.profiles where id=p_profile_id and account_status='approved') then raise exception 'Approved account not found'; end if;
    select * into v_row from public.economist_subscription_participants where id=p_id and profile_id is null for update;
    if not found then raise exception 'Person not found'; end if;
    select id into v_existing from public.economist_subscription_participants where profile_id=p_profile_id for update;
    if v_existing is null then
      update public.economist_subscription_participants set profile_id=p_profile_id,name=null,updated_at=now() where id=p_id;
    else
      update public.economist_subscription_participants set subscribed=(subscribed or v_row.subscribed),updated_at=now() where id=v_existing;
      delete from public.economist_subscription_participants where id=p_id;
    end if;
  else raise exception 'Unknown action'; end if;
end $$;

create function public.set_morning_session_time(p_start time,p_end time) returns void language plpgsql security definer set search_path=public as $$
begin
  if not public.can_manage('podium') then raise exception 'Not authorized'; end if;
  if p_start is null or p_end is null or p_start>=p_end then raise exception 'Start time must precede end time'; end if;
  insert into public.app_settings(key,value,updated_by,updated_at)
  values('morning_session_time',jsonb_build_object('start',left(p_start::text,5),'end',left(p_end::text,5)),auth.uid(),now())
  on conflict(key) do update set value=excluded.value,updated_by=excluded.updated_by,updated_at=excluded.updated_at;
end $$;

-- SECURITY DEFINER functions must never retain implicit PUBLIC execution.
do $$ declare v_signature text; begin
  foreach v_signature in array array[
    'get_operating_balance()','get_household_month(date)','reset_household_month(date)',
    'add_household_transaction(date,public.transaction_direction,bigint,text,text,text,uuid)',
    'edit_household_transaction(uuid,date,bigint,text,text,text)',
    'is_approved_whereabouts_owner(uuid)','list_current_whereabouts()','set_my_whereabouts(text,text)','clear_my_whereabouts()',
    'list_economist_subscriptions()','manage_economist_subscription(text,uuid,uuid,text,boolean)',
    'set_morning_session_time(time,time)'
  ] loop
    execute 'revoke all on function public.'||v_signature||' from public,anon';
    execute 'grant execute on function public.'||v_signature||' to authenticated';
  end loop;
end $$;

do $$ declare v_table text; begin
  foreach v_table in array array['finance_month_resets','whereabouts_status','economist_subscription_participants'] loop
    if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename=v_table) then
      execute format('alter publication supabase_realtime add table public.%I',v_table);
    end if;
  end loop;
end $$;
commit;
