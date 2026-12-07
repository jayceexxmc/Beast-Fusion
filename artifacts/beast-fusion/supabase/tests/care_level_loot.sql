begin;
do $$ begin if current_database()<>'beast_fusion_test' then raise exception 'Disposable database required';end if;end $$;
-- Make reward and XP assertions independent of the current game calendar.
create or replace function public.bf_is_double_reward_weekend(p_at timestamptz default clock_timestamp())
returns boolean language sql immutable as $weekday$
  select false
$weekday$;
update public.bf_economy_rules set crate_cards=3,crate_cost=100;
insert into public.bf_animal_catalog(name,element,power,rarity,species,art_seed)
select 'Level loot fixture '||e||' '||r,e,0,r,'Fixture',1
from unnest(array['Air','Water','Earth']) e,unnest(array['common','uncommon','rare','epic','mythical']) r;
create or replace function public.bf_random_int(p_limit integer) returns integer
language sql volatile as $$ select case when p_limit=400 then current_setting('bf.level_roll')::integer else p_limit-1 end; $$;
do $test$
declare u uuid:=gen_random_uuid();card uuid;lvl integer;roll integer;req uuid;r jsonb;again jsonb;expected text;
  before_coins integer;before_xp integer;before_cells integer;before_level integer;after_level integer;
  reward_xp integer;
  before_crates bigint;
 original jsonb;odds jsonb;count_before integer;
