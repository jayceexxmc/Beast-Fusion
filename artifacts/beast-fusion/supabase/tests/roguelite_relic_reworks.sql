do $test$
declare
  shop_definition text;
  action_definition text;
  setup_definition text;
  event_definition text;
  settlement_definition text;
  summary_definition text;
  reroll_definition text;
  record_definition text;
begin
  select pg_get_functiondef('public.bf_roguelite_refresh_shop(uuid)'::regprocedure) into shop_definition;
  select pg_get_functiondef('public.bf_roguelite_action(uuid,text,jsonb)'::regprocedure) into action_definition;
  select pg_get_functiondef('public.bf_roguelite_battle_setup(uuid,uuid)'::regprocedure) into setup_definition;
  select pg_get_functiondef('public.bf_roguelite_roll_event(uuid,uuid)'::regprocedure) into event_definition;
  select pg_get_functiondef('public.bf_roguelite_settle_match(uuid)'::regprocedure) into settlement_definition;
  select pg_get_functiondef('public.bf_roguelite_battle_rp_summary(uuid,uuid)'::regprocedure) into summary_definition;
  select pg_get_functiondef('public.bf_complex_match_reroll_power(uuid,uuid,text)'::regprocedure) into reroll_definition;
  select pg_get_functiondef('public.bf_roguelite_record_turn(uuid,integer,integer,integer,integer)'::regprocedure)
    into record_definition;

  if not exists(
      select 1 from public.bf_complex_roguelite_relics
      where id='phoenix_feather'
        and description='70% chance to revive your cards when they are destroyed.'
    )
    or not exists(
      select 1 from public.bf_complex_roguelite_relics
      where id='battlefield_compass' and name='Spyglass'
        and description='You can see exactly where the enemy will play their cards at on the final turn. They remain hidden though.'
    )
    or not exists(
      select 1 from public.bf_complex_roguelite_relics
      where id='migration_charm' and name='Migratory Charm'
        and description='Allows you to move one card to another lane, any turn after being placed. Once per battle.'
    )
    or not exists(
      select 1 from public.bf_complex_roguelite_relics
      where id='treasure_map' and description='Double the chance of a post-battle event occurring.'
    )
    or not exists(
      select 1 from public.bf_complex_roguelite_relics
      where id='scavengers_coin' and description='Gain 1 RP every time a card is destroyed in a battle.'
    )
    or exists(select 1 from public.bf_complex_roguelite_relics where id='boss_hunter') then
    raise exception 'Roguelite relic names, descriptions, or removed relic are incorrect.';
  end if;

  if strpos(shop_definition,'''last_resort'' then 60')=0
    or strpos(shop_definition,'''phoenix_feather'' then 70')=0
    or strpos(shop_definition,'''lane_guardian'' then 60')=0
    or strpos(shop_definition,'''earthshaker'' then 90')=0
    or strpos(shop_definition,'''territorial_totem'' then 90')=0
    or strpos(shop_definition,'''elemental_bond'' then 100')=0
    or strpos(shop_definition,'''evolution_stone'' then 75')=0
    or strpos(shop_definition,'''elemental_heart'' then 80')=0
    or strpos(shop_definition,'''interest'' then 90')=0
    or strpos(shop_definition,'''scavengers_coin'' then 60')=0
    or strpos(shop_definition,'''bargain_hunter'' then 60')=0
    or strpos(shop_definition,'''lane_investor'' then 60')=0
    or strpos(shop_definition,'''second_wind'' then 90')=0
    or strpos(shop_definition,'''sturdy_bones'' then 90')=0
    or strpos(shop_definition,'''cleansing_stone'' then 100')=0
    or strpos(shop_definition,'''unbreakable_will'' then 90')=0
    or strpos(shop_definition,'''prepared_mind'' then 100')=0
    or strpos(shop_definition,'''extra_pocket'' then 100')=0
    or strpos(shop_definition,'''ability_crystal'' then 100')=0
    or strpos(shop_definition,'''trophy_hunter'' then 100')=0
    or strpos(shop_definition,'80-bargain_discount-mythic_discount-ticket_discount')=0
    or strpos(shop_definition,'125-bargain_discount-ticket_discount')=0 then
    raise exception 'Roguelite relic or pack prices are incorrect.';
  end if;

  if strpos(action_definition,'item_id=''ability_crystal''')>0
    or strpos(setup_definition,'''ability_pool''')=0 then
    raise exception 'Ability Crystal does not run once per battle at setup.';
  end if;
  if strpos(event_definition,'treasure_map')>0
    or strpos(settlement_definition,'random()<0.5')=0
    or strpos(settlement_definition,'where relic->>''id''=''treasure_map''')=0 then
    raise exception 'Treasure Map and the 50 percent base event chance are not configured.';
  end if;
  if strpos(settlement_definition,'auto_retry:=false')=0
    or strpos(settlement_definition,'battle_rp_before_scavengers<=15')>0 then
    raise exception 'Phoenix Feather or Scavenger''s Coin retains an outdated effect.';
  end if;
  if strpos(record_definition,'p_destroyed_cards')=0
    or strpos(record_definition,'amount:=amount+p_destroyed_cards')=0
    or strpos(summary_definition,'cards_destroyed')=0
    or not exists(
      select 1 from information_schema.columns
      where table_schema='public' and table_name='bf_complex_roguelite_turn_rewards'
        and column_name='cards_destroyed'
    ) then
    raise exception 'Destroyed-card RP is not recorded and displayed.';
  end if;
  if strpos(reroll_definition,'v_reroll_limit:=8')=0 then
    raise exception 'Fortune Teller does not add the eighth Power reroll.';
  end if;
end
$test$;
