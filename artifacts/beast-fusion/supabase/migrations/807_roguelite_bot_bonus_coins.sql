begin;
set local lock_timeout='5s';
set local statement_timeout='60s';

create or replace function public.bf_roguelite_bonus_coin_amount(p_roll double precision)
returns integer
language sql immutable parallel safe
set search_path=public,pg_temp
as $$
  select case
    when p_roll>=0 and p_roll<0.05 then 100
    when p_roll>=0.05 and p_roll<0.10 then 200
    when p_roll>=0.10 and p_roll<0.15 then 300
    else 0
  end
$$;

revoke all on function public.bf_roguelite_bonus_coin_amount(double precision)
  from public,anon,authenticated;

do $roguelite_bonus_coin_offers_807$
declare
  v_definition text;
  v_old text;
  v_new text;
  v_count integer;
begin
  select pg_get_functiondef('public.bf_roguelite_encounters()'::regprocedure)
    into v_definition;
  if v_definition is null then
    raise exception 'The Roguelite encounter generator was not found.';
  end if;

  if strpos(v_definition,'roguelite_bonus_coin_offers_807')=0 then
    v_old:='v_fusion_available boolean;';
    v_new:=v_old||' v_bonus_coins integer;';
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then
      raise exception 'Could not add the Roguelite bonus coin offer variable.';
    end if;
    v_definition:=replace(v_definition,v_old,v_new);

    v_old:='      v_choices:=v_choices||jsonb_build_array(jsonb_build_object(';
    v_new:='      -- roguelite_bonus_coin_offers_807: only non-RP, non-Boss bots roll coins.'
      ||E'\n      v_bonus_coins:=case when not v_is_boss and coalesce(v_boost,0)=0'
      ||' then public.bf_roguelite_bonus_coin_amount(random()) else 0 end;'
      ||E'\n'||v_old;
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then
      raise exception 'Could not locate the Roguelite opponent offer assembly.';
    end if;
    v_definition:=replace(v_definition,v_old,v_new);

    v_old:='''boss'',v_is_boss,''optional'',v_optional,''rp_boost'',v_boost,';
    v_new:='''boss'',v_is_boss,''optional'',v_optional,''rp_boost'',v_boost,'
      ||'''bonus_coins'',v_bonus_coins,';
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then
      raise exception 'Could not include the bonus coin amount in the opponent preview.';
    end if;
    v_definition:=replace(v_definition,v_old,v_new);
    execute v_definition;
  end if;
end
$roguelite_bonus_coin_offers_807$;

-- Existing unselected offers are safe to refresh; selected battles keep their
-- original preview and reward. RP-eligible opponents are not modified.
update public.bf_roguelite_encounter_sets s
set choices=(
  select coalesce(jsonb_agg(
    case
      when not coalesce((choice->>'boss')::boolean,false)
        and coalesce((choice->>'rp_boost')::integer,0)=0
        and nullif(choice->'bonus_coins','null'::jsonb) is null
      then jsonb_set(choice,'{bonus_coins}',
        to_jsonb(public.bf_roguelite_bonus_coin_amount(random())),true)
      else choice
    end order by ordinal
  ),'[]'::jsonb)
  from jsonb_array_elements(s.choices) with ordinality as offers(choice,ordinal)
)
from public.bf_complex_roguelite_runs r
where r.id=s.run_id and r.status='active' and r.level=s.level
  and s.selected_id is null
  and exists(
    select 1 from jsonb_array_elements(s.choices) choice
    where not coalesce((choice->>'boss')::boolean,false)
      and coalesce((choice->>'rp_boost')::integer,0)=0
      and nullif(choice->'bonus_coins','null'::jsonb) is null
  );

do $roguelite_bonus_coin_settlement_807$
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

  if strpos(v_definition,'roguelite_bonus_coin_settlement_807')=0 then
    v_old:='v_encounter jsonb; v_pack jsonb; v_encounter_rp integer:=0;';
    v_new:=v_old||' v_bonus_coins integer:=0;';
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then
      raise exception 'Could not add the Roguelite settlement bonus coin variable.';
    end if;
    v_definition:=replace(v_definition,v_old,v_new);

    v_old:='won:=m.state->>''winnerUserId''=m.host_user_id::text;';
    v_new:=v_old||E'\nv_encounter:=b.opponent_deck->''encounter'';';
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then
      raise exception 'Could not load the saved encounter before awarding coins.';
    end if;
    v_definition:=replace(v_definition,v_old,v_new);

    v_old:='insert into public.bf_wallets(user_id) values(r.user_id) on conflict do nothing;';
    v_new:=$new$-- roguelite_bonus_coin_settlement_807: preserve the base and relic payout.
if not b.boss
  and coalesce(v_encounter->>'rp_boost','0')='0'
  and v_encounter->>'bonus_coins' in ('100','200','300') then
  v_bonus_coins:=(v_encounter->>'bonus_coins')::integer;
  coin_reward:=coin_reward+v_bonus_coins;
end if;
$new$||v_old;
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then
      raise exception 'Could not locate the Roguelite wallet credit boundary.';
    end if;
    v_definition:=replace(v_definition,v_old,v_new);

    v_old:=$old$summary:='Victory · +'||coin_reward::text||' coins.';$old$;
    v_new:=$new$summary:='Victory · +'||coin_reward::text||' coins.';
if v_bonus_coins>0 then
  summary:=summary||' Includes +'||v_bonus_coins::text||' bonus coins.';
end if;$new$;
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then
      raise exception 'Could not include the bonus coin amount in the victory summary.';
    end if;
    v_definition:=replace(v_definition,v_old,v_new);

    v_old:=$old$'summary',summary,'auto_retry',auto_retry$old$;
    v_new:=$new$'summary',summary,'bonus_coins',v_bonus_coins,'auto_retry',auto_retry$new$;
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then
      raise exception 'Could not include bonus coins in the Roguelite result receipt.';
    end if;
    v_definition:=replace(v_definition,v_old,v_new);

    v_old:=$old$jsonb_build_object('source','complex_roguelite_win','run_id',r.id,'boss',b.boss)$old$;
    v_new:=$new$jsonb_build_object('source','complex_roguelite_win','run_id',r.id,
      'boss',b.boss,'bonus_coins',v_bonus_coins)$new$;
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then
      raise exception 'Could not add bonus coin details to the wallet receipt.';
    end if;
    v_definition:=replace(v_definition,v_old,v_new);

    execute v_definition;
  end if;
end
$roguelite_bonus_coin_settlement_807$;

do $verify_roguelite_bonus_coins_807$
declare
  v_encounters text;
  v_settlement text;
begin
  select pg_get_functiondef('public.bf_roguelite_encounters()'::regprocedure)
    into v_encounters;
  select pg_get_functiondef('public.bf_roguelite_settle_match(uuid)'::regprocedure)
    into v_settlement;

  if public.bf_roguelite_bonus_coin_amount(0)<>100
    or public.bf_roguelite_bonus_coin_amount(0.05)<>200
    or public.bf_roguelite_bonus_coin_amount(0.10)<>300
    or public.bf_roguelite_bonus_coin_amount(0.15)<>0
    or strpos(v_encounters,'roguelite_bonus_coin_offers_807')=0
    or strpos(v_encounters,'coalesce(v_boost,0)=0')=0
    or strpos(v_settlement,'roguelite_bonus_coin_settlement_807')=0
    or strpos(v_settlement,'v_bonus_coins')=0 then
    raise exception 'Roguelite bot bonus coin offers or settlement are incomplete.';
  end if;
end
$verify_roguelite_bonus_coins_807$;

notify pgrst,'reload schema';
commit;
