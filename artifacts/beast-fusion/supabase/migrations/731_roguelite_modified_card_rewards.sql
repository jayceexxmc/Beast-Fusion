begin;
set local lock_timeout='5s';
set local statement_timeout='60s';

create or replace function public.bf_roguelite_modified_card_reward_chance()
returns double precision
language sql immutable parallel safe
set search_path=public,pg_temp
as $$
  select 0.05::double precision
$$;

create or replace function public.bf_roguelite_modified_card_power_limit(p_rarity text)
returns integer
language sql immutable parallel safe
set search_path=public,pg_temp
as $$
  select case lower(coalesce(p_rarity,''))
    when 'common' then 12
    when 'uncommon' then 12
    when 'rare' then 24
    when 'epic' then 24
    else 30
  end
$$;

create or replace function public.bf_roguelite_maybe_modify_card_reward(p_card jsonb)
returns jsonb
language plpgsql volatile
set search_path=public,pg_temp
as $$
declare
  v_limit integer;
begin
  if p_card is null
    or jsonb_typeof(p_card)<>'object'
    or p_card ? 'fixed_power'
    or random()>=public.bf_roguelite_modified_card_reward_chance() then
    return p_card;
  end if;

  v_limit:=public.bf_roguelite_modified_card_power_limit(p_card->>'rarity');
  return p_card||jsonb_build_object('fixed_power',1+floor(random()*v_limit)::integer);
end
$$;

revoke all on function public.bf_roguelite_modified_card_reward_chance()
  from public,anon,authenticated;
revoke all on function public.bf_roguelite_modified_card_power_limit(text)
  from public,anon,authenticated;
revoke all on function public.bf_roguelite_maybe_modify_card_reward(jsonb)
  from public,anon,authenticated;

-- Only newly generated, unselected encounter sets receive modified card rewards.
do $modified_card_offer_731$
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

  if strpos(v_definition,'roguelite_modified_card_rewards_731')=0 then
    v_old:='if v_card_reward is not null then v_pack:=null; end if;';
    v_new:='-- roguelite_modified_card_rewards_731'
      ||E'\n   v_card_reward:=public.bf_roguelite_maybe_modify_card_reward(v_card_reward);'
      ||E'\n   if v_card_reward is not null then v_pack:=null; end if;';
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then
      raise exception 'Could not insert the modified-card reward roll at the card-offer boundary.';
    end if;
    execute replace(v_definition,v_old,v_new);
  end if;
end
$modified_card_offer_731$;

-- Preserve the exact modified Power on the individual run copy, not the collection card.
do $modified_card_settlement_731$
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

  if strpos(v_definition,'roguelite_modified_card_settlement_731')=0 then
    v_old:='v_encounter jsonb; v_pack jsonb; v_encounter_rp integer:=0;';
    v_new:=v_old||' v_encounter_card_copy_id uuid; v_encounter_card_fixed_power integer;';
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then
      raise exception 'Could not add the modified-card settlement variables.';
    end if;
    v_definition:=replace(v_definition,v_old,v_new);

    v_old:='select c.* into v_encounter_card_row from public.cards c';
    v_new:=$patch$-- roguelite_modified_card_settlement_731: fixed Power belongs to the new run copy.
perform public.bf_roguelite_sync_card_copies(r.id);
v_encounter_card_fixed_power:=nullif(v_encounter->'card_reward'->>'fixed_power','')::integer;
if v_encounter_card_fixed_power is not null then
  if v_encounter_card_fixed_power<1
    or v_encounter_card_fixed_power>public.bf_roguelite_modified_card_power_limit(
      v_encounter->'card_reward'->>'rarity'
    ) then
    raise exception 'The advertised modified-card Power is outside its rarity range.';
  end if;
  select copy.copy_id into v_encounter_card_copy_id
  from public.bf_complex_roguelite_card_copies copy
  where copy.run_id=r.id and copy.source_card_id=v_encounter_card_id
  order by copy.copy_number desc
  limit 1;
  if v_encounter_card_copy_id is null then
    raise exception 'The modified card copy could not be tracked for this run.';
  end if;
  update public.bf_complex_roguelite_runs
  set card_modifiers=jsonb_set(
    coalesce(card_modifiers,'{}'::jsonb),
    array[v_encounter_card_copy_id::text],
    coalesce(card_modifiers->v_encounter_card_copy_id::text,'{}'::jsonb)
      ||jsonb_build_object('fixed_power',v_encounter_card_fixed_power),
    true
  ),
  updated_at=clock_timestamp()
  where id=r.id;
end if;
select c.* into v_encounter_card_row from public.cards c$patch$;
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then
      raise exception 'Could not attach fixed Power to the newly tracked run copy.';
    end if;
    v_definition:=replace(v_definition,v_old,v_new);

    v_old:='summary:=summary||'' Card reward: ''||(v_encounter_card_reward->>''name'')||''.'';';
    v_new:=$receipt$if v_encounter_card_fixed_power is not null then
  v_encounter_card_reward:=v_encounter_card_reward
    ||jsonb_build_object('fixed_power',v_encounter_card_fixed_power);
end if;
summary:=summary||' Card reward: '||(v_encounter_card_reward->>'name')||'.';
if v_encounter_card_fixed_power is not null then
  summary:=summary||' Modified card · fixed Power '||v_encounter_card_fixed_power::text||'.';
end if;$receipt$;
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then
      raise exception 'Could not include modified Power in the Roguelite win receipt.';
    end if;
    v_definition:=replace(v_definition,v_old,v_new);
    execute v_definition;
  end if;
end
$modified_card_settlement_731$;

do $verify$
declare
  v_encounters text;
  v_settlement text;
begin
  select pg_get_functiondef('public.bf_roguelite_encounters()'::regprocedure)
    into v_encounters;
  select pg_get_functiondef('public.bf_roguelite_settle_match(uuid)'::regprocedure)
    into v_settlement;

  if public.bf_roguelite_modified_card_reward_chance()<>0.05
    or public.bf_roguelite_modified_card_power_limit('common')<>12
    or public.bf_roguelite_modified_card_power_limit('uncommon')<>12
    or public.bf_roguelite_modified_card_power_limit('rare')<>24
    or public.bf_roguelite_modified_card_power_limit('epic')<>24
    or public.bf_roguelite_modified_card_power_limit('legendary')<>30
    or strpos(v_encounters,'roguelite_modified_card_rewards_731')=0
    or strpos(v_settlement,'roguelite_modified_card_settlement_731')=0
    or to_regclass('public.bf_complex_roguelite_card_copies') is null then
    raise exception 'Modified Roguelite card rewards did not install completely.';
  end if;
end
$verify$;

notify pgrst,'reload schema';
commit;
