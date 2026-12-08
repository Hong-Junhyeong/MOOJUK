begin;

-- Extend the existing cleaning records without replacing historical schedules.
alter table public.cleaning_tasks add column if not exists notes text not null default '';
alter table public.cleaning_tasks add column if not exists archived_at timestamptz;
alter table public.cleaning_tasks add column if not exists archived_by uuid references public.profiles(id);

create or replace function public.save_cleaning_board(
  p_week_start date,
  p_title text,
  p_areas jsonb,
  p_tasks jsonb
) returns void
language plpgsql
security definer
set search_path=public
as $$
declare
  v_area jsonb;
  v_task jsonb;
  v_area_id uuid;
  v_task_id uuid;
  v_member_id uuid;
begin
  if not public.can_manage('cleaning') then
    raise exception 'Not authorized to manage the cleaning board';
  end if;
  if p_title is null or length(trim(p_title))=0 then
    raise exception 'Cleaning board title is required';
  end if;
  if jsonb_typeof(p_areas)<>'array' or jsonb_typeof(p_tasks)<>'array' then
    raise exception 'Invalid cleaning board data';
  end if;

  for v_area in select value from jsonb_array_elements(p_areas)
  loop
    v_area_id := (v_area->>'id')::uuid;
    insert into public.cleaning_areas(id,name,instructions,sort_order,archived)
    values(
      v_area_id,
      trim(v_area->>'name'),
      coalesce(v_area->>'instructions',''),
      coalesce((v_area->>'sort_order')::integer,0),
      coalesce((v_area->>'archived')::boolean,false)
    )
    on conflict(id) do update set
      name=excluded.name,
      instructions=excluded.instructions,
      sort_order=excluded.sort_order,
      archived=excluded.archived;
  end loop;

  for v_task in select value from jsonb_array_elements(p_tasks)
  loop
    v_task_id := (v_task->>'id')::uuid;
    if (v_task->>'scheduled_date')::date < p_week_start or (v_task->>'scheduled_date')::date > p_week_start+6 then
      raise exception 'Cleaning schedule is outside the selected week';
    end if;

    insert into public.cleaning_tasks(id,area_id,scheduled_date,completed,completed_at,notes,archived_at,archived_by)
    values(
      v_task_id,
      (v_task->>'area_id')::uuid,
      (v_task->>'scheduled_date')::date,
      coalesce((v_task->>'completed')::boolean,false),
      case when coalesce((v_task->>'completed')::boolean,false) then now() else null end,
      coalesce(v_task->>'notes',''),
      case when coalesce((v_task->>'archived')::boolean,false) then now() else null end,
      case when coalesce((v_task->>'archived')::boolean,false) then auth.uid() else null end
    )
    on conflict(id) do update set
      area_id=excluded.area_id,
      scheduled_date=excluded.scheduled_date,
      completed=excluded.completed,
      completed_at=case
        when excluded.completed and public.cleaning_tasks.completed_at is null then now()
        when not excluded.completed then null
        else public.cleaning_tasks.completed_at
      end,
      notes=excluded.notes,
      archived_at=case when coalesce((v_task->>'archived')::boolean,false) then coalesce(public.cleaning_tasks.archived_at,now()) else null end,
      archived_by=case when coalesce((v_task->>'archived')::boolean,false) then coalesce(public.cleaning_tasks.archived_by,auth.uid()) else null end;

    delete from public.cleaning_task_members where cleaning_task_id=v_task_id;
    for v_member_id in select (value #>> '{}')::uuid from jsonb_array_elements(coalesce(v_task->'member_ids','[]'::jsonb))
    loop
      insert into public.cleaning_task_members(cleaning_task_id,member_id) values(v_task_id,v_member_id)
      on conflict do nothing;
    end loop;
  end loop;

  insert into public.app_settings(key,value,updated_by,updated_at)
  values('cleaning_board_title:'||p_week_start::text,to_jsonb(trim(p_title)),auth.uid(),now())
  on conflict(key) do update set value=excluded.value,updated_by=excluded.updated_by,updated_at=excluded.updated_at;
end $$;

revoke all on function public.save_cleaning_board(date,text,jsonb,jsonb) from public;
grant execute on function public.save_cleaning_board(date,text,jsonb,jsonb) to authenticated;

-- Member assignment changes also trigger connected clients to refresh.
do $$
begin
  if not exists(
    select 1 from pg_publication_tables
    where pubname='supabase_realtime' and schemaname='public' and tablename='cleaning_task_members'
  ) then
    alter publication supabase_realtime add table public.cleaning_task_members;
  end if;
end $$;

commit;
