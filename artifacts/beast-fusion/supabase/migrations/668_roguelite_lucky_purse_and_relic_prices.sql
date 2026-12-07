begin;
set local lock_timeout='5s';
set local statement_timeout='60s';

do $price_patch$
declare
  v_definition text;
  v_old text:=$old$'cost',30,$old$;
  v_new text:=$new$'cost',case when picked.id in ('lucky_purse','protective_shell') then 90 else 30 end,$new$;
  v_count integer;
begin
  select pg_get_functiondef('public.bf_roguelite_refresh_shop(uuid)'::regprocedure)
    into v_definition;
  if v_definition is null then
    raise exception 'The Roguelite shop refresh function was not found.';
  end if;
  if strpos(v_definition,'picked.id in (''lucky_purse'',''protective_shell'') then 90')=0 then
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then
      raise exception 'Expected exactly one standard relic-price expression in the Roguelite shop.';
    end if;
    execute replace(v_definition,v_old,v_new);
  end if;
end
$price_patch$;

do $purchase_patch$
declare
  v_definition text;
  v_old text;
  v_new text;
  v_count integer;
begin
  select pg_get_functiondef('public.bf_roguelite_action(uuid,text,jsonb)'::regprocedure)
    into v_definition;
  if v_definition is null then
    raise exception 'The Roguelite action function was not found.';
  end if;
  if strpos(v_definition,'relic:lucky_purse:')>0 then
    v_old:=$old$      if item_id='lucky_purse' then
        perform public.bf_roguelite_award_points(r.id,20,'relic:lucky_purse:'||r.id::text);
      elsif item_id='ability_crystal' then$old$;
    v_new:=$new$      if item_id='ability_crystal' then$new$;
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then
      raise exception 'Expected exactly one Lucky Purse purchase bonus in the Roguelite action function.';
    end if;
    execute replace(v_definition,v_old,v_new);
  end if;
end
$purchase_patch$;

do $settlement_patch$
declare
  v_definition text;
  v_old text;
  v_new text;
  v_count integer;
begin
  select pg_get_functiondef('public.bf_roguelite_settle_match(uuid)'::regprocedure)
    into v_definition;
  if v_definition is null then
    raise exception 'The Roguelite settlement function was not found.';
  end if;

  if strpos(v_definition,'lucky-purse:')=0 then
    v_old:=$old$  if exists(
     select 1 from jsonb_array_elements(coalesce(r.relics,'[]'::jsonb)) relic
     where relic->>'id'='scavengers_coin'
   ) then$old$;
    v_new:=$new$  if exists(
     select 1 from jsonb_array_elements(coalesce(r.relics,'[]'::jsonb)) relic
     where relic->>'id'='lucky_purse'
   ) then
     perform public.bf_roguelite_award_points(
       r.id,1+floor(random()*3)::integer,'lucky-purse:'||p_match::text
     );
   end if;

  if exists(
     select 1 from jsonb_array_elements(coalesce(r.relics,'[]'::jsonb)) relic
     where relic->>'id'='scavengers_coin'
   ) then$new$;
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then
      raise exception 'Expected exactly one Scavenger''s Coin settlement block.';
    end if;
    v_definition:=replace(v_definition,v_old,v_new);

    v_old:=$old$         'lucky-clover:'||b.id::text
       )
     );
     if battle_rp_before_scavengers<=15 then$old$;
    v_new:=$new$         'lucky-clover:'||b.id::text,
         'lucky-purse:'||p_match::text
       )
     );
     if battle_rp_before_scavengers<=15 then$new$;
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then
      raise exception 'Expected exactly one Scavenger''s Coin threshold event list.';
    end if;
    v_definition:=replace(v_definition,v_old,v_new);

    v_old:=$old$      'lucky-clover:'||b.id::text,
      'scavengers-coin:'||p_match::text$old$;
    v_new:=$new$      'lucky-clover:'||b.id::text,
      'lucky-purse:'||p_match::text,
      'scavengers-coin:'||p_match::text$new$;
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then
      raise exception 'Expected exactly one Roguelite settlement RP total event list.';
    end if;
    v_definition:=replace(v_definition,v_old,v_new);
    execute v_definition;
  end if;
