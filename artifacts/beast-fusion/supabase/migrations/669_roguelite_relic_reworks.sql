begin;
set local lock_timeout='5s';
set local statement_timeout='60s';

alter table public.bf_complex_roguelite_turn_rewards
  add column if not exists cards_destroyed integer not null default 0;

create or replace function public.bf_roguelite_record_turn(
  p_match uuid,
  p_turn integer,
  p_played_cards integer,
  p_lane_wins integer,
  p_destroyed_cards integer
)
returns integer
language plpgsql
security definer
set search_path to 'public','pg_temp'
as $function$
declare
  m public.bf_complex_matches;
  b public.bf_complex_roguelite_battles;
  r public.bf_complex_roguelite_runs;
  amount integer;
  inserted integer;
begin
  select * into m from public.bf_complex_matches where id=p_match;
  if not found or m.roguelite_run_id is null or m.roguelite_battle_id is null then
    raise exception 'This is not a Roguelite match.';
  end if;
  if p_turn<1 or p_played_cards<0 or p_played_cards>16
    or p_lane_wins<0 or p_lane_wins>3
    or p_destroyed_cards<0 or p_destroyed_cards>100 then
    raise exception 'Roguelite turn rewards are invalid.';
  end if;
  select * into b from public.bf_complex_roguelite_battles
    where id=m.roguelite_battle_id and run_id=m.roguelite_run_id for update;
  if not found or b.status not in ('playing','complete','lost') then
    raise exception 'Roguelite battle reward is unavailable.';
  end if;
  select * into r from public.bf_complex_roguelite_runs where id=m.roguelite_run_id;
  insert into public.bf_complex_roguelite_turn_rewards(
    match_id,run_id,turn,cards_played,lanes_won,cards_destroyed
  ) values(p_match,m.roguelite_run_id,p_turn,p_played_cards,p_lane_wins,p_destroyed_cards)
  on conflict(match_id,turn) do nothing;
  get diagnostics inserted=row_count;
  if inserted=0 then return 0; end if;

  amount:=p_played_cards+p_lane_wins;
  if p_destroyed_cards>0 and exists(
    select 1 from jsonb_array_elements(coalesce(r.relics,'[]'::jsonb)) relic
    where relic->>'id'='scavengers_coin'
  ) then
    amount:=amount+p_destroyed_cards;
  end if;
  if p_lane_wins>0 and exists(
    select 1 from jsonb_array_elements(coalesce(r.relics,'[]'::jsonb)) relic
    where relic->>'id'='lane_investor'
  ) then
    amount:=amount+1;
  end if;
  if amount>0 then
    perform public.bf_roguelite_award_points(
      m.roguelite_run_id,amount,'turn:'||p_match::text||':'||p_turn::text
    );
  end if;
  update public.bf_complex_roguelite_runs
    set cards_played=cards_played+p_played_cards,
        lanes_won=lanes_won+p_lane_wins,
        updated_at=clock_timestamp()
    where id=m.roguelite_run_id;
  return amount;
end
$function$;

create or replace function public.bf_roguelite_record_turn(
  p_match uuid,p_turn integer,p_played_cards integer,p_lane_wins integer
)
returns integer
language sql
security definer
set search_path to 'public','pg_temp'
as $function$
  select public.bf_roguelite_record_turn(p_match,p_turn,p_played_cards,p_lane_wins,0);
$function$;

revoke all on function public.bf_roguelite_record_turn(uuid,integer,integer,integer,integer) from public,anon,authenticated;
grant execute on function public.bf_roguelite_record_turn(uuid,integer,integer,integer,integer) to service_role;

