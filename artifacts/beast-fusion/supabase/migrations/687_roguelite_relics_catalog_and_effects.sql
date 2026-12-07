begin;
set local lock_timeout='5s';
set local statement_timeout='60s';

insert into public.bf_complex_roguelite_relics(id,name,description,cursed) values
('tidal_crown','Tidal Crown','Water cards played into a lane that already contains an allied Water card gain +2 Power.',false),
('skyfeather','Skyfeather','Allied Air cards gain +1 Power whenever they move to another lane.',false),
('earthen_core','Earthen Core','Allied Earth cards cannot lose more than 2 Power from a single enemy ability.',false),
('elemental_fusion','Elemental Fusion','Allied cards with Air, Earth, and Water gain +3 Power during battle.',false),
('raincaller','Raincaller','At the beginning of Turn 3, allied Water cards gain +1 Power.',false),
('storm_conductor','Storm Conductor','Whenever an allied Air card gains Power, a random allied Water card gains +1 Power.',false),
('stoneheart','Stoneheart','Allied Earth cards gain +1 Power for every other allied Earth card in their lane.',false),
('elemental_balance','Elemental Balance','If your board represents all three elements, all allied cards gain +1 Power.',false),
('overcurrent','Overcurrent','The first allied card to activate an elemental ability each turn gains an extra +1 Power.',false),
('prismatic_shard','Prismatic Shard','Once per battle, change one allied card to a random element until the battle ends.',false),
('last_word','Last Word','Your final card played during a battle gains +4 Power.',false),
('lane_specialist','Lane Specialist','At the beginning of each battle, choose a random allied lane. Allied cards there gain +2 Power.',false),
('strategic_retreat','Strategic Retreat','Once per battle, return one allied card to your hand before it would be destroyed.',false),
('quick_deployment','Quick Deployment','Your first card played on Turn 2 does not use a play action.',false),
('formation_tactics','Formation Tactics','If you have an allied card in all three lanes, all allied cards gain +1 Power.',false),
('reserve_forces','Reserve Forces','At the beginning of Turn 4, summon a random animal token with 5–10 Power into an open allied slot.',false),
('lane_breaker','Lane Breaker','Once per battle, move one allied card into an enemy-occupied lane. It gains +2 Power on arrival.',false),
('perfect_timing','Perfect Timing','Win at least one lane on the final turn to gain +3 RP.',false),
('second_placement','Second Placement','Your second card played each turn gains +1 Power.',false),
('ability_amplifier','Ability Amplifier','The first allied ability that increases Power each turn adds +2 more Power.',false),
('echo_chamber','Echo Chamber','Once per battle, repeat the revealed effect of one allied card''s ability.',false),
('wild_instinct','Wild Instinct','At the beginning of battle, one random allied card gains a random ability for that battle.',false),
('predators_trophy','Predator''s Trophy','When an allied card destroys an enemy, the allied card gains +1 Power.',false),
('toxic_catalyst','Toxic Catalyst','Whenever an allied ability reduces an enemy''s Power, that enemy loses 1 additional Power.',false),
('guardians_oath','Guardian''s Oath','The first allied card that protects another allied card each battle gains +3 Power.',false),
('evolutionary_memory','Evolutionary Memory','When an allied card returns from destruction, it gains +1 Power for each turn that passed.',false),
('ability_collector','Ability Collector','Your final card played gains +1 Power for each different allied ability on your board, up to +5.',false),
('unstable_mutation','Unstable Mutation','At the end of Turn 3, randomly replace one enemy card''s ability with another eligible ability.',false),
('chain_reaction','Chain Reaction','Whenever two or more allied abilities activate in one turn, a random allied card gains +1 Power.',false),
('desperate_measures','Desperate Measures','If you control no lanes at the end of a turn, all allied cards gain +2 Power.',false),
('second_chance','Second Chance','Once per battle, prevent an allied card from being destroyed and return it to your hand.',false),
('unyielding_formation','Unyielding Formation','Allied cards in lanes you are losing gain +2 Power.',false),
('resilience_charm','Resilience Charm','At the beginning of each odd-numbered turn, your lowest-Power allied card gains +2 Power.',false),
('final_stand','Final Stand','On the final turn, all allied cards gain +1 Power if you are losing the match.',false),
('emergency_evolution','Emergency Evolution','Once per battle, when an allied card falls below its Base Power, restore it to Base Power.',false),
('sacrificial_pact','Sacrificial Pact','At the beginning of Turn 4, destroy your lowest-Power allied card and divide its Power among your remaining allied cards.',false),
('iron_resolve','Iron Resolve','Each allied card''s ability can resist a second nullification once per battle.',false),
('steamcore_heart','Steamcore Heart','The first time you lose a lane in a battle, your lowest-Power allied card gains +4 Power.',false),
('royal_treasury','Royal Treasury','Gain 100 additional coins after winning a non-Boss battle.',false),
('boss_slayer_medal','Boss Slayer''s Medal','Gain 250 additional coins after defeating a Boss.',false),
('rogues_fortune','Rogue''s Fortune','Gain +3 RP after winning a battle without using all available card plays.',false),
('collectors_compass','Collector''s Compass','Each card gained from a pack has a 10% chance to grant one additional random card.',false),
('mystery_merchant','Mystery Merchant','Each time you return to the shop, one random RP-priced item costs 25% less, rounded up.',false),
('relic_hunter','Relic Hunter','Every 10 battle victories guarantees a random relic.',false),
('fusion_fortune','Fusion Fortune','Gain +5 RP whenever you obtain a Fusion card.',false),
('veterans_experience','Veteran''s Experience','Every 10 consecutive battle wins grants a random non-exclusive card.',false),
('boss_preparation','Boss Preparation','Before each Boss battle, one random allied card gains +5 Power for that battle.',false)
on conflict(id) do update set name=excluded.name,description=excluded.description,cursed=false;

