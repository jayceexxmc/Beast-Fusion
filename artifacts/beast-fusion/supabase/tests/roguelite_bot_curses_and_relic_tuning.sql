do $test$
declare
  v_shop text;
  v_prepare text;
  v_shell_description text;
  v_stale_shop_prices integer;
  v_stale_shell_descriptions integer;
begin
  select pg_get_functiondef('public.bf_roguelite_refresh_shop(uuid)'::regprocedure) into v_shop;
  select pg_get_functiondef('public.bf_roguelite_prepare_battle(uuid)'::regprocedure) into v_prepare;
  select description into v_shell_description
  from public.bf_complex_roguelite_relics where id='protective_shell';

  if strpos(v_shop,'''victory_dividend'' then 150')=0 then
    raise exception 'Victory Dividend is not priced at 150 RP.';
  end if;
  if strpos(v_prepare,'positive_bot_relics_687')=0
    or strpos(v_prepare,'bot_relics')=0
    or strpos(v_prepare,'cursed_relics:=''[]''::jsonb')=0
    or strpos(v_prepare,'where not cursed and id=any(array[')=0
    or strpos(v_prepare,'floor(r.level/50.0)::integer')=0
    or strpos(v_prepare,'boss_preview:=public.bf_roguelite_boss_preview')=0 then
    raise exception 'Positive non-Boss battle relics are missing or Boss curse previews changed.';
  end if;
  if v_shell_description is distinct from
    'The first enemy ability that targets an allied card each battle fails.' then
    raise exception 'Protective Shell does not describe its once-per-battle effect.';
  end if;
  select count(*) into v_stale_shop_prices
  from public.bf_complex_roguelite_runs r
  cross join lateral jsonb_array_elements(coalesce(r.shop,'[]'::jsonb)) offer
  where r.status in ('active','awaiting_life')
    and offer->>'kind'='relic' and offer->>'id'='victory_dividend'
    and not coalesce((offer->>'purchased')::boolean,false)
    and (offer->>'cost')::integer<>150;
  if v_stale_shop_prices>0 then
    raise exception 'An open shop still has a stale Victory Dividend price.';
  end if;
  select count(*) into v_stale_shell_descriptions
  from public.bf_complex_roguelite_runs r
  cross join lateral jsonb_array_elements(coalesce(r.relics,'[]'::jsonb)) owned
  where r.status in ('active','awaiting_life')
    and owned->>'id'='protective_shell'
    and owned->>'description' is distinct from
      'The first enemy ability that targets an allied card each battle fails.';
  if v_stale_shell_descriptions>0 then
    raise exception 'An active run still has the old Protective Shell effect description.';
  end if;
end
$test$;