create or replace function public.bf_roguelite_refresh_shop(p_run uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'public','pg_temp'
as $function$
declare
  r public.bf_complex_roguelite_runs;
  relic_items jsonb;
  pack_items jsonb;
  result jsonb;
  bargain_discount integer:=0;
  mythic_discount integer:=0;
  ticket_discount integer:=0;
begin
  select * into r from public.bf_complex_roguelite_runs where id=p_run for update;

  if exists(select 1 from jsonb_array_elements(coalesce(r.relics,'[]'::jsonb)) item
    where item->>'id'='bargain_hunter') then bargain_discount:=5; end if;
  if exists(select 1 from jsonb_array_elements(coalesce(r.relics,'[]'::jsonb)) item
    where item->>'id'='mythic_collector') then mythic_discount:=10; end if;
  if exists(select 1 from jsonb_array_elements(coalesce(r.relics,'[]'::jsonb)) item
    where item->>'id'='golden_ticket') then ticket_discount:=5; end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id',picked.id,'name',picked.name,'description',picked.description,
    'cost',case picked.id
      when 'lucky_purse' then 90 when 'protective_shell' then 90
      when 'last_resort' then 60 when 'phoenix_feather' then 70
      when 'lane_guardian' then 60 when 'earthshaker' then 90
      when 'territorial_totem' then 90 when 'elemental_bond' then 100
      when 'evolution_stone' then 75 when 'elemental_heart' then 80
      when 'interest' then 90 when 'scavengers_coin' then 60
      when 'bargain_hunter' then 60 when 'lane_investor' then 60
      when 'second_wind' then 90 when 'sturdy_bones' then 90
      when 'cleansing_stone' then 100 when 'unbreakable_will' then 90
      when 'prepared_mind' then 100 when 'extra_pocket' then 100
      when 'ability_crystal' then 100 when 'trophy_hunter' then 100
      else 30 end,
    'kind','relic','purchased',false,'saved',picked.pinned
  ) order by picked.pinned desc,picked.id),'[]'::jsonb)
  into relic_items
  from (
    select c.id,c.name,c.description,(c.id=any(r.saved_relic_ids)) pinned
    from public.bf_complex_roguelite_relics c
    where not c.cursed
      and not exists(
        select 1 from jsonb_array_elements(coalesce(r.relics,'[]'::jsonb)) owned
        where owned->>'id'=c.id
      )
    order by (c.id=any(r.saved_relic_ids)) desc,gen_random_uuid()
    limit 3
  ) picked;

  select coalesce(jsonb_agg(selected.pack_offer order by gen_random_uuid()),'[]'::jsonb)
  into pack_items
  from (
    select offers.pack_offer
    from jsonb_array_elements(jsonb_build_array(
      jsonb_build_object('id','air_pack','name','Air Pack','description','3 random Air cards · 5% Mythic, 10% Legendary chance each','cost',20-bargain_discount-ticket_discount,'base_cost',20-bargain_discount,'ticket_discount',ticket_discount>0,'kind','pack','purchased',false),
      jsonb_build_object('id','earth_pack','name','Earth Pack','description','3 random Earth cards · 5% Mythic, 10% Legendary chance each','cost',20-bargain_discount-ticket_discount,'base_cost',20-bargain_discount,'ticket_discount',ticket_discount>0,'kind','pack','purchased',false),
      jsonb_build_object('id','water_pack','name','Water Pack','description','3 random Water cards · 5% Mythic, 10% Legendary chance each','cost',20-bargain_discount-ticket_discount,'base_cost',20-bargain_discount,'ticket_discount',ticket_discount>0,'kind','pack','purchased',false),
      jsonb_build_object('id','wild_pack','name','Wild Pack','description','3 random cards · 5% Mythic, 10% Legendary chance each','cost',20-bargain_discount-ticket_discount,'base_cost',20-bargain_discount,'ticket_discount',ticket_discount>0,'kind','pack','purchased',false),
      jsonb_build_object('id','mythic_pack','name','Mythic Pack','description','3 cards, including at least 1 guaranteed Mythic','cost',80-bargain_discount-mythic_discount-ticket_discount,'base_cost',80-bargain_discount-mythic_discount,'ticket_discount',ticket_discount>0,'kind','pack','purchased',false),
      jsonb_build_object('id','fusion_pack','name','Fusion Pack','description','3 random shared Fusion cards · 5% Mythic, 10% Legendary chance each','cost',125-bargain_discount-ticket_discount,'base_cost',125-bargain_discount,'ticket_discount',ticket_discount>0,'kind','pack','purchased',false)
    )) as offers(pack_offer)
    order by gen_random_uuid()
    limit 3
  ) selected;

  result:=pack_items||jsonb_build_array(
    jsonb_build_object('id','draft_pack_16','name','16-card Draft Pack','description','One purchase per floor · price rises by 1,000 coins each floor.','cost',r.level*1000,'currency','coins','kind','draft_pack','purchased',false),
    jsonb_build_object('id','bonus_life','name','Bonus Life','description','Keep one more retry available · maximum 3','cost',100,'kind','upgrade','purchased',false),
    jsonb_build_object('id','turn1_draw','name','Extra Turn 1 Draw','description','Draw one additional card on Turn 1 of every battle','cost',40,'kind','upgrade','purchased',coalesce((r.upgrades->>'turn1_draw')::boolean,false)),
    jsonb_build_object('id','turn2_draw','name','Extra Turn 2 Draw','description','Draw one additional card on Turn 2 of every battle','cost',50,'kind','upgrade','purchased',coalesce((r.upgrades->>'turn2_draw')::boolean,false))
  )||relic_items;

  return result;