update public.bf_complex_roguelite_relics
set description='Gain +5 RP after winning a battle.'
where id='victory_dividend' and cursed=false;

update public.bf_complex_roguelite_runs r
set shop=(
  select coalesce(jsonb_agg(
    case when offer->>'kind'='relic' and offer->>'id'='victory_dividend'
      then jsonb_set(offer,'{cost}','150'::jsonb,true)
      else offer end
    order by ordinal
  ),'[]'::jsonb)
  from jsonb_array_elements(coalesce(r.shop,'[]'::jsonb)) with ordinality as shop_offer(offer,ordinal)
)
where r.status in ('active','awaiting_life')
  and exists(select 1 from jsonb_array_elements(coalesce(r.shop,'[]'::jsonb)) offer
    where offer->>'kind'='relic' and offer->>'id'='victory_dividend'
      and not coalesce((offer->>'purchased')::boolean,false));

do $roguelite_relic_prices_687$
declare
  v_definition text;
  v_old text:=$old$when 'victory_dividend' then 75$old$;
  v_new text:=$new$/* roguelite_relic_prices_687 */
      when 'victory_dividend' then 150
      when 'tidal_crown' then 65 when 'skyfeather' then 55
      when 'earthen_core' then 75 when 'elemental_fusion' then 100
      when 'raincaller' then 55 when 'storm_conductor' then 65
      when 'stoneheart' then 75 when 'elemental_balance' then 85
      when 'overcurrent' then 70 when 'prismatic_shard' then 60
      when 'last_word' then 75 when 'lane_specialist' then 65
      when 'strategic_retreat' then 80 when 'quick_deployment' then 110
      when 'formation_tactics' then 80 when 'reserve_forces' then 100
      when 'lane_breaker' then 85 when 'perfect_timing' then 125
      when 'second_placement' then 65 when 'ability_amplifier' then 90
      when 'echo_chamber' then 120 when 'wild_instinct' then 95
      when 'predators_trophy' then 85 when 'toxic_catalyst' then 90
      when 'guardians_oath' then 70 when 'evolutionary_memory' then 85
      when 'ability_collector' then 100 when 'unstable_mutation' then 90
      when 'chain_reaction' then 95 when 'desperate_measures' then 100
      when 'second_chance' then 95 when 'unyielding_formation' then 100
      when 'resilience_charm' then 75 when 'final_stand' then 65
      when 'emergency_evolution' then 85 when 'sacrificial_pact' then 80
      when 'iron_resolve' then 85 when 'steamcore_heart' then 75
      when 'royal_treasury' then 90 when 'boss_slayer_medal' then 100
      when 'rogues_fortune' then 125 when 'collectors_compass' then 150
      when 'mystery_merchant' then 110 when 'relic_hunter' then 500
      when 'fusion_fortune' then 130 when 'veterans_experience' then 100
      when 'boss_preparation' then 120$new$;
  v_count integer;
