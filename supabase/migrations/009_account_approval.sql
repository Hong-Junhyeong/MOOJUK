begin;

-- Self-registered accounts exist independently from dormitory member records.
create type public.account_approval_status as enum ('pending','approved','rejected','revoked');

alter table public.profiles
  add column account_status public.account_approval_status not null default 'pending',
  add column status_changed_at timestamptz not null default now(),
  add column status_changed_by uuid references public.profiles(id),
  add column approved_at timestamptz,
  add column approved_by uuid references public.profiles(id);

-- Registration always creates a pending member profile. User metadata supplies the English name.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles(id, display_name, role, account_status)
  values (
    new.id,
    coalesce(nullif(trim(new.raw_user_meta_data->>'display_name'), ''), split_part(new.email, '@', 1)),
    'member',
    'pending'
  )
  on conflict (id) do nothing;
  return new;
end $$;

-- Every authorization path now requires explicit approval.
create or replace function public.is_authorized() returns boolean
language sql stable security definer set search_path = public as $$
  select exists(
    select 1 from public.profiles p
    where p.id = auth.uid() and p.account_status = 'approved'
  )
$$;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists(
    select 1 from public.profiles p
    where p.id = auth.uid()
      and p.role = 'administrator'
      and p.account_status = 'approved'
  )
$$;

create or replace function public.can_manage(p_department public.department_name) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_authorized() and (
    public.is_admin()
    or exists(
      select 1 from public.department_permissions d
      where d.profile_id = auth.uid() and d.department = p_department
    )
  )
$$;

-- Pending/rejected/revoked users can read only their own minimal profile row.
drop policy if exists profiles_read on public.profiles;
drop policy if exists profiles_admin_update on public.profiles;
create policy profiles_self_read on public.profiles
  for select to authenticated using(id = auth.uid());
create policy profiles_admin_read on public.profiles
  for select to authenticated using(public.is_admin());

drop policy if exists permissions_read on public.department_permissions;
drop policy if exists permissions_admin_all on public.department_permissions;
create policy permissions_self_read on public.department_permissions
  for select to authenticated using(profile_id = auth.uid() and public.is_authorized());
create policy permissions_admin_all on public.department_permissions
  for all to authenticated using(public.is_admin()) with check(public.is_admin());

drop policy if exists completions_manage on public.academic_completions;
create policy completions_manage on public.academic_completions
  for all to authenticated
  using(public.is_authorized() and (
    public.can_manage('academic')
    or exists(select 1 from public.members m where m.id = academic_completions.member_id and m.profile_id = auth.uid())
  ))
  with check(public.is_authorized() and (
    public.can_manage('academic')
    or exists(select 1 from public.members m where m.id = academic_completions.member_id and m.profile_id = auth.uid())
  ));

-- Prevent attendance managers from linking accounts through a direct members update.
create or replace function public.protect_member_profile_link() returns trigger
language plpgsql set search_path = public as $$
begin
  if ((tg_op = 'INSERT' and new.profile_id is not null)
      or (tg_op = 'UPDATE' and new.profile_id is distinct from old.profile_id))
     and not public.is_admin() then
    raise exception 'Only an approved administrator can link a member account';
  end if;
  return new;
end $$;

drop trigger if exists protect_member_profile_link on public.members;
create trigger protect_member_profile_link
before insert or update of profile_id on public.members
for each row execute function public.protect_member_profile_link();

-- A final approved administrator cannot be demoted or lose access accidentally.
create or replace function public.protect_last_approved_admin() returns trigger
language plpgsql set search_path = public as $$
begin
  if old.role = 'administrator' and old.account_status = 'approved'
     and (new.role <> 'administrator' or new.account_status <> 'approved')
     and (select count(*) from public.profiles where role = 'administrator' and account_status = 'approved') <= 1 then
    raise exception 'The last approved administrator cannot be removed or revoked';
  end if;
  return new;
end $$;

drop trigger if exists protect_last_approved_admin on public.profiles;
create trigger protect_last_approved_admin
before update of role, account_status on public.profiles
for each row execute function public.protect_last_approved_admin();

