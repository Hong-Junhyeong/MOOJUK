begin;

create or replace function public.set_payment_history_visibility_bulk(p_record_ids uuid[],p_visibility text) returns void
language plpgsql security definer set search_path=public as $$
declare v_record_id uuid;
begin
  if not public.can_manage('finance') then raise exception 'Not authorized to manage payment history'; end if;
  if p_visibility not in ('visible','trash','hidden') then raise exception 'Invalid history visibility'; end if;
  foreach v_record_id in array coalesce(p_record_ids,array[]::uuid[])
  loop
    perform public.set_financial_history_visibility('payment',v_record_id,p_visibility);
  end loop;
end $$;

revoke all on function public.set_payment_history_visibility_bulk(uuid[],text) from public;
grant execute on function public.set_payment_history_visibility_bulk(uuid[],text) to authenticated;

commit;
