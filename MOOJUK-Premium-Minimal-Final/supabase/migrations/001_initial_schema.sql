begin;

create extension if not exists pgcrypto;

create type public.app_role as enum ('administrator', 'member');
create type public.department_name as enum ('attendance','finance','inventory','shopping','cleaning','academic','podium','notice');
create type public.attendance_status as enum ('present','absent','personal_leave');
create type public.transaction_direction as enum ('income','expense');
create type public.fund_type as enum ('general','rice');
create type public.record_status as enum ('confirmed','voided');
create type public.shopping_status as enum ('requested','approved','purchased');
create type public.publish_status as enum ('draft','published');
create type public.academic_kind as enum ('economist','printing','npr','kor');

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check (length(trim(display_name)) > 0),
  role public.app_role not null default 'member',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.department_permissions (
  profile_id uuid not null references public.profiles(id) on delete cascade,
  department public.department_name not null,
  created_at timestamptz not null default now(),
  primary key (profile_id, department)
);

create or replace function public.handle_new_user() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles(id, display_name, role)
  values (new.id, coalesce(nullif(trim(new.raw_user_meta_data->>'display_name'), ''), split_part(new.email, '@', 1)), 'member')
  on conflict (id) do nothing;
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

create or replace function public.is_authorized() returns boolean language sql stable security definer set search_path = public as $$
  select exists(select 1 from public.profiles p where p.id = auth.uid())
$$;
create or replace function public.is_admin() returns boolean language sql stable security definer set search_path = public as $$
  select exists(select 1 from public.profiles p where p.id = auth.uid() and p.role = 'administrator')
$$;
create or replace function public.can_manage(p_department public.department_name) returns boolean language sql stable security definer set search_path = public as $$
  select public.is_admin() or exists(select 1 from public.department_permissions d where d.profile_id = auth.uid() and d.department = p_department)
$$;

create table public.members (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid unique references public.profiles(id) on delete set null,
  name text not null check (length(trim(name)) > 0),
  room text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deactivated_at timestamptz
);

create table public.attendance (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.members(id) on delete restrict,
  attendance_date date not null,
  status public.attendance_status not null,
  created_by uuid not null default auth.uid() references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(member_id, attendance_date)
);

