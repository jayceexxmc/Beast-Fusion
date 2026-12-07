begin;
set local lock_timeout = '5s';
set local statement_timeout = '90s';

alter table public.bf_complex_roguelite_battles
  add column if not exists treasure_reward jsonb;

create or replace function public.bf_roguelite_bot_treasure_chance()
returns numeric
language sql immutable parallel safe
set search_path = public, pg_temp
as $function$
  select 0.10::numeric
$function$;

create or replace function public.bf_roguelite_random_treasure_reward()
returns jsonb
language plpgsql volatile security definer
set search_path = public, pg_temp
as $function$
declare
  v_weights integer[];
  v_rarities text[] := array['common','uncommon','rare','epic','mythical','legendary'];
  v_total integer := 0;
  v_roll integer;
  v_cumulative integer := 0;
  v_selected_rarity text;
  v_selected public.bf_treasure_catalog;
  v_index integer;
begin
  select crate.rarity_weights into v_weights
  from public.bf_crate_types crate
  where crate.key = 'wild';
  if v_weights is null or cardinality(v_weights) <> 6 then return null; end if;

  for v_index in 1..6 loop
    if coalesce(v_weights[v_index], 0) > 0 and exists (
      select 1 from public.bf_treasure_catalog treasure
      where treasure.active and treasure.rarity = v_rarities[v_index]
    ) then
      v_total := v_total + v_weights[v_index];
    end if;
  end loop;
  if v_total <= 0 then return null; end if;

  v_roll := floor(random() * v_total)::integer + 1;
  for v_index in 1..6 loop
    if coalesce(v_weights[v_index], 0) > 0 and exists (
      select 1 from public.bf_treasure_catalog treasure
      where treasure.active and treasure.rarity = v_rarities[v_index]
    ) then
      v_cumulative := v_cumulative + v_weights[v_index];
      if v_roll <= v_cumulative then
        v_selected_rarity := v_rarities[v_index];
        exit;
      end if;
    end if;
  end loop;

  select * into v_selected
  from public.bf_treasure_catalog treasure
  where treasure.active and treasure.rarity = v_selected_rarity
  order by random()
  limit 1;
  if v_selected.id is null then return null; end if;

  return jsonb_build_object(
    'id', v_selected.id,
    'name', v_selected.name,
    'rarity', v_selected.rarity,
    'image_path', v_selected.image_path,
    'quantity', 1
  );
end
$function$;

create or replace function public.bf_roguelite_grant_treasure(
  p_user_id uuid,
  p_reward jsonb
)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $function$
declare
  v_treasure public.bf_treasure_catalog;
begin
  if p_user_id is null or jsonb_typeof(p_reward) is distinct from 'object'
    or length(coalesce(p_reward->>'id', '')) <> 36
    or coalesce(p_reward->>'id', '') !~ '^[0-9a-f-]+$' then
    raise exception 'The Rogue Run treasure reward is invalid';
  end if;

  select * into v_treasure
  from public.bf_treasure_catalog treasure
  where treasure.id = (p_reward->>'id')::uuid;
  if not found then raise exception 'The selected treasure is unavailable'; end if;

  insert into public.bf_treasure_inventory(user_id, treasure_id, quantity)
  values (p_user_id, v_treasure.id, 1)
  on conflict (user_id, treasure_id) do update
    set quantity = public.bf_treasure_inventory.quantity + 1,
        acquired_at = clock_timestamp();

  return jsonb_build_object(
    'id', v_treasure.id,
    'name', v_treasure.name,
    'rarity', v_treasure.rarity,
    'image_path', v_treasure.image_path,
    'quantity', 1
  );
end
$function$;

do $roguelite_encounter_treasure_836$
declare
  v_definition text;
  v_old text;
  v_new text;
  v_count integer;