begin
  select pg_get_functiondef('public.bf_roguelite_refresh_shop(uuid)'::regprocedure)
    into v_definition;
  if v_definition is null then raise exception 'The Roguelite shop refresh function was not found.'; end if;
  if strpos(v_definition,'roguelite_relic_prices_687')=0 then
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then raise exception 'Could not safely update Roguelite relic prices.'; end if;
    execute replace(v_definition,v_old,v_new);
  end if;
end
$roguelite_relic_prices_687$;

do $mystery_merchant_discount_687$
declare
  v_definition text;
  v_old text:=$old$  return result;$old$;
  v_new text:=$new$  -- mystery_merchant_discount_687
  if exists(select 1 from jsonb_array_elements(coalesce(r.relics,'[]'::jsonb)) relic
    where relic->>'id'='mystery_merchant') then
    declare v_selected_ordinal bigint;
    begin
      select ordinal into v_selected_ordinal
      from jsonb_array_elements(result) with ordinality as shop_item(item,ordinal)
      where coalesce(shop_item.item->>'currency','RP')='RP'
        and coalesce((shop_item.item->>'cost')::integer,0)>0
      order by random()
      limit 1;
      if v_selected_ordinal is not null then
        select jsonb_agg(
          case when ordinal=v_selected_ordinal then
            item||jsonb_build_object(
              'original_cost',(item->>'cost')::integer,
              'cost',ceil((item->>'cost')::numeric*0.75)::integer,
              'mystery_discount',true
            )
          else item end order by ordinal
        ) into result
        from jsonb_array_elements(result) with ordinality as shop_item(item,ordinal);
      end if;
    end;
  end if;
  return result;$new$;
  v_count integer;
begin
  select pg_get_functiondef('public.bf_roguelite_refresh_shop(uuid)'::regprocedure)
    into v_definition;
  if v_definition is null then raise exception 'The Roguelite shop refresh function was not found.'; end if;
  if strpos(v_definition,'mystery_merchant_discount_687')=0 then
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then raise exception 'Could not safely add the Mystery Merchant shop discount.'; end if;
    execute replace(v_definition,v_old,v_new);
  end if;
end
$mystery_merchant_discount_687$;

do $positive_bot_relics_687$
declare
  v_definition text;
  v_old text;
  v_new text;
  v_count integer;