end
$function$;

do $battle_setup_patch$
declare
  v_definition text;
  v_old text:=$old$'relics',r.relics,$old$;
  v_new text:=$new$'relics',r.relics,
    'ability_pool',(select coalesce(jsonb_agg(id order by id),'[]'::jsonb)
      from public.bf_complex_ability_catalog where id<>'freeze'),$new$;
  v_count integer;
begin
  select pg_get_functiondef('public.bf_roguelite_battle_setup(uuid,uuid)'::regprocedure) into v_definition;
  if v_definition is null then raise exception 'Roguelite battle setup was not found.'; end if;
  if strpos(v_definition,'''ability_pool''')=0 then
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then raise exception 'Expected one relic payload field in Roguelite battle setup.'; end if;
    execute replace(v_definition,v_old,v_new);
  end if;
end
$battle_setup_patch$;

do $action_patch$
declare
  v_definition text;
  v_patched text;
  v_start integer;
  v_marker integer;
begin
  select pg_get_functiondef('public.bf_roguelite_action(uuid,text,jsonb)'::regprocedure) into v_definition;
  if v_definition is null then raise exception 'Roguelite action function was not found.'; end if;
  if strpos(v_definition,'item_id=''ability_crystal''')>0 then
    v_start:=strpos(v_definition,$marker$      if item_id='ability_crystal' then$marker$);
    v_marker:=strpos(substring(v_definition from v_start),
      $marker$    elsif item->>'kind'='pack' then$marker$);
    if v_start=0 or v_marker=0 then raise exception 'Ability Crystal purchase branch could not be located.'; end if;
    v_marker:=v_start+v_marker-1;
    v_patched:=substring(v_definition from 1 for v_start-1)
      ||E'      -- Ability Crystal now randomizes the battle deck at battle start.\n'
      ||substring(v_definition from v_marker);
    if strpos(v_patched,'item_id=''ability_crystal''')>0 then
      raise exception 'Ability Crystal purchase-time modifier could not be removed.';
    end if;
    execute v_patched;
  end if;
end
$action_patch$;

do $reroll_patch$
declare
  v_definition text;
  v_old text:=$old$v_used integer;$old$;
  v_new text:=$new$v_used integer;
  v_reroll_limit integer:=7;$new$;
  v_count integer;