begin
 insert into auth.users(id,email,raw_user_meta_data) values(u,'loot-qa@game.test','{"username":"LootQA"}');
 perform set_config('request.jwt.claim.sub',u::text,true);
 select id into card from public.cards where owner_id=u order by id limit 1;
 perform public.bf_care_action('select',jsonb_build_object('request_id',gen_random_uuid(),'card_id',card));
 select jsonb_object_agg(id::text,power) into original from public.cards where owner_id=u;
 foreach roll in array array[0,39,40,129,130,219,220,309,310,399] loop
  expected:=case when roll<40 then 'fusion_cell' when roll<130 then 'crate'
    when roll<220 then 'account_xp' when roll<310 then 'coins' else 'card' end;
   reward_xp:=case expected when 'account_xp' then 250 when 'card' then 25 else 0 end;
  perform set_config('bf.level_roll',roll::text,true);
  select level into lvl from public.bf_companions where card_id=card;
   update public.bf_companions set xp=public.bf_care_xp_needed(level::bigint) where card_id=card;
  select total_xp,level into before_xp,before_level from public.profiles where id=u;
  select balance into before_coins from public.bf_wallets where user_id=u;
  select fusion_cells into before_cells from public.bf_care_wallets where user_id=u;
   select coalesce(sum(quantity),0) into before_crates from public.bf_crate_inventory where user_id=u;
  req:=gen_random_uuid();
   r:=public.bf_care_claim_levels('claim_level',jsonb_build_object('request_id',req,'level',lvl));
    assert r#>>'{event,level_rewards,0,reward,kind}'=expected,
      format('roll=%s expected reward=%s actual=%s',roll,expected,r#>'{event,level_rewards,0,reward}');
   assert (select level=lvl+1 and xp=0 from public.bf_companions where card_id=card),
     format('roll=%s expected pet level=%s with 0 XP actual=%s',roll,lvl+1,
       (select jsonb_build_object('level',level,'xp',xp) from public.bf_companions where card_id=card));
  select level into after_level from public.profiles where id=u;
   assert coalesce((select total_xp=before_xp+reward_xp
       from public.profiles where id=u),false),
     format('roll=%s kind=%s expected total XP=%s actual=%s',
       roll,expected,before_xp+reward_xp,
       (select total_xp from public.profiles where id=u));
   assert coalesce((select balance=before_coins+case when expected='coins' then 250 else 0 end
      +coalesce((select sum(public.bf_account_level_coin_amount(level_value))
        from generate_series(before_level+1,after_level) as levels(level_value)),0)
      from public.bf_wallets where user_id=u),false),
    format('roll=%s kind=%s expected balance=%s actual=%s profile level=%s->%s weekend=%s',
      roll,expected,before_coins+case when expected='coins' then 250 else 0 end
        +coalesce((select sum(public.bf_account_level_coin_amount(level_value))
          from generate_series(before_level+1,after_level) as levels(level_value)),0),
      (select balance from public.bf_wallets where user_id=u),before_level,after_level,
      public.bf_is_double_reward_weekend(clock_timestamp()));
   assert coalesce((select fusion_cells=before_cells+case when expected='fusion_cell' then 1 else 0 end
     from public.bf_care_wallets where user_id=u),false),
     format('roll=%s kind=%s expected fusion cells=%s actual=%s',
       roll,expected,before_cells+case when expected='fusion_cell' then 1 else 0 end,
       (select fusion_cells from public.bf_care_wallets where user_id=u));
  if expected='crate' then
     assert r#>>'{event,level_rewards,0,reward,crate_key}' is not null,
       format('roll=%s crate reward missing: %s',roll,r#>'{event,level_rewards,0,reward}');
     assert r#>'{event,level_rewards,0,reward,opening}' is null;
    assert(select coalesce(sum(quantity),0)=before_crates+1 from public.bf_crate_inventory where user_id=u);
     assert exists(select 1 from public.bf_crate_inventory where user_id=u
       and crate_key=r#>>'{event,level_rewards,0,reward,crate_key}');
     assert exists(select 1 from public.bf_care_level_batch_receipts where user_id=u
       and request_id=req and action='claim_level');
  end if;
  select count(*) into count_before from public.bf_coin_events where user_id=u;
   again:=public.bf_care_claim_levels('claim_level',jsonb_build_object('request_id',req,'level',lvl));
  assert again->'event'=r->'event';
  assert(select count(*)=count_before from public.bf_coin_events where user_id=u);
   if expected='crate' then
    assert(select coalesce(sum(quantity),0)=before_crates+1 from public.bf_crate_inventory where user_id=u);
   end if;
  assert(select level=lvl+1 from public.bf_companions where card_id=card);
   assert(select total_xp=before_xp+reward_xp from public.profiles where id=u);
  begin
    perform public.bf_care_claim_levels('claim_level',jsonb_build_object('request_id',gen_random_uuid(),'level',lvl));
   raise exception 'Second claim accepted';
  exception when raise_exception then assert sqlerrm like 'This level-up request is out of date%';end;
 end loop;
 assert(select bool_and(power=(original->>id::text)::integer) from public.cards where original ? id::text);
 odds:=public.bf_reward_odds();
 assert(select sum((x->>'chance')::numeric)=100 from jsonb_array_elements(odds->'level_rewards')x),
   format('Level reward chances do not total 100: %s',odds->'level_rewards');
 assert(select (x->>'chance')::numeric=10 from jsonb_array_elements(odds->'level_rewards')x where x->>'kind'='fusion_cell'),
   format('Expected 10%% Fusion Cell chance: %s',odds->'level_rewards');
 assert jsonb_array_length(odds->'exploration')=30
   and jsonb_array_length(odds->'crates')=(select count(*) from public.bf_crate_types where enabled),
    format('Unexpected odds sample counts: exploration %s, crates %s, enabled crates %s',
     jsonb_array_length(odds->'exploration'),jsonb_array_length(odds->'crates'),
     (select count(*) from public.bf_crate_types where enabled));
 assert(odds#>>'{free_crate,available_types}')::int=(
   select count(*) from public.bf_crate_types t where t.enabled
     and (public.bf_crate_config(t.key)->>'available')::boolean),
   format('Unexpected free crate type count: %s',odds#>'{free_crate,available_types}');
  assert coalesce((select bool_and((x#>>'{coins,chance}')::numeric+(x#>>'{food,chance}')::numeric+
   (x#>>'{xp_gain,chance}')::numeric+(x#>>'{xp_loss,chance}')::numeric+
   (x#>>'{card,chance}')::numeric+(x#>>'{injury,chance}')::numeric=100)
   from jsonb_array_elements(odds->'exploration')x),false),
   format('Unexpected exploration probability samples: %s',odds->'exploration');
 assert(select sum((x->>'percentage')::numeric) between 99.999 and 100.001 from jsonb_array_elements(odds#>'{catalog,rarities}')x),
   format('Catalog rarity percentages do not total 100: %s',odds#>'{catalog,rarities}');
 assert not has_function_privilege('authenticated','public.bf_care_level_loot(uuid,uuid)','EXECUTE'),
   'Authenticated users must not execute the private level-loot helper';
  assert has_function_privilege('authenticated','public.bf_reward_odds()','EXECUTE'),
    'Reward odds should remain available to signed-in players';
 begin
  perform public.bf_mini_lobby('create','{"game":"war","capacity":2}');
  raise exception 'War accepted';
 exception when raise_exception then assert sqlerrm like 'War has been retired%',
   format('Unexpected retired-game response: %s',sqlerrm);end;
 assert public.bf_mini_lobby('create','{"game":"blackjack","capacity":2}') is not null,
   'Current Blackjack room creation should remain available';
  raise notice 'PASS: 10%% Fusion Cell odds, all level-reward boundaries, unopened crate inventory, 250 XP/coins, cells, cards, level progression, exact replay, stale claims, published odds and War retirement.';
end $test$;
rollback;