end
$settlement_patch$;

do $summary_patch$
declare
  v_definition text;
  v_old text;
  v_new text;
  v_count integer;
begin
  select pg_get_functiondef('public.bf_roguelite_battle_rp_summary(uuid,uuid)'::regprocedure)
    into v_definition;
  if v_definition is null then
    raise exception 'The Roguelite battle RP summary function was not found.';
  end if;
  if strpos(v_definition,'lucky-purse:')=0 then
    v_old:=$old$and event_key in ('relic-win:'||p_match::text,'scavengers-coin:'||p_match::text);$old$;
    v_new:=$new$and event_key in ('relic-win:'||p_match::text,'lucky-purse:'||p_match::text,'scavengers-coin:'||p_match::text);$new$;
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then
      raise exception 'Expected exactly one relic RP event list in the battle summary.';
    end if;
    execute replace(v_definition,v_old,v_new);
  end if;
end
$summary_patch$;

update public.bf_complex_roguelite_relics
set description='Gain 1–3 bonus RP after every match.'
where id='lucky_purse';

update public.bf_complex_roguelite_runs r
set relics=(
  select coalesce(jsonb_agg(
    case when relic->>'id'='lucky_purse'
      then jsonb_set(relic,'{description}',to_jsonb('Gain 1–3 bonus RP after every match.'::text),true)
      else relic
    end order by ordinal
  ),'[]'::jsonb)
  from jsonb_array_elements(coalesce(r.relics,'[]'::jsonb)) with ordinality as owned(relic,ordinal)
),
shop=(
  select coalesce(jsonb_agg(
    case when offer->>'kind'='relic' and offer->>'id'='lucky_purse'
      then jsonb_set(
        jsonb_set(offer,'{cost}',to_jsonb(90),true),
        '{description}',to_jsonb('Gain 1–3 bonus RP after every match.'::text),true
      )
      when offer->>'kind'='relic' and offer->>'id'='protective_shell'
        then jsonb_set(offer,'{cost}',to_jsonb(90),true)
      else offer
    end order by ordinal
  ),'[]'::jsonb)
  from jsonb_array_elements(coalesce(r.shop,'[]'::jsonb)) with ordinality as available(offer,ordinal)
),
updated_at=clock_timestamp()
where exists(
  select 1 from jsonb_array_elements(coalesce(r.relics,'[]'::jsonb)) owned
  where owned->>'id'='lucky_purse'
) or exists(
  select 1 from jsonb_array_elements(coalesce(r.shop,'[]'::jsonb)) offer
  where offer->>'kind'='relic' and offer->>'id' in ('lucky_purse','protective_shell')
);

do $verify$
declare
  v_shop text;
  v_action text;
  v_settle text;
  v_summary text;
  v_lucky_description text;
begin
  select pg_get_functiondef('public.bf_roguelite_refresh_shop(uuid)'::regprocedure) into v_shop;
  select pg_get_functiondef('public.bf_roguelite_action(uuid,text,jsonb)'::regprocedure) into v_action;
  select pg_get_functiondef('public.bf_roguelite_settle_match(uuid)'::regprocedure) into v_settle;
  select pg_get_functiondef('public.bf_roguelite_battle_rp_summary(uuid,uuid)'::regprocedure) into v_summary;
  select description into v_lucky_description
    from public.bf_complex_roguelite_relics where id='lucky_purse';

  if strpos(v_shop,'picked.id in (''lucky_purse'',''protective_shell'') then 90')=0
    or strpos(v_action,'relic:lucky_purse:')>0
    or strpos(v_settle,'1+floor(random()*3)::integer')=0
    or strpos(v_settle,$needle$'lucky-purse:'||p_match::text$needle$)=0
    or strpos(v_summary,$needle$'lucky-purse:'||p_match::text$needle$)=0
    or v_lucky_description is distinct from 'Gain 1–3 bonus RP after every match.' then
    raise exception 'Lucky Purse reward, shop prices, or RP summary did not install completely.';
  end if;
end
$verify$;

notify pgrst,'reload schema';
commit;