begin
  select pg_get_functiondef('public.bf_complex_match_reroll_power(uuid,uuid,text)'::regprocedure) into v_definition;
  if v_definition is null then raise exception 'Power reroll function was not found.'; end if;
  if strpos(v_definition,'v_reroll_limit')=0 then
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then raise exception 'Expected one Power reroll counter declaration.'; end if;
    v_definition:=replace(v_definition,v_old,v_new);
    v_old:=$old$  if v_used >= 7 then raise exception 'You have used all 7 Power rerolls for this match.'; end if;$old$;
    v_new:=$new$  if exists(
    select 1 from jsonb_array_elements(coalesce(v_state#>'{roguelite,playerRelics}','[]'::jsonb)) relic
    where relic->>'id'='fortune_teller'
  ) then v_reroll_limit:=8; end if;
  if v_used >= v_reroll_limit then
    raise exception 'You have used all % Power rerolls for this match.',v_reroll_limit;
  end if;$new$;
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then raise exception 'Expected one seven-reroll guard.'; end if;
    v_definition:=replace(v_definition,v_old,v_new);
    v_old:=$old$return jsonb_build_object('used', v_used, 'remaining', 7 - v_used);$old$;
    v_new:=$new$return jsonb_build_object('used', v_used, 'remaining', v_reroll_limit - v_used);$new$;
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then raise exception 'Expected one seven-reroll response.'; end if;
    execute replace(v_definition,v_old,v_new);
  end if;
end
$reroll_patch$;

do $event_patch$
declare
  v_definition text;
  v_old text;
  v_new text;
  v_count integer;
begin
  select pg_get_functiondef('public.bf_roguelite_roll_event(uuid,uuid)'::regprocedure) into v_definition;
  if v_definition is null then raise exception 'Roguelite event function was not found.'; end if;
  if strpos(v_definition,'treasure_map')>0 then
    v_old:=$old$5+case when exists(select 1 from jsonb_array_elements(r.relics) relic
          where relic->>'id'='treasure_map') then 10 else 0 end$old$;
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>4 then raise exception 'Expected four Treasure Map RP fallback bonuses, found %.',v_count; end if;
    v_definition:=replace(v_definition,v_old,'5');
    v_old:=$old$award:=(1+floor(random()*20)::integer)*5+
        case when exists(select 1 from jsonb_array_elements(r.relics) relic where relic->>'id'='treasure_map') then 10 else 0 end;$old$;
    v_new:=$new$award:=(1+floor(random()*20)::integer)*5;$new$;
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then raise exception 'Expected one Treasure Map Rogue Point bonus.'; end if;
    execute replace(v_definition,v_old,v_new);
  end if;
end
$event_patch$;

do $settlement_patch$
declare
  v_definition text;
  v_old text;
  v_new text;
  v_count integer;
begin
  select pg_get_functiondef('public.bf_roguelite_settle_match(uuid)'::regprocedure) into v_definition;
  if v_definition is null then raise exception 'Roguelite settlement function was not found.'; end if;

  v_old:=$old$auto_retry:=r.bonus_lives>0 and exists(select 1 from jsonb_array_elements(r.relics) relic
      where relic->>'id'='phoenix_feather' and not coalesce((relic->>'used')::boolean,false));$old$;
  v_new:=$new$auto_retry:=false;$new$;
  if strpos(v_definition,'auto_retry:=r.bonus_lives>0 and exists')>0 then
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then raise exception 'Expected one Phoenix Feather auto-retry effect.'; end if;
    v_definition:=replace(v_definition,v_old,v_new);
  end if;

  v_old:=$old$  if (won and not b.optional_boss) or (not won and next_status='complete' and not b.optional_boss) then
    event_result:=public.bf_roguelite_roll_event(r.id,b.id);
  elsif next_status in ('active','awaiting_life') then
    event_result:=public.bf_roguelite_roll_quiet_return(r.id,b.id);
  end if;$old$;
  v_new:=$new$  if not b.optional_boss then
    if exists(select 1 from jsonb_array_elements(coalesce(r.relics,'[]'::jsonb)) relic
      where relic->>'id'='treasure_map') or random()<0.5 then
      event_result:=public.bf_roguelite_roll_event(r.id,b.id);
    elsif next_status in ('active','awaiting_life') then
      event_result:=public.bf_roguelite_roll_quiet_return(r.id,b.id);
    else
      event_result:=jsonb_build_object(
        'id','quiet_return_none','type','quiet_return','title','A Quiet Return',
        'description','Nothing eventful occurred.','choices','[]'::jsonb,'battle_id',b.id
      );
      update public.bf_complex_roguelite_battles set event_id=null,event_payload=event_result,
        event_rolled_at=clock_timestamp() where id=b.id;
      update public.bf_complex_roguelite_runs set event=event_result,updated_at=clock_timestamp()
        where id=r.id;
    end if;
  elsif next_status in ('active','awaiting_life') then
    event_result:=public.bf_roguelite_roll_quiet_return(r.id,b.id);
  end if;$new$;
  v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
  if v_count<>1 then raise exception 'Expected one Roguelite post-battle event branch.'; end if;
  v_definition:=replace(v_definition,v_old,v_new);

  v_old:=$old$  if exists(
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
         'lucky-clover:'||b.id::text,
         'lucky-purse:'||p_match::text
       )
     );
     if battle_rp_before_scavengers<=15 then
       perform public.bf_roguelite_award_points(r.id,5,'scavengers-coin:'||p_match::text);
     end if;
   end if;

$old$;
  v_new:=$new$  -- Scavenger's Coin now awards RP alongside each recorded destruction turn.
$new$;
  if strpos(v_definition,'battle_rp_before_scavengers<=15')>0 then
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then raise exception 'Expected one Scavenger''s Coin threshold award block.'; end if;
    v_definition:=replace(v_definition,v_old,v_new);
  end if;
  execute v_definition;
end
$settlement_patch$;

do $summary_patch$
declare
  v_definition text;
  v_old text;
  v_new text;
  v_count integer;
begin
  select pg_get_functiondef('public.bf_roguelite_battle_rp_summary(uuid,uuid)'::regprocedure) into v_definition;
  if v_definition is null then raise exception 'Roguelite battle summary function was not found.'; end if;
  if strpos(v_definition,'cards_destroyed')=0 then
    v_old:=$old$  cards_played integer:=0;$old$;
    v_new:=$new$  cards_played integer:=0;
  cards_destroyed integer:=0;$new$;
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then raise exception 'Expected one battle-summary card count declaration.'; end if;
    v_definition:=replace(v_definition,v_old,v_new);
    v_old:=$old$select tr.turn,tr.cards_played,tr.lanes_won,$old$;
    v_new:=$new$select tr.turn,tr.cards_played,tr.lanes_won,tr.cards_destroyed,$new$;
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then raise exception 'Expected one battle-summary turn source.'; end if;
    v_definition:=replace(v_definition,v_old,v_new);
    v_old:=$old$      'cards_played',t.cards_played,
      'lanes_won',t.lanes_won,$old$;
    v_new:=$new$      'cards_played',t.cards_played,
      'cards_destroyed',t.cards_destroyed,
      'lanes_won',t.lanes_won,$new$;
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then raise exception 'Expected one battle-summary per-turn projection.'; end if;
    v_definition:=replace(v_definition,v_old,v_new);
    v_old:=$old$    coalesce(sum(t.cards_played),0)::integer,
    coalesce(sum(t.lanes_won),0)::integer,$old$;
    v_new:=$new$    coalesce(sum(t.cards_played),0)::integer,
    coalesce(sum(t.cards_destroyed),0)::integer,
    coalesce(sum(t.lanes_won),0)::integer,$new$;
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then raise exception 'Expected one battle-summary card aggregation.'; end if;
    v_definition:=replace(v_definition,v_old,v_new);
    v_old:=$old$into turn_rows,cards_played,lanes_won,turn_rp$old$;
    v_new:=$new$into turn_rows,cards_played,cards_destroyed,lanes_won,turn_rp$new$;
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then raise exception 'Expected one battle-summary aggregate target.'; end if;
    v_definition:=replace(v_definition,v_old,v_new);
    v_old:=$old$    'cards_played',cards_played,
    'lanes_won',lanes_won,$old$;
    v_new:=$new$    'cards_played',cards_played,
    'cards_destroyed',cards_destroyed,
    'lanes_won',lanes_won,$new$;
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then raise exception 'Expected one battle-summary top-level projection.'; end if;
    execute replace(v_definition,v_old,v_new);
  end if;
end
$summary_patch$;

update public.bf_complex_roguelite_relics
set name=case id when 'battlefield_compass' then 'Spyglass'
  when 'migration_charm' then 'Migratory Charm' else name end,
  description=case id
    when 'last_resort' then 'When you are losing all three lanes at the end of a turn, your lowest-Power allied card gains +3 Power. Once per turn.'
    when 'phoenix_feather' then '70% chance to revive your cards when they are destroyed.'
    when 'guardian_angel' then 'The first time an allied card would be destroyed each battle, prevent its destruction.'
    when 'battlefield_compass' then 'You can see exactly where the enemy will play their cards at on the final turn. They remain hidden though.'
    when 'migration_charm' then 'Allows you to move one card to another lane, any turn after being placed. Once per battle.'
    when 'evolution_stone' then 'At the beginning of each battle, a random allied card gains +5 Power until the battle ends.'
    when 'treasure_map' then 'Double the chance of a post-battle event occurring.'
    when 'scavengers_coin' then 'Gain 1 RP every time a card is destroyed in a battle.'
    when 'bargain_hunter' then 'All packs cost 5 less RP.'
    when 'extra_pocket' then 'Play an additional card on Turn 1.'
    when 'prepared_mind' then 'Play an additional card on Turn 2.'
    when 'ability_crystal' then 'Once per battle, randomize all abilities in your deck.'
    when 'fortune_teller' then 'Adds an eighth Power reroll before battle.'
    else description end
where id in (
  'last_resort','phoenix_feather','guardian_angel','battlefield_compass','migration_charm',
  'evolution_stone','treasure_map','scavengers_coin','bargain_hunter','extra_pocket',
  'prepared_mind','ability_crystal','fortune_teller'
);

update public.bf_complex_roguelite_runs r
set relics=(
    select coalesce(jsonb_agg(
      case when catalog.id is null then owned.relic else
        jsonb_set(
          jsonb_set(owned.relic,'{name}',to_jsonb(catalog.name),true),
          '{description}',to_jsonb(catalog.description),true
        )
      end order by owned.ordinal
    ),'[]'::jsonb)
    from jsonb_array_elements(coalesce(r.relics,'[]'::jsonb)) with ordinality owned(relic,ordinal)
    left join public.bf_complex_roguelite_relics catalog on catalog.id=owned.relic->>'id'
    where owned.relic->>'id'<>'boss_hunter'
  ),
  shop=(
    select coalesce(jsonb_agg(
      case
        when offer->>'kind'='relic' then
          jsonb_set(
            jsonb_set(
              jsonb_set(offer,'{name}',to_jsonb(catalog.name),true),
              '{description}',to_jsonb(catalog.description),true
            ),
            '{cost}',to_jsonb(case offer->>'id'
              when 'lucky_purse' then 90 when 'protective_shell' then 90
              when 'last_resort' then 60 when 'phoenix_feather' then 70
              when 'lane_guardian' then 60 when 'earthshaker' then 90
              when 'territorial_totem' then 90 when 'elemental_bond' then 100
              when 'evolution_stone' then 75 when 'elemental_heart' then 80
              when 'interest' then 90 when 'scavengers_coin' then 60
              when 'bargain_hunter' then 60 when 'lane_investor' then 60
              when 'second_wind' then 90 when 'sturdy_bones' then 90
              when 'cleansing_stone' then 100 when 'unbreakable_will' then 90
              when 'prepared_mind' then 100 when 'extra_pocket' then 100
              when 'ability_crystal' then 100 when 'trophy_hunter' then 100
              else 30 end),true
          )
        when offer->>'kind'='pack' and not coalesce((offer->>'purchased')::boolean,false) then
          (offer-'original_cost')||jsonb_build_object(
            'base_cost',pricing.base_cost,
            'ticket_discount',pricing.has_ticket,
            'cost',case when coalesce((offer->>'event_discount')::boolean,false)
              then floor(pricing.pre_event_cost/2.0)::integer
              else pricing.pre_event_cost end
          )||case when coalesce((offer->>'event_discount')::boolean,false)
            then jsonb_build_object('original_cost',pricing.pre_event_cost)
            else '{}'::jsonb end
        else offer
      end order by ordinal
    ),'[]'::jsonb)
    from jsonb_array_elements(coalesce(r.shop,'[]'::jsonb)) with ordinality as offers(offer,ordinal)
    left join public.bf_complex_roguelite_relics catalog on catalog.id=offer->>'id'
    cross join lateral (
      select
        case offer->>'id'
          when 'mythic_pack' then 80
            - case when exists(select 1 from jsonb_array_elements(coalesce(r.relics,'[]'::jsonb)) relic where relic->>'id'='bargain_hunter') then 5 else 0 end
            - case when exists(select 1 from jsonb_array_elements(coalesce(r.relics,'[]'::jsonb)) relic where relic->>'id'='mythic_collector') then 10 else 0 end
          when 'fusion_pack' then 125
            - case when exists(select 1 from jsonb_array_elements(coalesce(r.relics,'[]'::jsonb)) relic where relic->>'id'='bargain_hunter') then 5 else 0 end
          else 20
            - case when exists(select 1 from jsonb_array_elements(coalesce(r.relics,'[]'::jsonb)) relic where relic->>'id'='bargain_hunter') then 5 else 0 end
        end as base_cost,
        exists(select 1 from jsonb_array_elements(coalesce(r.relics,'[]'::jsonb)) relic
          where relic->>'id'='golden_ticket') as has_ticket
    ) raw_price
    cross join lateral (
      select raw_price.base_cost,
        raw_price.has_ticket,
        raw_price.base_cost-case when raw_price.has_ticket then 5 else 0 end as pre_event_cost
    ) pricing
    where offer->>'id'<>'boss_hunter'
  ),
  saved_relic_ids=array_remove(r.saved_relic_ids,'boss_hunter'),
  updated_at=clock_timestamp()
where r.status not in ('complete','forfeited')
  and (
    exists(select 1 from jsonb_array_elements(coalesce(r.relics,'[]'::jsonb)) relic where relic->>'id' in (
      'lucky_purse','protective_shell','last_resort','phoenix_feather','guardian_angel',
      'lane_guardian','earthshaker','battlefield_compass','territorial_totem','migration_charm',
      'elemental_bond','evolution_stone','elemental_heart','interest','treasure_map',
      'scavengers_coin','bargain_hunter','lane_investor','second_wind','sturdy_bones',
      'cleansing_stone','unbreakable_will','prepared_mind','extra_pocket','ability_crystal',
      'fortune_teller','trophy_hunter','boss_hunter'
    ))
    or exists(select 1 from jsonb_array_elements(coalesce(r.shop,'[]'::jsonb)) offer
      where offer->>'id' in (
        'lucky_purse','protective_shell','last_resort','phoenix_feather','lane_guardian','earthshaker',
        'territorial_totem','elemental_bond','evolution_stone','elemental_heart','interest',
        'scavengers_coin','bargain_hunter','lane_investor','second_wind','sturdy_bones',
        'cleansing_stone','unbreakable_will','prepared_mind','extra_pocket','ability_crystal',
        'trophy_hunter','battlefield_compass','migration_charm','fortune_teller','boss_hunter'
      ) or offer->>'kind'='pack')
  );

delete from public.bf_complex_roguelite_relics where id='boss_hunter';

do $verify$
declare
  v_shop text;
  v_action text;
  v_setup text;
  v_event text;
  v_settlement text;
  v_summary text;
  v_reroll text;
begin
  select pg_get_functiondef('public.bf_roguelite_refresh_shop(uuid)'::regprocedure) into v_shop;
  select pg_get_functiondef('public.bf_roguelite_action(uuid,text,jsonb)'::regprocedure) into v_action;
  select pg_get_functiondef('public.bf_roguelite_battle_setup(uuid,uuid)'::regprocedure) into v_setup;
  select pg_get_functiondef('public.bf_roguelite_roll_event(uuid,uuid)'::regprocedure) into v_event;
  select pg_get_functiondef('public.bf_roguelite_settle_match(uuid)'::regprocedure) into v_settlement;
  select pg_get_functiondef('public.bf_roguelite_battle_rp_summary(uuid,uuid)'::regprocedure) into v_summary;
  select pg_get_functiondef('public.bf_complex_match_reroll_power(uuid,uuid,text)'::regprocedure) into v_reroll;

  if not exists(select 1 from public.bf_complex_roguelite_relics where id='scavengers_coin'
      and description='Gain 1 RP every time a card is destroyed in a battle.')
    or exists(select 1 from public.bf_complex_roguelite_relics where id='boss_hunter')
    or strpos(v_shop,'80-bargain_discount-mythic_discount-ticket_discount')=0
    or strpos(v_action,'item_id=''ability_crystal''')>0
    or strpos(v_setup,'''ability_pool''')=0
    or strpos(v_event,'treasure_map')>0
    or strpos(v_settlement,'random()<0.5')=0
    or strpos(v_settlement,'auto_retry:=false')=0
    or strpos(v_settlement,'battle_rp_before_scavengers<=15')>0
    or strpos(v_summary,'cards_destroyed')=0
    or strpos(v_reroll,'v_reroll_limit:=8')=0
    or to_regclass('public.bf_complex_roguelite_turn_rewards') is null
    or not exists(select 1 from information_schema.columns
      where table_schema='public' and table_name='bf_complex_roguelite_turn_rewards'
        and column_name='cards_destroyed') then
    raise exception 'Roguelite relic rework did not install completely.';
  end if;
end
$verify$;

notify pgrst,'reload schema';
commit;
