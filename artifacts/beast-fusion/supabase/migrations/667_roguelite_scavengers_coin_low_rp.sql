begin;
set local lock_timeout='5s';
set local statement_timeout='60s';

do $migration$
declare
  v_definition text;
  v_old text;
  v_new text;
  v_count integer;
begin
  select pg_get_functiondef('public.bf_roguelite_settle_match(uuid)'::regprocedure)
    into v_definition;
  if v_definition is null then
    raise exception 'The live Roguelite settlement function was not found.';
  end if;

  if strpos(v_definition,'battle_rp_before_scavengers<=15')=0 then
    v_old:=$old$rp_before integer; rp_after integer; points_earned integer; coin_reward integer:=0;$old$;
    v_new:=$new$rp_before integer; rp_after integer; points_earned integer; coin_reward integer:=0;
  battle_rp_before_scavengers integer:=0;$new$;
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then
      raise exception 'Expected exactly one Roguelite settlement RP declaration.';
    end if;
    v_definition:=replace(v_definition,v_old,v_new);

    v_old:=$old$    if exists(select 1 from jsonb_array_elements(r.relics) relic where relic->>'id'='scavengers_coin')
      and exists(select 1 from jsonb_array_elements(coalesce(m.state->'board','[]'::jsonb)) card
        where card->>'ownerId'='00000000-0000-4000-8000-000000000001'
          and not coalesce((card->>'destroyed')::boolean,false)) then bonus_rp:=bonus_rp+3; end if;$old$;
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then
      raise exception 'Expected exactly one existing Scavenger''s Coin win condition.';
    end if;
    v_definition:=replace(v_definition,v_old,'');

    v_old:=$old$  select coalesce(sum(amount),0)::integer into points_earned$old$;
    v_new:=$new$  if exists(
     select 1 from jsonb_array_elements(coalesce(r.relics,'[]'::jsonb)) relic
     where relic->>'id'='scavengers_coin'
   ) then
     select coalesce(sum(amount),0)::integer into battle_rp_before_scavengers
     from public.bf_complex_roguelite_rp_events
     where run_id=r.id and (
       event_key like 'turn:'||p_match::text||':%'
       or event_key in (
         'margin:'||p_match::text,
         'relic-win:'||p_match::text,
         'event:'||b.id::text,
         'event-fallback:'||b.id::text,
         'event-magnet:'||b.id::text,
         'lucky-clover:'||b.id::text
       )
     );
     if battle_rp_before_scavengers<=15 then
       perform public.bf_roguelite_award_points(r.id,5,'scavengers-coin:'||p_match::text);
     end if;
   end if;

  select coalesce(sum(amount),0)::integer into points_earned$new$;
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then
      raise exception 'Expected exactly one settlement summary point calculation.';
    end if;
    v_definition:=replace(v_definition,v_old,v_new);

    v_old:=$old$      'event-magnet:'||b.id::text,
      'lucky-clover:'||b.id::text$old$;
    v_new:=$new$      'event-magnet:'||b.id::text,
      'lucky-clover:'||b.id::text,
      'scavengers-coin:'||p_match::text$new$;
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then
      raise exception 'Expected exactly one settlement RP event-key list.';
    end if;
    v_definition:=replace(v_definition,v_old,v_new);
    execute v_definition;
  end if;
end
$migration$;

do $summary$
declare
  v_definition text;
  v_old text;
  v_new text;
  v_count integer;
begin
  select pg_get_functiondef('public.bf_roguelite_battle_rp_summary(uuid,uuid)'::regprocedure)
    into v_definition;
  if v_definition is null then
    raise exception 'The Roguelite RP summary function was not found.';
  end if;

  v_old:=$old$where run_id=m.roguelite_run_id and event_key='relic-win:'||p_match::text;$old$;
  v_new:=$new$where run_id=m.roguelite_run_id
     and event_key in ('relic-win:'||p_match::text,'scavengers-coin:'||p_match::text);$new$;
  if strpos(v_definition,'scavengers-coin:')=0 then
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then
      raise exception 'Expected exactly one relic-RP event lookup in the summary function.';
    end if;
    v_definition:=replace(v_definition,v_old,v_new);
    execute v_definition;
  end if;
end
$summary$;

update public.bf_complex_roguelite_relics
set description='Gain 5 RP if you gained 15 or less RP from a battle.'
where id='scavengers_coin';

update public.bf_complex_roguelite_runs r
set relics=(
  select coalesce(jsonb_agg(
    case when relic->>'id'='scavengers_coin'
      then jsonb_set(
        relic,
        '{description}',
        to_jsonb('Gain 5 RP if you gained 15 or less RP from a battle.'::text),
        true
      )
      else relic
    end order by ordinal
  ),'[]'::jsonb)
  from jsonb_array_elements(coalesce(r.relics,'[]'::jsonb))
    with ordinality as relics(relic,ordinal)
),
updated_at=clock_timestamp()
where exists(
  select 1 from jsonb_array_elements(coalesce(r.relics,'[]'::jsonb)) relic
  where relic->>'id'='scavengers_coin'
);

do $verify$
declare
  v_settle text;
  v_summary text;
  v_description text;
begin
  select pg_get_functiondef('public.bf_roguelite_settle_match(uuid)'::regprocedure) into v_settle;
  select pg_get_functiondef('public.bf_roguelite_battle_rp_summary(uuid,uuid)'::regprocedure) into v_summary;
  select description into v_description
  from public.bf_complex_roguelite_relics where id='scavengers_coin';

  if strpos(v_settle,'battle_rp_before_scavengers<=15')=0
    or strpos(v_settle,'scavengers-coin:')=0
    or strpos(v_summary,'scavengers-coin:')=0
    or v_description is distinct from 'Gain 5 RP if you gained 15 or less RP from a battle.' then
    raise exception 'Scavenger''s Coin low-RP reward did not install completely.';
  end if;
end
$verify$;

notify pgrst,'reload schema';
commit;