-- Administrator-only account list. Auth email is exposed only through this guarded RPC.
create or replace function public.list_account_management()
returns table (
  id uuid,
  display_name text,
  email text,
  role public.app_role,
  account_status public.account_approval_status,
  created_at timestamptz,
  permissions public.department_name[],
  member_id uuid,
  member_name text
)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Only approved administrators can manage accounts'; end if;
  return query
  select p.id, p.display_name, u.email::text, p.role, p.account_status, p.created_at,
    coalesce((select array_agg(dp.department order by dp.department) from public.department_permissions dp where dp.profile_id = p.id), '{}'::public.department_name[]),
    m.id, m.name
  from public.profiles p
  join auth.users u on u.id = p.id
  left join public.members m on m.profile_id = p.id
  order by p.created_at desc;
end $$;

create or replace function public.manage_account_status(
  p_profile_id uuid,
  p_status public.account_approval_status
) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Only approved administrators can manage accounts'; end if;
  if p_profile_id = auth.uid() then raise exception 'Administrators cannot change their own approval status'; end if;
  if not exists(select 1 from public.profiles where id = p_profile_id) then raise exception 'Account not found'; end if;

  update public.profiles
  set account_status = p_status,
      status_changed_at = now(),
      status_changed_by = auth.uid(),
      approved_at = case when p_status = 'approved' then coalesce(approved_at, now()) else approved_at end,
      approved_by = case when p_status = 'approved' then coalesce(approved_by, auth.uid()) else approved_by end,
      updated_at = now()
  where id = p_profile_id;
end $$;

create or replace function public.set_account_permissions(
  p_profile_id uuid,
  p_departments public.department_name[]
) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Only approved administrators can manage permissions'; end if;
  if not exists(select 1 from public.profiles where id = p_profile_id and account_status = 'approved') then
    raise exception 'Only approved accounts can receive department permissions';
  end if;

  delete from public.department_permissions where profile_id = p_profile_id;
  insert into public.department_permissions(profile_id, department)
  select p_profile_id, department
  from unnest(coalesce(p_departments, '{}'::public.department_name[])) department
  on conflict do nothing;
end $$;

create or replace function public.link_account_member(
  p_profile_id uuid,
  p_member_id uuid default null
) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Only approved administrators can link accounts'; end if;
  if not exists(select 1 from public.profiles where id = p_profile_id and account_status = 'approved') then
    raise exception 'Only approved accounts can be linked to a member';
  end if;
  if p_member_id is not null and not exists(select 1 from public.members where id = p_member_id) then
    raise exception 'Member not found';
  end if;
  if p_member_id is not null and exists(select 1 from public.members where id = p_member_id and profile_id is not null and profile_id <> p_profile_id) then
    raise exception 'This member is already linked to another account';
  end if;

  update public.members set profile_id = null, updated_at = now() where profile_id = p_profile_id;
  if p_member_id is not null then
    update public.members set profile_id = p_profile_id, updated_at = now() where id = p_member_id;
  end if;
end $$;

-- Derived views expose totals only to explicitly approved accounts. The explicit
-- authorization predicate preserves member access without exposing private payment rows.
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
from public.fine_charges fc
where public.is_authorized();

create or replace view public.member_fine_summary as
select m.id member_id,
  coalesce((select sum(fc.amount) from public.fine_charges fc where fc.member_id=m.id and fc.voided_at is null and fc.activated_at > coalesce((select max(fr.created_at) from public.fine_resets fr where fr.member_id=m.id or fr.member_id is null),'-infinity'::timestamptz)),0)::bigint accumulated_fine,
  coalesce((select sum(v.outstanding) from public.fine_charge_summary v where v.member_id=m.id and not v.voided),0)::bigint outstanding_fine,
  coalesce((select sum(v.paid) from public.fine_charge_summary v where v.member_id=m.id and v.voided),0)::bigint refundable_fine
from public.members m
where public.is_authorized();

revoke all on function public.list_account_management() from public, anon;
revoke all on function public.manage_account_status(uuid,public.account_approval_status) from public, anon;
revoke all on function public.set_account_permissions(uuid,public.department_name[]) from public, anon;
revoke all on function public.link_account_member(uuid,uuid) from public, anon;
grant execute on function public.list_account_management() to authenticated;
grant execute on function public.manage_account_status(uuid,public.account_approval_status) to authenticated;
grant execute on function public.set_account_permissions(uuid,public.department_name[]) to authenticated;
grant execute on function public.link_account_member(uuid,uuid) to authenticated;

revoke all on public.fine_charge_summary from anon;
revoke all on public.member_fine_summary from anon;

do $$
begin
  if not exists(
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'profiles'
  ) then
    alter publication supabase_realtime add table public.profiles;
  end if;
end $$;

commit;
