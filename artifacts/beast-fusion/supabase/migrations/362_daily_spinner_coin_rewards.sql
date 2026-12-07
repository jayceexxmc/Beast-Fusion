begin;

alter table public.bf_daily_spinner_claims
 drop constraint if exists bf_daily_spinner_claims_reward_category_check;
alter table public.bf_daily_spinner_claims
 add constraint bf_daily_spinner_claims_reward_category_check
 check (reward_category in (
  'common','rare','epic','legendary','mythic','variant',
  'coins_1000','coins_5000','coins_10000'
 ));

do $migration$
declare
 v_function text := pg_get_functiondef('public.bf_daily_spinner_claim(uuid)'::regprocedure);
 v_updated text;
begin
 if position('coin_amount integer;' in v_function)=0 then
  v_updated:=replace(v_function,E'roll integer;\n category text;',E'roll integer;\n coin_amount integer;\n category text;');
  if v_updated=v_function then raise exception 'Could not locate the Daily Spinner amount declarations'; end if;
  v_function:=v_updated;

  v_updated:=replace(v_function,
$old$roll:=public.bf_random_int(6);
 category:=case roll
  when 0 then 'common'
  when 1 then 'rare'
  when 2 then 'epic'
  when 3 then 'legendary'
  when 4 then 'mythic'
  else 'variant'
 end;$old$,
$new$roll:=public.bf_random_int(1000);
 category:=case
  when roll<125 then 'common'
  when roll<250 then 'rare'
  when roll<375 then 'epic'
  when roll<500 then 'legendary'
  when roll<625 then 'mythic'
  when roll<750 then 'variant'
  when roll<875 then 'coins_1000'
  when roll<960 then 'coins_5000'
  else 'coins_10000'
 end;$new$);
  if v_updated=v_function then raise exception 'Could not locate the Daily Spinner reward odds'; end if;
  v_function:=v_updated;

  v_updated:=replace(v_function,'if category<>''variant'' then',
   'if category in (''common'',''rare'',''epic'',''legendary'',''mythic'') then');
  if v_updated=v_function then raise exception 'Could not locate the Daily Spinner card reward branch'; end if;
  v_function:=v_updated;

  v_updated:=replace(v_function,
$old$else
  -- Use the same public, active, non-ranked, non-raid variant pool as other
  -- random variant rewards; each player receives an unowned variant if possible.$old$,
$new$elsif category='variant' then
  -- Use the same public, active, non-ranked, non-raid variant pool as other
  -- random variant rewards; each player receives an unowned variant if possible.$new$);
  if v_updated=v_function then raise exception 'Could not locate the Daily Spinner variant reward branch'; end if;
  v_function:=v_updated;

  v_updated:=replace(v_function,
$old$end if;

 server_now:=clock_timestamp();$old$,
$new$else
   coin_amount:=case category
    when 'coins_1000' then 1000
    when 'coins_5000' then 5000
    when 'coins_10000' then 10000
   end;
   perform public.bf_credit_coins(
    uid,
    'daily-spinner:'||p_request::text,
    'daily_spinner',
    coin_amount,
    jsonb_build_object('fixed_coin_reward',true,'reward_category',category)
   );
   reward:=jsonb_build_object('kind','coins','category',category,'quantity',coin_amount);
  end if;

 server_now:=clock_timestamp();$new$);
  if v_updated=v_function then raise exception 'Could not locate the Daily Spinner receipt boundary'; end if;
  v_function:=v_updated;
  execute v_function;
 elsif position('when roll<125 then ''common''' in v_function)=0 then
  raise exception 'Daily Spinner migration found an unexpected partial update';
 end if;
end
$migration$;

notify pgrst,'reload schema';
commit;