create table public.fine_charges (
  id uuid primary key default gen_random_uuid(),
  attendance_id uuid not null unique references public.attendance(id) on delete restrict,
  member_id uuid not null references public.members(id) on delete restrict,
  fine_date date not null,
  amount bigint not null default 5000 check (amount = 5000),
  voided_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.fine_resets (
  id uuid primary key default gen_random_uuid(),
  member_id uuid references public.members(id) on delete restrict,
  effective_date date not null,
  reset_by uuid not null default auth.uid() references public.profiles(id),
  created_at timestamptz not null default now()
);

create table public.finance_categories (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check(length(trim(name)) > 0),
  created_at timestamptz not null default now()
);

create table public.finance_transactions (
  id uuid primary key default gen_random_uuid(),
  occurred_on date not null default ((now() at time zone 'Asia/Seoul')::date),
  direction public.transaction_direction not null,
  fund public.fund_type not null,
  amount bigint not null check (amount > 0 and amount = trunc(amount)),
  category text not null check(length(trim(category)) > 0),
  description text not null check(length(trim(description)) > 0),
  status public.record_status not null default 'confirmed',
  source_type text,
  source_id uuid,
  idempotency_key uuid unique,
  created_by uuid not null default auth.uid() references public.profiles(id),
  created_at timestamptz not null default now(),
  voided_at timestamptz,
  voided_by uuid references public.profiles(id),
  unique(source_type, source_id)
);

create table public.fine_payments (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.members(id) on delete restrict,
  amount bigint not null check(amount > 0 and amount = trunc(amount)),
  note text not null default '',
  idempotency_key uuid not null unique,
  received_by uuid not null default auth.uid() references public.profiles(id),
  received_at timestamptz not null default now()
);

create table public.fine_payment_allocations (
  payment_id uuid not null references public.fine_payments(id) on delete restrict,
  fine_charge_id uuid not null references public.fine_charges(id) on delete restrict,
  amount bigint not null check(amount > 0),
  primary key(payment_id, fine_charge_id)
);

create table public.inventory_items (
  id uuid primary key default gen_random_uuid(),
  name text not null check(length(trim(name)) > 0),
  category text not null check(length(trim(category)) > 0),
  quantity numeric(12,2) not null default 0 check(quantity >= 0),
  unit text not null check(length(trim(unit)) > 0),
  minimum_stock numeric(12,2) not null default 0 check(minimum_stock >= 0),
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.inventory_adjustments (
  id uuid primary key default gen_random_uuid(),
  inventory_item_id uuid not null references public.inventory_items(id) on delete restrict,
  previous_quantity numeric(12,2) not null,
  new_quantity numeric(12,2) not null check(new_quantity >= 0),
  reason text not null default 'Manual adjustment',
  changed_by uuid not null default auth.uid() references public.profiles(id),
  created_at timestamptz not null default now()
);

create table public.shopping_requests (
  id uuid primary key default gen_random_uuid(),
  name text not null check(length(trim(name)) > 0),
  requested_quantity numeric(12,2) not null check(requested_quantity > 0),
  unit text not null check(length(trim(unit)) > 0),
  estimated_price bigint not null default 0 check(estimated_price >= 0),
  actual_price bigint check(actual_price >= 0),
  status public.shopping_status not null default 'requested',
  inventory_item_id uuid references public.inventory_items(id) on delete set null,
  requested_by uuid not null default auth.uid() references public.profiles(id),
  approved_by uuid references public.profiles(id),
  purchased_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.notices (
  id uuid primary key default gen_random_uuid(),
  title text not null check(length(trim(title)) > 0),
  body text not null check(length(trim(body)) > 0),
  published boolean not null default false,
  archived boolean not null default false,
  published_at timestamptz,
  created_by uuid not null default auth.uid() references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.podium_announcements (
  id uuid primary key default gen_random_uuid(),
  title text not null check(length(trim(title)) > 0),
  article_priority text not null default '',
  presentation_dates jsonb not null default '[]'::jsonb check(jsonb_typeof(presentation_dates) = 'array'),
  holiday boolean not null default false,
  kor_articles jsonb not null default '[]'::jsonb check(jsonb_typeof(kor_articles) = 'array'),
  status public.publish_status not null default 'draft',
  created_by uuid not null default auth.uid() references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.cleaning_areas (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check(length(trim(name)) > 0),
  instructions text not null default '',
  sort_order integer not null default 0,
  archived boolean not null default false,
  created_at timestamptz not null default now()
);
create table public.cleaning_tasks (
  id uuid primary key default gen_random_uuid(),
  area_id uuid not null references public.cleaning_areas(id) on delete restrict,
  scheduled_date date not null,
  completed boolean not null default false,
  completed_at timestamptz,
  created_by uuid not null default auth.uid() references public.profiles(id),
  created_at timestamptz not null default now()
);
create table public.cleaning_task_members (
  cleaning_task_id uuid not null references public.cleaning_tasks(id) on delete cascade,
  member_id uuid not null references public.members(id) on delete restrict,
  primary key(cleaning_task_id, member_id)
);

create table public.academic_assignments (
  id uuid primary key default gen_random_uuid(),
  kind public.academic_kind not null,
  title text not null check(length(trim(title)) > 0),
  instructions text not null default '',
  deadline timestamp,
  active boolean not null default true,
  created_by uuid not null default auth.uid() references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table public.academic_completions (
  id uuid primary key default gen_random_uuid(),
  assignment_id uuid not null references public.academic_assignments(id) on delete cascade,
  member_id uuid not null references public.members(id) on delete restrict,
  completed boolean not null default false,
  completed_at timestamptz,
  updated_by uuid not null default auth.uid() references public.profiles(id),
  unique(assignment_id, member_id)
);

create table public.app_settings (
  key text primary key,
  value jsonb not null,
  updated_by uuid default auth.uid() references public.profiles(id),
  updated_at timestamptz not null default now()
);
insert into public.app_settings(key, value) values ('rotation_offset', '0'::jsonb), ('opening_balance', '0'::jsonb);

create or replace function public.sync_fine_charge() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'absent' then
    insert into public.fine_charges(attendance_id, member_id, fine_date, amount, voided_at)
    values(new.id, new.member_id, new.attendance_date, 5000, null)
    on conflict(attendance_id) do update set member_id=excluded.member_id, fine_date=excluded.fine_date, voided_at=null;
  else
    update public.fine_charges set voided_at = coalesce(voided_at, now()) where attendance_id = new.id;
  end if;
  return new;
end $$;
create trigger attendance_fine_sync after insert or update of status, attendance_date on public.attendance for each row execute function public.sync_fine_charge();

create or replace function public.set_attendance_status(p_member_id uuid, p_attendance_date date, p_status public.attendance_status) returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.can_manage('attendance') then raise exception 'Not authorized to manage attendance'; end if;
  if not exists(select 1 from public.members where id=p_member_id and active) then raise exception 'Active member not found'; end if;
  insert into public.attendance(member_id, attendance_date, status) values(p_member_id, p_attendance_date, p_status)
  on conflict(member_id, attendance_date) do update set status=excluded.status, updated_at=now();
end $$;
create or replace function public.set_all_present(p_attendance_date date) returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.can_manage('attendance') then raise exception 'Not authorized to manage attendance'; end if;
  insert into public.attendance(member_id, attendance_date, status)
  select id, p_attendance_date, 'present'::public.attendance_status from public.members where active
  on conflict(member_id, attendance_date) do update set status='present', updated_at=now();
end $$;
create or replace function public.reset_accumulated_fines(p_member_id uuid default null) returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.can_manage('attendance') then raise exception 'Not authorized to reset fines'; end if;
  if p_member_id is not null and not exists(select 1 from public.members where id=p_member_id) then raise exception 'Member not found'; end if;
  insert into public.fine_resets(member_id, effective_date) values(p_member_id, (now() at time zone 'Asia/Seoul')::date);
end $$;

create or replace function public.record_fine_payment(p_member_id uuid, p_amount bigint, p_note text, p_idempotency_key uuid) returns uuid language plpgsql security definer set search_path = public as $$
declare v_payment_id uuid; v_remaining bigint := p_amount; v_outstanding bigint; rec record; v_apply bigint;
begin
  if not (public.can_manage('finance') or public.can_manage('attendance')) then raise exception 'Not authorized to record fine payments'; end if;
  if p_amount <= 0 then raise exception 'Payment must be positive'; end if;
  select coalesce(sum(fc.amount - coalesce(pa.paid,0)),0) into v_outstanding
  from public.fine_charges fc left join (select fine_charge_id, sum(amount) paid from public.fine_payment_allocations group by fine_charge_id) pa on pa.fine_charge_id=fc.id
  where fc.member_id=p_member_id and fc.voided_at is null;
  if p_amount > v_outstanding then raise exception 'Payment exceeds outstanding fine balance'; end if;
  insert into public.fine_payments(member_id, amount, note, idempotency_key) values(p_member_id,p_amount,coalesce(p_note,''),p_idempotency_key)
  returning id into v_payment_id;
  for rec in select fc.id, fc.amount-coalesce((select sum(a.amount) from public.fine_payment_allocations a where a.fine_charge_id=fc.id),0) outstanding from public.fine_charges fc where fc.member_id=p_member_id and fc.voided_at is null order by fc.fine_date, fc.created_at for update loop
    exit when v_remaining=0; v_apply := least(v_remaining, rec.outstanding);
    if v_apply > 0 then insert into public.fine_payment_allocations(payment_id,fine_charge_id,amount) values(v_payment_id,rec.id,v_apply); v_remaining := v_remaining-v_apply; end if;
  end loop;
  insert into public.finance_transactions(direction,fund,amount,category,description,source_type,source_id,idempotency_key)
  values('income','general',p_amount,'Fine payment',coalesce(nullif(trim(p_note),''),'Fine payment'),'fine_payment',v_payment_id,p_idempotency_key);
  return v_payment_id;
exception when unique_violation then select id into v_payment_id from public.fine_payments where idempotency_key=p_idempotency_key; return v_payment_id;
end $$;

create or replace function public.set_inventory_quantity(p_item_id uuid, p_quantity numeric) returns void language plpgsql security definer set search_path = public as $$
declare v_previous numeric;
begin
  if not public.can_manage('inventory') then raise exception 'Not authorized to manage inventory'; end if;
  if p_quantity < 0 then raise exception 'Quantity cannot be negative'; end if;
  select quantity into v_previous from public.inventory_items where id=p_item_id for update;
  if not found then raise exception 'Inventory item not found'; end if;
  update public.inventory_items set quantity=p_quantity, updated_at=now() where id=p_item_id;
  insert into public.inventory_adjustments(inventory_item_id,previous_quantity,new_quantity) values(p_item_id,v_previous,p_quantity);
end $$;

create or replace function public.complete_shopping_purchase(p_request_id uuid, p_actual_price bigint, p_fund public.fund_type, p_idempotency_key uuid) returns uuid language plpgsql security definer set search_path = public as $$
declare v_request public.shopping_requests%rowtype; v_tx uuid;
begin
  if not (public.can_manage('shopping') or public.can_manage('finance')) then raise exception 'Not authorized to complete purchases'; end if;
  if p_actual_price < 0 then raise exception 'Actual price cannot be negative'; end if;
  select * into v_request from public.shopping_requests where id=p_request_id for update;
  if not found then raise exception 'Shopping request not found'; end if;
  if v_request.status='purchased' then select id into v_tx from public.finance_transactions where source_type='shopping' and source_id=p_request_id; return v_tx; end if;
  update public.shopping_requests set status='purchased',actual_price=p_actual_price,purchased_at=now(),updated_at=now() where id=p_request_id;
  if v_request.inventory_item_id is not null then update public.inventory_items set quantity=quantity+v_request.requested_quantity,updated_at=now() where id=v_request.inventory_item_id; end if;
  if p_actual_price > 0 then
    insert into public.finance_transactions(direction,fund,amount,category,description,source_type,source_id,idempotency_key)
    values('expense',p_fund,p_actual_price,'Shopping',v_request.name,'shopping',p_request_id,p_idempotency_key) returning id into v_tx;
  end if;
  return v_tx;
end $$;

create or replace function public.void_finance_transaction(p_transaction_id uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.can_manage('finance') then raise exception 'Not authorized to void transactions'; end if;
  update public.finance_transactions set status='voided',voided_at=now(),voided_by=auth.uid() where id=p_transaction_id and source_type is null and status='confirmed';
  if not found then raise exception 'Transaction cannot be voided'; end if;
end $$;

create or replace function public.set_opening_balance(p_amount bigint) returns void language plpgsql security definer set search_path = public as $$
declare v_previous bigint; v_difference bigint;
begin
  if not public.is_admin() then raise exception 'Only administrators can set the opening balance'; end if;
  if p_amount < 0 then raise exception 'Opening balance cannot be negative'; end if;
  select coalesce((value #>> '{}')::bigint,0) into v_previous from public.app_settings where key='opening_balance' for update;
  v_difference := p_amount-v_previous;
  if v_difference <> 0 then
    insert into public.finance_transactions(direction,fund,amount,category,description)
    values(case when v_difference>0 then 'income'::public.transaction_direction else 'expense'::public.transaction_direction end,'general',abs(v_difference),'Opening balance','Opening balance adjustment');
  end if;
  insert into public.app_settings(key,value,updated_by,updated_at) values('opening_balance',to_jsonb(p_amount),auth.uid(),now())
  on conflict(key) do update set value=excluded.value,updated_by=excluded.updated_by,updated_at=excluded.updated_at;
end $$;

create or replace function public.create_cleaning_task(p_area_id uuid,p_scheduled_date date,p_member_ids uuid[]) returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if not public.can_manage('cleaning') then raise exception 'Not authorized to manage cleaning'; end if;
  insert into public.cleaning_tasks(area_id,scheduled_date) values(p_area_id,p_scheduled_date) returning id into v_id;
  insert into public.cleaning_task_members(cleaning_task_id,member_id) select v_id, unnest(p_member_ids);
  return v_id;
end $$;

create or replace view public.fine_charge_summary as
select fc.id,fc.member_id,fc.fine_date,fc.amount,coalesce(sum(a.amount),0)::bigint paid,
  case when fc.voided_at is not null then 0 else greatest(fc.amount-coalesce(sum(a.amount),0),0) end::bigint outstanding,
  (fc.voided_at is not null) voided
from public.fine_charges fc left join public.fine_payment_allocations a on a.fine_charge_id=fc.id group by fc.id;

create or replace view public.member_fine_summary as
select m.id member_id,
  coalesce((select sum(fc.amount) from public.fine_charges fc where fc.member_id=m.id and fc.voided_at is null and fc.fine_date > coalesce((select max(fr.effective_date) from public.fine_resets fr where fr.member_id=m.id or fr.member_id is null),'-infinity'::date)),0)::bigint accumulated_fine,
  coalesce((select sum(v.outstanding) from public.fine_charge_summary v where v.member_id=m.id and not v.voided),0)::bigint outstanding_fine
from public.members m;

alter table public.profiles enable row level security; alter table public.department_permissions enable row level security; alter table public.members enable row level security; alter table public.attendance enable row level security; alter table public.fine_charges enable row level security; alter table public.fine_resets enable row level security; alter table public.finance_categories enable row level security; alter table public.finance_transactions enable row level security; alter table public.fine_payments enable row level security; alter table public.fine_payment_allocations enable row level security; alter table public.inventory_items enable row level security; alter table public.inventory_adjustments enable row level security; alter table public.shopping_requests enable row level security; alter table public.notices enable row level security; alter table public.podium_announcements enable row level security; alter table public.cleaning_areas enable row level security; alter table public.cleaning_tasks enable row level security; alter table public.cleaning_task_members enable row level security; alter table public.academic_assignments enable row level security; alter table public.academic_completions enable row level security; alter table public.app_settings enable row level security;

create policy profiles_read on public.profiles for select to authenticated using(public.is_authorized());
create policy profiles_admin_update on public.profiles for update to authenticated using(public.is_admin()) with check(public.is_admin());
create policy permissions_read on public.department_permissions for select to authenticated using(public.is_authorized());
create policy permissions_admin_all on public.department_permissions for all to authenticated using(public.is_admin()) with check(public.is_admin());
create policy members_read on public.members for select to authenticated using(public.is_authorized());
create policy members_insert on public.members for insert to authenticated with check(public.can_manage('attendance'));
create policy members_update on public.members for update to authenticated using(public.can_manage('attendance')) with check(public.can_manage('attendance'));
create policy attendance_read on public.attendance for select to authenticated using(public.is_authorized());
create policy attendance_manage on public.attendance for all to authenticated using(public.can_manage('attendance')) with check(public.can_manage('attendance'));
create policy fine_charges_read on public.fine_charges for select to authenticated using(public.is_authorized());
create policy fine_resets_read on public.fine_resets for select to authenticated using(public.is_authorized());
create policy categories_read on public.finance_categories for select to authenticated using(public.is_authorized());
create policy categories_manage on public.finance_categories for all to authenticated using(public.can_manage('finance')) with check(public.can_manage('finance'));
create policy transactions_read on public.finance_transactions for select to authenticated using(public.is_authorized());
create policy transactions_manage on public.finance_transactions for insert to authenticated with check(public.can_manage('finance'));
create policy payments_private on public.fine_payments for select to authenticated using(public.can_manage('finance') or public.can_manage('attendance'));
create policy allocations_private on public.fine_payment_allocations for select to authenticated using(public.can_manage('finance') or public.can_manage('attendance'));
create policy inventory_read on public.inventory_items for select to authenticated using(public.is_authorized());
create policy inventory_insert on public.inventory_items for insert to authenticated with check(public.can_manage('inventory'));
create policy inventory_update on public.inventory_items for update to authenticated using(public.can_manage('inventory')) with check(public.can_manage('inventory'));
create policy adjustments_read on public.inventory_adjustments for select to authenticated using(public.can_manage('inventory') or public.can_manage('finance'));
create policy shopping_read on public.shopping_requests for select to authenticated using(public.is_authorized());
create policy shopping_request on public.shopping_requests for insert to authenticated with check(public.is_authorized() and requested_by=auth.uid());
create policy shopping_manage on public.shopping_requests for update to authenticated using(public.can_manage('shopping') or public.can_manage('finance')) with check((public.can_manage('shopping') or public.can_manage('finance')) and status <> 'purchased');
create policy shopping_delete on public.shopping_requests for delete to authenticated using((public.can_manage('shopping') or public.can_manage('finance')) and status<>'purchased');
create policy notices_read on public.notices for select to authenticated using(public.is_authorized() and (published or public.can_manage('notice')));
create policy notices_insert on public.notices for insert to authenticated with check(public.can_manage('notice'));
create policy notices_update on public.notices for update to authenticated using(public.can_manage('notice')) with check(public.can_manage('notice'));
create policy podium_read on public.podium_announcements for select to authenticated using(public.is_authorized() and (status='published' or public.can_manage('podium')));
create policy podium_insert on public.podium_announcements for insert to authenticated with check(public.can_manage('podium'));
create policy podium_update on public.podium_announcements for update to authenticated using(public.can_manage('podium')) with check(public.can_manage('podium'));
create policy cleaning_areas_read on public.cleaning_areas for select to authenticated using(public.is_authorized());
create policy cleaning_areas_manage on public.cleaning_areas for all to authenticated using(public.can_manage('cleaning')) with check(public.can_manage('cleaning'));
create policy cleaning_tasks_read on public.cleaning_tasks for select to authenticated using(public.is_authorized());
create policy cleaning_tasks_manage on public.cleaning_tasks for all to authenticated using(public.can_manage('cleaning')) with check(public.can_manage('cleaning'));
create policy cleaning_members_read on public.cleaning_task_members for select to authenticated using(public.is_authorized());
create policy cleaning_members_manage on public.cleaning_task_members for all to authenticated using(public.can_manage('cleaning')) with check(public.can_manage('cleaning'));
create policy academic_read on public.academic_assignments for select to authenticated using(public.is_authorized());
create policy academic_manage on public.academic_assignments for all to authenticated using(public.can_manage('academic')) with check(public.can_manage('academic'));
create policy completions_read on public.academic_completions for select to authenticated using(public.is_authorized());
create policy completions_manage on public.academic_completions for all to authenticated using(public.can_manage('academic') or exists(select 1 from public.members m where m.id=academic_completions.member_id and m.profile_id=auth.uid())) with check(public.can_manage('academic') or exists(select 1 from public.members m where m.id=academic_completions.member_id and m.profile_id=auth.uid()));
create policy settings_read on public.app_settings for select to authenticated using(public.is_authorized());
create policy settings_admin on public.app_settings for all to authenticated using(public.is_admin()) with check(public.is_admin());

revoke all on function public.set_attendance_status(uuid,date,public.attendance_status) from public; grant execute on function public.set_attendance_status(uuid,date,public.attendance_status) to authenticated;
revoke all on function public.set_all_present(date) from public; grant execute on function public.set_all_present(date) to authenticated;
revoke all on function public.reset_accumulated_fines(uuid) from public; grant execute on function public.reset_accumulated_fines(uuid) to authenticated;
revoke all on function public.record_fine_payment(uuid,bigint,text,uuid) from public; grant execute on function public.record_fine_payment(uuid,bigint,text,uuid) to authenticated;
revoke all on function public.complete_shopping_purchase(uuid,bigint,public.fund_type,uuid) from public; grant execute on function public.complete_shopping_purchase(uuid,bigint,public.fund_type,uuid) to authenticated;
revoke all on function public.set_inventory_quantity(uuid,numeric) from public; grant execute on function public.set_inventory_quantity(uuid,numeric) to authenticated;
revoke all on function public.void_finance_transaction(uuid) from public; grant execute on function public.void_finance_transaction(uuid) to authenticated;
revoke all on function public.set_opening_balance(bigint) from public; grant execute on function public.set_opening_balance(bigint) to authenticated;
revoke all on function public.create_cleaning_task(uuid,date,uuid[]) from public; grant execute on function public.create_cleaning_task(uuid,date,uuid[]) to authenticated;

commit;