begin
  select pg_get_functiondef('public.bf_roguelite_encounters()'::regprocedure)
  into v_definition;
  if v_definition is null then raise exception 'Rogue Run encounter selection was not found'; end if;

  if strpos(v_definition, 'roguelite_bot_treasure_bonus_836') = 0 then
    v_old := 'v_pack jsonb;';
    v_new := v_old || ' v_treasure jsonb;';
    v_count := (length(v_definition) - length(replace(v_definition, v_old, ''))) / length(v_old);
    if v_count <> 1 then raise exception 'Could not add Rogue Run treasure selection state'; end if;
    v_definition := replace(v_definition, v_old, v_new);

    v_old := 'v_choices:=v_choices||jsonb_build_array(jsonb_build_object(';
    v_new := $insert$
      -- roguelite_bot_treasure_bonus_836: each displayed opponent gets an independent bonus roll.
      v_treasure:=null;
      if random()<public.bf_roguelite_bot_treasure_chance() then
        v_treasure:=public.bf_roguelite_random_treasure_reward();
      end if;
      $insert$ || v_old;
    v_count := (length(v_definition) - length(replace(v_definition, v_old, ''))) / length(v_old);
    if v_count <> 1 then raise exception 'Could not add the Rogue Run treasure roll'; end if;
    v_definition := replace(v_definition, v_old, v_new);

    v_old := '''card_reward'',v_card_reward,''event'',v_event,';
    v_new := '''card_reward'',v_card_reward,''treasure_reward'',v_treasure,''event'',v_event,';
    v_count := (length(v_definition) - length(replace(v_definition, v_old, ''))) / length(v_old);
    if v_count <> 1 then raise exception 'Could not include treasure in opponent choices'; end if;
    v_definition := replace(v_definition, v_old, v_new);
    execute v_definition;
  end if;
end
$roguelite_encounter_treasure_836$;

do $roguelite_treasure_settlement_836$
declare
  v_definition text;
  v_old text;
  v_new text;
  v_count integer;
begin
  select pg_get_functiondef('public.bf_roguelite_settle_match(uuid)'::regprocedure)
  into v_definition;
  if v_definition is null then raise exception 'Rogue Run reward settlement was not found'; end if;

  if strpos(v_definition, 'roguelite_treasure_settlement_836') = 0 then
    v_old := 'if v_encounter_rp>0 then'
      || E'\n  perform public.bf_roguelite_award_points(r.id,v_encounter_rp,''encounter:''||p_match::text);'
      || E'\nend if;';
    v_new := v_old || E'\n'
      || '    -- roguelite_treasure_settlement_836: deliver the saved bonus only after victory.' || E'\n'
      || '    if nullif(v_encounter->''treasure_reward'',''null''::jsonb) is not null then' || E'\n'
      || '      update public.bf_complex_roguelite_battles' || E'\n'
      || '        set treasure_reward=public.bf_roguelite_grant_treasure(r.user_id,v_encounter->''treasure_reward'')' || E'\n'
      || '        where id=b.id returning treasure_reward into b.treasure_reward;' || E'\n'
      || '    end if;';
    v_count := (length(v_definition) - length(replace(v_definition, v_old, ''))) / length(v_old);
    if v_count <> 1 then raise exception 'Could not add the win-only treasure grant'; end if;
    v_definition := replace(v_definition, v_old, v_new);

    v_old := '''encounter_rp'',v_encounter_rp,''pack_reward'',v_pack,';
    v_new := v_old || '''treasure_reward'',b.treasure_reward,';
    v_count := (length(v_definition) - length(replace(v_definition, v_old, ''))) / length(v_old);
    if v_count <> 1 then raise exception 'Could not add the treasure to the saved run result'; end if;
    v_definition := replace(v_definition, v_old, v_new);
    execute v_definition;
  end if;
end
$roguelite_treasure_settlement_836$;

do $roguelite_treasure_summary_836$
declare
  v_definition text;
  v_old text := '''pack_reward'',b.encounter_reward,';
  v_new text := '''pack_reward'',b.encounter_reward,' || E'\n    ''treasure_reward'',b.treasure_reward,';
  v_count integer;
begin
  select pg_get_functiondef('public.bf_roguelite_battle_rp_summary(uuid,uuid)'::regprocedure)
  into v_definition;
  if v_definition is null then raise exception 'Rogue Run battle summary was not found'; end if;
  if strpos(v_definition, '''treasure_reward'',b.treasure_reward') = 0 then
    v_count := (length(v_definition) - length(replace(v_definition, v_old, ''))) / length(v_old);
    if v_count <> 1 then raise exception 'Could not add the treasure to the battle reward summary'; end if;
    execute replace(v_definition, v_old, v_new);
  end if;
end
$roguelite_treasure_summary_836$;

revoke all on function public.bf_roguelite_bot_treasure_chance(),
  public.bf_roguelite_random_treasure_reward(),
  public.bf_roguelite_grant_treasure(uuid, jsonb)
  from public, anon, authenticated;

notify pgrst, 'reload schema';
commit;