begin
  select pg_get_functiondef('public.bf_roguelite_prepare_battle(uuid)'::regprocedure)
    into v_definition;
  if v_definition is null then raise exception 'The Roguelite battle preparation function was not found.'; end if;
  if strpos(v_definition,'positive_bot_relics_687')=0 then
    v_old:=$old$      -- bot_curse_scaling: only regular bots gain curses; Boss previews keep their existing relic count.
      select coalesce(jsonb_agg(jsonb_build_object(
        'id',curse.id,'name',curse.name,'description',curse.description
      ) order by curse.id),'[]'::jsonb)
      into cursed_relics
      from (
        select id,name,description
        from public.bf_complex_roguelite_relics
        where cursed
        order by gen_random_uuid()
        limit greatest(0,least(50,floor(r.level/50.0)::integer))
      ) curse;$old$;
    v_new:=$new$      -- positive_bot_relics_687: regular bots receive combat relics, never curses or economy bonuses.
      cursed_relics:='[]'::jsonb;
      select coalesce(jsonb_agg(jsonb_build_object(
        'id',relic.id,'name',relic.name,'description',relic.description
      ) order by relic.id),'[]'::jsonb)
      into bot_relics
      from (
        select id,name,description
        from public.bf_complex_roguelite_relics
        where not cursed and id=any(array[
          'tidal_crown','skyfeather','earthen_core','elemental_fusion','raincaller',
          'storm_conductor','stoneheart','elemental_balance','overcurrent','prismatic_shard',
          'last_word','lane_specialist','strategic_retreat','quick_deployment',
          'formation_tactics','reserve_forces','lane_breaker','second_placement',
          'ability_amplifier','echo_chamber','wild_instinct','predators_trophy',
          'toxic_catalyst','guardians_oath','evolutionary_memory','ability_collector',
          'unstable_mutation','chain_reaction','desperate_measures','second_chance',
          'unyielding_formation','resilience_charm','final_stand','emergency_evolution',
          'sacrificial_pact','iron_resolve','steamcore_heart'
        ])
        order by gen_random_uuid()
        limit greatest(0,least(50,floor(r.level/50.0)::integer))
      ) relic;$new$;
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then raise exception 'Could not safely replace regular-bot curses with battle relics.'; end if;
    v_definition:=replace(v_definition,v_old,v_new);
    v_old:=$old$  cursed_relics jsonb; is_boss boolean;$old$;
    v_new:=$new$  cursed_relics jsonb; bot_relics jsonb:='[]'::jsonb; is_boss boolean;$new$;
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then raise exception 'Could not add the regular-bot relic result variable.'; end if;
    v_definition:=replace(v_definition,v_old,v_new);
    v_old:=$old$      'cursed_relics',coalesce(cursed_relics,'[]'::jsonb));$old$;
    v_new:=$new$      'cursed_relics',coalesce(cursed_relics,'[]'::jsonb),
      'bot_relics',coalesce(bot_relics,'[]'::jsonb));$new$;
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then raise exception 'Could not add regular-bot relics to the prepared battle.'; end if;
    execute replace(v_definition,v_old,v_new);
  end if;
end
$positive_bot_relics_687$;

do $bot_relics_setup_687$
declare
  v_definition text;
  v_old text:=$old$    'cursed_relics',coalesce(b.opponent_deck->'cursed_relics','[]'::jsonb),
    'relics',r.relics,$old$;
  v_new text:=$new$    'cursed_relics',coalesce(b.opponent_deck->'cursed_relics','[]'::jsonb),
    'bot_relics',coalesce(b.opponent_deck->'bot_relics','[]'::jsonb),
    'relics',r.relics,$new$;
  v_count integer;
begin
  select pg_get_functiondef('public.bf_roguelite_battle_setup(uuid,uuid)'::regprocedure)
    into v_definition;
  if v_definition is null then raise exception 'The Roguelite battle setup function was not found.'; end if;
  if strpos(v_definition,'''bot_relics'',coalesce(b.opponent_deck->''bot_relics''')=0 then
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then raise exception 'Could not safely expose non-Boss battle relics to the match.'; end if;
    execute replace(v_definition,v_old,v_new);
  end if;
end
$bot_relics_setup_687$;

