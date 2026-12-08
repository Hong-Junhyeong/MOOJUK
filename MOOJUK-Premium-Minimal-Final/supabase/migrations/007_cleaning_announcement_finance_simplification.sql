begin;

create or replace function public.save_cleaning_announcement(p_title text,p_body text) returns void
language plpgsql security definer set search_path=public as $$
begin
  if not public.can_manage('cleaning') then raise exception 'Not authorized to edit the cleaning announcement'; end if;
  insert into public.app_settings(key,value,updated_by,updated_at) values
    ('cleaning_announcement_title',to_jsonb(trim(coalesce(p_title,''))),auth.uid(),now()),
    ('cleaning_announcement_body',to_jsonb(trim(coalesce(p_body,''))),auth.uid(),now())
  on conflict(key) do update set value=excluded.value,updated_by=excluded.updated_by,updated_at=excluded.updated_at;
end $$;

create or replace function public.set_current_balance(p_target bigint) returns void
language plpgsql security definer set search_path=public as $$
declare
  v_opening bigint;
  v_income bigint;
  v_expenses bigint;
  v_current bigint;
  v_difference bigint;
begin
  if not public.can_manage('finance') then raise exception 'Not authorized to adjust the current balance'; end if;

  lock table public.finance_transactions in share row exclusive mode;
  select coalesce((value #>> '{}')::bigint,0) into v_opening from public.app_settings where key='opening_balance';
  v_opening := coalesce(v_opening,0);
  select
    coalesce(sum(amount) filter(where direction='income' and status='confirmed' and fund='general' and category<>'Opening balance' and coalesce(source_type,'')<>'opening_balance'),0),
    coalesce(sum(amount) filter(where direction='expense' and status='confirmed' and fund='general' and category<>'Opening balance' and coalesce(source_type,'')<>'opening_balance'),0)
  into v_income,v_expenses
  from public.finance_transactions;

  v_current := v_opening+v_income-v_expenses;
  v_difference := p_target-v_current;
  if v_difference<>0 then
    insert into public.finance_transactions(direction,fund,amount,category,description,status,source_type)
    values(
      case when v_difference>0 then 'income'::public.transaction_direction else 'expense'::public.transaction_direction end,
      'general',abs(v_difference),'Balance adjustment','Balance adjusted to '||p_target||' KRW','confirmed','balance_adjustment'
    );
  end if;
end $$;

revoke all on function public.save_cleaning_announcement(text,text) from public;
revoke all on function public.set_current_balance(bigint) from public;
grant execute on function public.save_cleaning_announcement(text,text) to authenticated;
grant execute on function public.set_current_balance(bigint) to authenticated;

commit;