do $perfect_timing_687$
declare
  v_definition text;
  v_old text:=$old$  amount:=p_played_cards+p_lane_wins;
  if p_destroyed_cards>0 and exists($old$;
  v_new text:=$new$  amount:=p_played_cards+p_lane_wins;
  if p_lane_wins>0
    and m.state->>'phase'='complete'
    and coalesce((m.state->>'turn')::integer,0)=coalesce((m.state->>'turnLimit')::integer,-1)
    and exists(select 1 from jsonb_array_elements(r.relics) relic
      where m.state#>>'{roguelite,blockedPlayerRelic,id}' is distinct from 'perfect_timing'
        and relic->>'id'='perfect_timing')
    then amount:=amount+3;
  end if;
  if p_destroyed_cards>0 and exists($new$;
  v_count integer;
begin
  select pg_get_functiondef('public.bf_roguelite_record_turn(uuid,integer,integer,integer,integer)'::regprocedure)
    into v_definition;
  if v_definition is null then raise exception 'The Roguelite turn reward function was not found.'; end if;
  if strpos(v_definition,'perfect_timing')=0 then
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then raise exception 'Could not safely add Perfect Timing to final-turn lane rewards.'; end if;
    execute replace(v_definition,v_old,v_new);
  end if;
end
$perfect_timing_687$;

do $pack_relic_effects_687$
declare
  v_definition text;
  v_old text;
  v_new text;
  v_count integer;
begin
  select pg_get_functiondef('public.bf_roguelite_action(uuid,text,jsonb)'::regprocedure)
    into v_definition;
  if v_definition is null then raise exception 'The Roguelite action function was not found.'; end if;
  if strpos(v_definition,'pack_relic_effects_687')=0 then
    v_old:=$old$  current_rarity text; current_ability text; element_name text; ability_name text; catalog_id uuid; granted_id uuid;$old$;
    v_new:=$new$  current_rarity text; current_ability text; element_name text; ability_name text; catalog_id uuid; granted_id uuid; extra_card_id uuid;$new$;
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then raise exception 'Could not add the pack-reward relic variable.'; end if;
    v_definition:=replace(v_definition,v_old,v_new);

    v_old:=$old$          set obtained_card_ids=array_append(obtained_card_ids,granted_id)
          where id=r.id;
        else$old$;
    v_new:=$new$          set obtained_card_ids=array_append(obtained_card_ids,granted_id)
          where id=r.id;
          if exists(select 1 from jsonb_array_elements(r.relics) relic where relic->>'id'='fusion_fortune') then
            perform public.bf_roguelite_award_points(r.id,5,'fusion-fortune:'||p_request::text||':'||counter::text);
          end if;
        else$new$;
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then raise exception 'Could not add Fusion Fortune pack rewards.'; end if;
    v_definition:=replace(v_definition,v_old,v_new);

    v_old:=$old$          set obtained_card_ids=array_append(obtained_card_ids,granted_id)
          where id=r.id;
        end if;
        catalog_id:=null;$old$;
    v_new:=$new$          set obtained_card_ids=array_append(obtained_card_ids,granted_id)
          where id=r.id;
        end if;
        if exists(select 1 from jsonb_array_elements(r.relics) relic where relic->>'id'='collectors_compass')
          and random()<0.1 then
          select a.id into catalog_id
          from public.bf_active_animal_catalog a
          join public.bf_animal_catalog catalog on catalog.id=a.id
          join public.bf_shared_defaults sd on sd.identity='animal:'||a.id::text
          where catalog.complex_ability_id is not null
            and not coalesce(sd.exclusive,false)
            and public.bf_roguelite_card_has_art(a.id)
          order by gen_random_uuid()
          limit 1;
          if catalog_id is not null then
            extra_card_id:=public.bf_roguelite_grant_card(uid,catalog_id);
            update public.bf_complex_roguelite_runs
            set obtained_card_ids=array_append(obtained_card_ids,extra_card_id)
            where id=r.id;
          end if;
        end if;
        catalog_id:=null;$new$;
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then raise exception 'Could not add Collector''s Compass pack rewards.'; end if;
    v_definition:=replace(v_definition,v_old,v_new);

    v_old:=$old$        catalog_id:=null;
        granted_id:=null;
      end loop;$old$;
    v_new:=$new$        catalog_id:=null;
        granted_id:=null;
        extra_card_id:=null;
      end loop;$new$;
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then raise exception 'Could not safely reset pack reward variables.'; end if;
    execute replace(v_definition,v_old,v_new);
  end if;
end
$pack_relic_effects_687$;

do $settlement_relic_effects_687$
declare
  v_definition text;
  v_old text;
  v_new text;
  v_count integer;
begin
  select pg_get_functiondef('public.bf_roguelite_settle_match(uuid)'::regprocedure)
    into v_definition;
  if v_definition is null then raise exception 'The Roguelite settlement function was not found.'; end if;
  if strpos(v_definition,'settlement_relic_effects_687')=0 then
    v_old:=$old$   v_win_card_roll integer; v_win_card_catalog_id uuid; v_win_card_id uuid; v_win_card_row public.cards; v_win_card_reward jsonb;$old$;
    v_new:=$new$   v_win_card_roll integer; v_win_card_catalog_id uuid; v_win_card_id uuid; v_win_card_row public.cards; v_win_card_reward jsonb;
  v_veteran_card_catalog_id uuid; v_veteran_card_id uuid; v_veteran_card_row public.cards;
  v_veteran_card_reward jsonb; v_relic_reward jsonb;$new$;
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then raise exception 'Could not add settlement reward variables.'; end if;
    v_definition:=replace(v_definition,v_old,v_new);

    v_old:=$old$    bonus_rp:=0;$old$;
    v_new:=$new$    -- settlement_relic_effects_687
    if r.streak+1>0 and mod(r.streak+1,10)=0
      and exists(select 1 from jsonb_array_elements(r.relics) relic
        where blocked_relic_id is distinct from 'veterans_experience'
          and relic->>'id'='veterans_experience') then
      select a.id into v_veteran_card_catalog_id
      from public.bf_active_animal_catalog a
      join public.bf_animal_catalog catalog on catalog.id=a.id
      join public.bf_shared_defaults sd on sd.identity='animal:'||a.id::text
      where catalog.complex_ability_id is not null
        and not coalesce(sd.exclusive,false)
        and public.bf_roguelite_card_has_art(a.id)
      order by gen_random_uuid()
      limit 1;
      if v_veteran_card_catalog_id is null then
        raise exception 'No eligible non-exclusive cards are available for Veteran''s Experience.';
      end if;
      v_veteran_card_id:=public.bf_roguelite_grant_card(r.user_id,v_veteran_card_catalog_id);
      update public.bf_complex_roguelite_runs
      set obtained_card_ids=array_append(obtained_card_ids,v_veteran_card_id),updated_at=clock_timestamp()
      where id=r.id;
      select c.* into v_veteran_card_row from public.cards c where c.id=v_veteran_card_id;
      select to_jsonb(v_veteran_card_row)||jsonb_build_object(
        'name',a.name,'element',a.element,'power',a.power,'rarity',a.rarity,'species',a.species,
        'art_seed',a.art_seed,'category','Animal','complex_ability_id',catalog.complex_ability_id,
        'shared_image_path',sd.image_path,'image_path',
        case
          when v_veteran_card_row.image_path is null or v_veteran_card_row.image_path=sd.image_path
            then 'shared:'||sd.image_path
          else v_veteran_card_row.image_path
        end
      ) into v_veteran_card_reward
      from public.bf_active_animal_catalog a
      join public.bf_animal_catalog catalog on catalog.id=a.id
      join public.bf_shared_defaults sd on sd.identity='animal:'||a.id::text
      where a.id=v_veteran_card_catalog_id;
    end if;
    bonus_rp:=0;
    if exists(select 1 from jsonb_array_elements(r.relics) relic
      where blocked_relic_id is distinct from 'rogues_fortune'
        and relic->>'id'='rogues_fortune')
      and coalesce((m.state#>>'{roguelite,unusedPlayActionsByPlayer,'||r.user_id::text||'}')::integer,0)>0 then
      bonus_rp:=bonus_rp+3;
    end if;$new$;
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then raise exception 'Could not add Veteran''s Experience and Rogue''s Fortune settlement rewards.'; end if;
    v_definition:=replace(v_definition,v_old,v_new);

    v_old:=$old$    coin_reward:=case when b.boss then 1300 else 200 end;$old$;
    v_new:=$new$    coin_reward:=case when b.boss then 1300 else 200 end;
    if not b.boss and exists(select 1 from jsonb_array_elements(r.relics) relic
      where blocked_relic_id is distinct from 'royal_treasury' and relic->>'id'='royal_treasury') then
      coin_reward:=coin_reward+100;
    end if;
    if b.boss and exists(select 1 from jsonb_array_elements(r.relics) relic
      where blocked_relic_id is distinct from 'boss_slayer_medal' and relic->>'id'='boss_slayer_medal') then
      coin_reward:=coin_reward+250;
    end if;$new$;
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then raise exception 'Could not safely add Roguelite bonus coin relics.'; end if;
    v_definition:=replace(v_definition,v_old,v_new);

    v_old:=$old$    summary:='Victory · +'||coin_reward::text||' coins.';$old$;
    v_new:=$new$    if mod(r.battles_won+1,10)=0
      and exists(select 1 from jsonb_array_elements(r.relics) relic
        where blocked_relic_id is distinct from 'relic_hunter' and relic->>'id'='relic_hunter') then
      select jsonb_build_object('id',catalog.id,'name',catalog.name,'description',catalog.description,
        'cursed',false,'locked',false)
      into v_relic_reward
      from public.bf_complex_roguelite_relics catalog
      where not catalog.cursed
        and not exists(select 1 from jsonb_array_elements(r.relics) owned where owned->>'id'=catalog.id)
      order by gen_random_uuid()
      limit 1;
      if v_relic_reward is null then
        select jsonb_build_object('id',catalog.id,'name',catalog.name,'description',catalog.description,
          'cursed',false,'locked',false)
        into v_relic_reward
        from public.bf_complex_roguelite_relics catalog
        where not catalog.cursed
        order by gen_random_uuid()
        limit 1;
      end if;
      if v_relic_reward is not null then
        update public.bf_complex_roguelite_runs
        set relics=coalesce(relics,'[]'::jsonb)||jsonb_build_array(v_relic_reward)
        where id=r.id;
      end if;
    end if;
    summary:='Victory · +'||coin_reward::text||' coins.';
    if v_relic_reward is not null then summary:=summary||' Relic Hunter found '||(v_relic_reward->>'name')||'.'; end if;
    if v_veteran_card_reward is not null then summary:=summary||' Veteran''s Experience added a card.'; end if;$new$;
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then raise exception 'Could not add guaranteed milestone rewards to Roguelite wins.'; end if;
    v_definition:=replace(v_definition,v_old,v_new);

    v_old:=$old$  update public.bf_complex_roguelite_runs set last_result=jsonb_build_object(
    'outcome',case when won then 'win' else 'loss' end,'points_earned',points_earned,
    'streak',case when won then r.streak+1 else 0 end,'summary',summary,'auto_retry',auto_retry
  ),updated_at=clock_timestamp() where id=r.id;$old$;
    v_new:=$new$  update public.bf_complex_roguelite_runs set last_result=jsonb_build_object(
    'outcome',case when won then 'win' else 'loss' end,'points_earned',points_earned,
    'streak',case when won then r.streak+1 else 0 end,'summary',summary,'auto_retry',auto_retry,
    'relic_reward',v_relic_reward,
    'card_rewards',(case when v_win_card_reward is null then '[]'::jsonb else jsonb_build_array(v_win_card_reward) end)
      ||(case when v_veteran_card_reward is null then '[]'::jsonb else jsonb_build_array(v_veteran_card_reward) end)
  ),updated_at=clock_timestamp() where id=r.id;$new$;
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then raise exception 'Could not expose milestone relic and card rewards in the run summary.'; end if;
    execute replace(v_definition,v_old,v_new);
  end if;
end
$settlement_relic_effects_687$;

commit;
