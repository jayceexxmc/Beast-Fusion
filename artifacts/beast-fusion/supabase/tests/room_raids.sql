\set ON_ERROR_STOP on
begin;
do $$begin if current_database()<>'beast_fusion_test' then raise exception 'Disposable test DB required';end if;end $$;
do $test$
declare u uuid:=gen_random_uuid();other_user uuid:=gen_random_uuid();outsider uuid:=gen_random_uuid();
  pet_id uuid;second_pet uuid;other_pet uuid;foreign_pet uuid;parent text;parent2 text;parent3 text;template uuid;template2 uuid;template3 uuid;room uuid;private_room uuid;retry_room uuid;human_room uuid;variant uuid;
 cfg jsonb;s jsonb;r jsonb;req uuid;failed boolean;stamp timestamptz;before_coins bigint;before_xp bigint;
  before_pills integer;before_food integer;damage_value bigint;n integer;code_value text;old_hp bigint;
  before_parent_cards integer;raid_coin_base integer;cosmetic_key text;
   before_other_coins bigint;before_outsider_coins bigint;
   after_other_coins bigint;after_outsider_coins bigint;
   before_other_xp bigint;before_outsider_xp bigint;
   after_other_xp bigint;after_outsider_xp bigint;
   before_other_pet_xp integer;before_outsider_pet_xp integer;
   before_other_cells integer;before_outsider_cells integer;
begin
  create or replace function public.bf_is_double_reward_weekend(
    p_at timestamptz default clock_timestamp()
  ) returns boolean language sql stable
  set search_path=pg_catalog,pg_temp
  as $weekend$
    select coalesce(current_setting('bf.test_weekend',true),'false')='true'
  $weekend$;
  perform set_config('bf.test_weekend','false',true);
 perform set_config('bf.golden_roll_suppressed','on',true);
 update public.bf_catalog_presentation set art_only=false;
 insert into auth.users(id,email,raw_user_meta_data)
 select x,x||'@roomraid.test',jsonb_build_object('username','RoomQA'||left(x::text,8)) from unnest(array[u,other_user,outsider])x;
 foreach req in array array[u,other_user,outsider] loop
  perform set_config('request.jwt.claim.sub',req::text,true);perform public.initialize_profile();
 end loop;
 insert into public.bf_admin_users(user_id) values(u);
 perform set_config('request.jwt.claim.sub',u::text,true);
 select id into pet_id from public.cards where owner_id=u order by id limit 1;
 select id into second_pet from public.cards where owner_id=u and id<>pet_id order by id limit 1;
 select id into other_pet from public.cards where owner_id=other_user order by id limit 1;
 select id into foreign_pet from public.cards where owner_id=outsider order by id limit 1;
 insert into public.bf_care_wallets(user_id,food,fusion_cells) values(u,100,1),(other_user,100,0) on conflict(user_id)do update set food=100,fusion_cells=1;
 update public.cards set copies=2 where id in(pet_id,second_pet);
  update public.cards set element='Air',secondary_element=null,tertiary_element=null where id=pet_id;
  update public.cards set element='Water',secondary_element=null,tertiary_element=null where id=second_pet;
 insert into public.cards(owner_id,name,element,secondary_element,power,category,recipe,fusion_duplicate_confirmed)
 values(u,'Room Raid Test Fusion','Air','Water',0,'Fusion',jsonb_build_object('parents',jsonb_build_array(pet_id,second_pet)),true) returning id into pet_id;
 insert into public.bf_companions(card_id,user_id,level,xp) values(pet_id,u,50,250),(second_pet,u,2,0),(other_pet,other_user,2,0),(foreign_pet,outsider,2,0);
 update public.cards set element='Air',secondary_element='Water',image_path='private/art.png',description='PRIVATE' where id=pet_id;
 insert into public.bf_care_wallets(user_id,food) values(u,100),(other_user,100) on conflict(user_id)do update set food=100;
 select 'animal:'||id into parent from public.bf_animal_catalog where not public.bf_catalog_retired('animal:'||id) limit 1;
   assert public.bf_room_raid_difficulty_config('easy')->>'base_hp'='50000';
   assert public.bf_room_raid_difficulty_config('normal')->>'hp_per_pet_level'='10000';
   assert public.bf_room_raid_difficulty_config('hard')->>'base_hp'='200000';
   assert public.bf_room_raid_difficulty_config('legendary')->>'hp_per_pet_level'='50000';
   assert public.bf_room_raid_difficulty_config('nightmare')->>'base_hp'='1000000';
   assert public.bf_room_raid_difficulty_config('easy')#>>'{base_rewards,coins}'='1000'
     and public.bf_room_raid_difficulty_config('normal')#>>'{base_rewards,account_xp}'='2000'
     and public.bf_room_raid_difficulty_config('hard')#>>'{base_rewards,pet_xp}'='3000'
     and public.bf_room_raid_difficulty_config('legendary')#>>'{base_rewards,cells}'='4'
     and public.bf_room_raid_difficulty_config('nightmare')#>>'{base_rewards,cells}'='5',
     'Difficulty order, base rewards, and Fusion Cell amounts match the tier schedule';
   assert public.bf_room_raid_difficulty_options()->3->>'id'='legendary'
     and public.bf_room_raid_difficulty_options()->4->>'id'='nightmare',
     'Legendary now precedes the harder Nightmare tier';
  assert public.bf_room_raid_difficulty_config('unknown') is null;
  select key into cosmetic_key from public.bf_cosmetic_catalog where not exclusive order by key limit 1;
  assert cosmetic_key is not null,'Test catalog has an eligible cosmetic';
 insert into storage.objects(bucket_id,name,owner_id,metadata) values('catalog-art','raid/test.png',u::text,'{"mimetype":"image/png","size":512}');
 req:=gen_random_uuid();
  cfg:=jsonb_build_object('request_id',req,'name','Room QA Raid','base_hp',10000,'available',true,'default_difficulty','hard','parent_identity',parent,
 'variant_label','Room exclusive','variant_image_path','raid/test.png','background_path','raid/test.png','boosted_elements',jsonb_build_array('Air','Water'),
  'injury_odds','{"fatigued":0,"injured":0,"wounded":0}'::jsonb,'rewards',
    jsonb_build_object('coins',250,'cells',2,'account_xp',100,'pet_xp',30,'pet_pills',2,
      'cosmetic_key',cosmetic_key,'cosmetic_keys',jsonb_build_array(cosmetic_key)));
 r:=public.bf_admin_room_raid_save(cfg);template:=(r->>'id')::uuid;
 assert public.bf_admin_room_raid_save(cfg)=r,'Admin save retries are idempotent';
 select variant_id into variant from public.bf_room_raid_catalog where id=template;
 assert not exists(select 1 from public.bf_crate_variant_pool where id=variant),'Exclusive variant excluded from random crates';
 failed:=false;begin insert into public.bf_variant_ownership(user_id,variant_id) values(u,variant);exception when others then failed:=true;end;
 assert failed,'Exclusive variant requires victory entitlement';
 failed:=false;begin perform public.bf_room_raid_action('create',jsonb_build_object('request_id',gen_random_uuid(),'template_id',template,'card_id',foreign_pet,'visibility','public'));exception when others then failed:=true;end;
 assert failed,'Ownership checked';
  failed:=false;begin perform public.bf_room_raid_action('create',jsonb_build_object('request_id',gen_random_uuid(),'template_id',template,'card_id',pet_id,'visibility','public','difficulty','easy'));exception when others then failed:=true;end;
  assert failed,'Players cannot override the administrator-set template difficulty';
 req:=gen_random_uuid();
 cfg:=jsonb_build_object('request_id',req,'template_id',template,'card_id',pet_id,'visibility','public');
 r:=public.bf_room_raid_action('create',cfg);room:=(r->>'room_id')::uuid;
 assert(public.bf_room_raid_action('create',cfg)->>'room_id')::uuid=room,'Create retries do not create another room';
   assert(select max_hp=1200000 and base_hp=200000 and raid->>'difficulty'='hard'
     and raid->>'hp_per_pet_level'='20000'
     and raid#>>'{rewards,coins}'='3000'
     and raid#>>'{rewards,account_xp}'='3000'
     and raid#>>'{rewards,pet_xp}'='3000'
     and raid#>>'{rewards,cells}'='3'
     and raid#>>'{rewards,pet_pills}'='2'
     and raid#>'{rewards,cosmetic_keys}' @> jsonb_build_array(cosmetic_key)
     from public.bf_room_raids where id=room),
     'Hard rooms use their tier rewards and keep configured cosmetic and pet-pill rewards';
 failed:=false;begin perform public.bf_room_raid_action('create',jsonb_build_object('request_id',gen_random_uuid(),'template_id',template,'card_id',second_pet,'visibility','private'));exception when others then failed:=true;end;
 assert failed,'A player cannot create another room for a boss they already joined';
 select 'animal:'||id into parent2 from public.bf_animal_catalog
  where not public.bf_catalog_retired('animal:'||id) and 'animal:'||id<>parent limit 1;
 insert into storage.objects(bucket_id,name,owner_id,metadata) values('catalog-art','raid/test-two.png',u::text,'{"mimetype":"image/png","size":512}');
  cfg:=jsonb_build_object('request_id',gen_random_uuid(),'name','Room QA Second Raid','base_hp',8000,'available',true,'default_difficulty','nightmare','parent_identity',parent2,
  'variant_label','Second room exclusive','variant_image_path','raid/test-two.png','boosted_elements',jsonb_build_array('Air'),
  'injury_odds','{"fatigued":0,"injured":0,"wounded":0}'::jsonb,'rewards','{"coins":300,"cells":2,"account_xp":100,"pet_xp":30,"pet_pills":2,"cosmetic_key":null}'::jsonb);
 r:=public.bf_admin_room_raid_save(cfg);template2:=(r->>'id')::uuid;
  assert public.bf_room_raid_template(template2)->>'default_difficulty'='nightmare',
    'The admin catalog returns the saved template difficulty';
  failed:=false;begin perform public.bf_room_raid_action('create',jsonb_build_object('request_id',gen_random_uuid(),'template_id',template2,'card_id',second_pet,'visibility','private','difficulty','hard'));exception when others then failed:=true;end;
  assert failed,'Player difficulty override is rejected when it differs from the template';
  r:=public.bf_room_raid_action('create',jsonb_build_object('request_id',gen_random_uuid(),'template_id',template2,'card_id',second_pet,'visibility','private'));
 private_room:=(r->>'room_id')::uuid;
  assert(select max_hp=1200000 and raid->>'difficulty'='nightmare'
    and raid#>>'{rewards,coins}'='10000' and raid#>>'{rewards,cells}'='5'
    from public.bf_room_raids where id=private_room),
    'New rooms use the saved admin difficulty, HP, and base rewards';
 select code into code_value from public.bf_room_raids where id=private_room;
 assert length(code_value)=16,'Private code is random 64-bit';
 perform set_config('request.jwt.claim.sub',other_user::text,true);
 failed:=false;begin perform public.bf_room_raid_state(private_room);exception when others then failed:=true;end;
 assert failed,'Unauthorized private state hidden';
 failed:=false;begin perform public.bf_room_raid_action('join',jsonb_build_object('request_id',gen_random_uuid(),'code','NOTACODE','card_id',other_pet));exception when others then failed:=true;end;
 assert failed,'Invalid code rejected';
 perform public.bf_room_raid_action('join',jsonb_build_object('request_id',gen_random_uuid(),'room_id',room,'card_id',other_pet));
    assert(select max_hp=1240000 and (raid#>>'{rewards,coins}')::integer=3000
     from public.bf_room_raids where id=room),
     'A new distinct member adds HP while preserving difficulty-based base rewards';
    assert(public.bf_room_raid_state(room)#>>'{me,reward_preview,coins}'='3600'
      and public.bf_room_raid_state(room)#>>'{me,reward_preview,account_xp}'='3600'
      and public.bf_room_raid_state(room)#>>'{me,reward_preview,pet_xp}'='3600'
     and public.bf_room_raid_state(room)#>>'{me,reward_preview,raid_reward_bonus_percent}'='20',
    'Every eligible contributor previews the additional-player bonus');
    assert(select public.bf_room_raid_apply_member_bonus(room,u,raid->'rewards')->>'coins'='4200'
      and public.bf_room_raid_apply_member_bonus(room,u,raid->'rewards')->>'raid_reward_bonus_percent'='40'
      from public.bf_room_raids where id=room),
      'The 50-level pet milestone adds a personal 20% on top of the shared player bonus';
 perform public.bf_room_raid_action('resign',jsonb_build_object('request_id',gen_random_uuid(),'room_id',room));
  failed:=false;begin perform public.bf_room_raid_action('join',jsonb_build_object('request_id',gen_random_uuid(),'room_id',room,'card_id',other_pet));exception when others then failed:=true;end;
   assert failed and(select max_hp=1240000 and (raid#>>'{rewards,coins}')::integer=3000 from public.bf_room_raids where id=room),'A resigned participant cannot rejoin or scale rewards again';
  r:=public.bf_room_raid_action('create',jsonb_build_object('request_id',gen_random_uuid(),'template_id',template,'card_id',other_pet,'visibility','private'));
  retry_room:=(r->>'room_id')::uuid;
  assert exists(select 1 from public.bf_room_raid_members where room_id=retry_room and user_id=other_user and status='active'),
    'A player who resigned can open a new room for the same boss';
  perform public.bf_room_raid_action('resign',jsonb_build_object('request_id',gen_random_uuid(),'room_id',retry_room));
  r:=public.bf_room_raid_action('create',jsonb_build_object('request_id',gen_random_uuid(),'template_id',template,'card_id',other_pet,'visibility','private'));
  retry_room:=(r->>'room_id')::uuid;
  assert exists(select 1 from public.bf_room_raid_members where room_id=retry_room and user_id=other_user and status='active'),
    'Repeated resign-and-retry cycles remain allowed';
  perform public.bf_room_raid_action('resign',jsonb_build_object('request_id',gen_random_uuid(),'room_id',retry_room));
 perform public.bf_room_raid_action('join',jsonb_build_object('request_id',gen_random_uuid(),'code',lower(code_value),'card_id',other_pet));
  assert(public.bf_room_raid_state(private_room)#>>'{me,pet,id}')=other_pet::text,'Code join to a different boss works';
 perform public.bf_room_raid_action('resign',jsonb_build_object('request_id',gen_random_uuid(),'room_id',private_room));
 perform set_config('request.jwt.claim.sub',u::text,true);
 req:=gen_random_uuid();r:=public.bf_room_raid_tap(room,5,req);
 assert public.bf_room_raid_tap(room,5,req)=r,'Tap retries do not double count';
 failed:=false;begin perform public.bf_room_raid_tap(room,6,req);exception when others then failed:=true;end;
 assert failed,'Request payload substitution denied';
 assert(public.bf_room_raid_state(room)::text)not like '%private/art.png%','Private pet art not published';
 -- Model elapsed hours in this rollback-only fixture, not by modifying live clocks.
 stamp:=date_trunc('hour',clock_timestamp());
 update public.bf_room_raid_rates set effective_at=stamp-interval '2 hours' where room_id=room;
 update public.bf_room_raid_members set enrolled_at=stamp-interval '2 hours' where room_id=room and user_id=u;
 update public.bf_room_raids set last_tick_at=stamp-interval '1 hour' where id=room;
 update public.bf_room_raid_taps set hour_at=stamp-interval '1 hour' where room_id=room;
 perform public.bf_room_raid_advance();
 assert(select damage between 5*50*4 and 5*50*4*2 and manual_taps=5 and auto_taps=0 from public.bf_room_raid_members where room_id=room and user_id=u),'Manual taps x level x dual boost, Luck-scaled criticals, no offline stacking';
 select total_damage into damage_value from public.bf_room_raids where id=room;
 perform public.bf_room_raid_advance();
 assert(select total_damage=damage_value from public.bf_room_raids where id=room),'No repeated resolution';
 -- The resigned participant forfeits victory rewards.
  update public.bf_room_raids set last_tick_at=stamp-interval '1 hour',total_damage=199999,max_hp=200000 where id=room;
 delete from public.bf_room_raid_ticks where room_id=room;
 perform public.bf_room_raid_advance();
 assert(select status='defeated' from public.bf_room_raids where id=room);
  update public.bf_room_raid_catalog set available=false where id=template;
   insert into public.bf_wallets(user_id,balance) values(other_user,20000)
    on conflict(user_id) do update set balance=20000;
  perform set_config('request.jwt.claim.sub',other_user::text,true);
  select balance into before_coins from public.bf_wallets where user_id=other_user;
   failed:=false;
   begin perform public.bf_room_raid_action('create',jsonb_build_object('request_id',gen_random_uuid(),'template_id',template,'card_id',other_pet,'summon',true,'visibility','private'));exception when others then failed:=true;end;
   assert failed and(select balance=before_coins from public.bf_wallets where user_id=other_user),
    'A previously joined boss cannot be summoned again or charged the fee';
  perform set_config('request.jwt.claim.sub',u::text,true);
 assert(select count(*)=1 from public.bf_room_raid_awards where room_id=room),'Only active contributor earns configured rewards';
 assert not exists(select 1 from public.bf_room_raid_members where room_id=room and reserved),'Pets released on victory';
 select balance into before_coins from public.bf_wallets where user_id=u;
 select total_xp into before_xp from public.profiles where id=u;
  select count(*) into before_parent_cards from public.cards
   where owner_id=u and standalone_variant_id is null
    and (discovery_identity=parent or source_catalog_id::text=substring(parent,8));
 perform public.bf_room_raid_action('claim',jsonb_build_object('request_id',gen_random_uuid(),'room_id',room));
    assert(select balance>=before_coins+4200 from public.bf_wallets where user_id=u);
  assert(select total_xp>=before_xp+4200 from public.profiles where id=u);
  assert(select pet_pills=2 and fusion_cells>=4 from public.bf_care_wallets where user_id=u);
 assert exists(select 1 from public.bf_variant_ownership where user_id=u and variant_id=variant);
  assert exists(select 1 from public.cards where owner_id=u and standalone_variant_id=variant),
   'Room Raid grants the playable variant card';
  assert(select count(*)=before_parent_cards from public.cards
   where owner_id=u and standalone_variant_id is null
    and (discovery_identity=parent or source_catalog_id::text=substring(parent,8))),
   'Room Raid does not add the variant parent card';
 select balance into before_coins from public.bf_wallets where user_id=u;
 perform public.bf_room_raid_action('claim',jsonb_build_object('request_id',gen_random_uuid(),'room_id',room));
 assert(select balance=before_coins from public.bf_wallets where user_id=u),'Different request IDs cannot repeat rewards';

  -- Human Room Raid claims double only coins and account XP; weekend stacks,
  -- while pet XP and care items stay at their configured amounts.
  select 'animal:'||id into parent3 from public.bf_animal_catalog
   where not public.bf_catalog_retired('animal:'||id)
     and 'animal:'||id not in(parent,parent2) limit 1;
  insert into storage.objects(bucket_id,name,owner_id,metadata)
   values('catalog-art','raid/test-three.png',u::text,'{"mimetype":"image/png","size":512}');
  cfg:=jsonb_build_object('request_id',gen_random_uuid(),'name','Room QA Human Reward Raid',
   'base_hp',8000,'available',true,'parent_identity',parent3,
   'variant_label','Human reward exclusive','variant_image_path','raid/test-three.png',
   'boosted_elements',jsonb_build_array('Air'),
   'injury_odds','{"fatigued":0,"injured":0,"wounded":0}'::jsonb,
   'rewards','{"coins":300,"cells":2,"account_xp":100,"pet_xp":30,"pet_pills":2,"cosmetic_key":null}'::jsonb);
  r:=public.bf_admin_room_raid_save(cfg);template3:=(r->>'id')::uuid;
  select variant_id into variant from public.bf_room_raid_catalog where id=template3;
  insert into public.bf_wallets(user_id,balance)
   values(other_user,20000),(outsider,20000)
   on conflict(user_id) do update set balance=excluded.balance;
  insert into public.bf_care_wallets(user_id,food,fusion_cells)
   values(other_user,100,0),(outsider,100,0)
   on conflict(user_id) do update set fusion_cells=0;
  perform set_config('request.jwt.claim.sub',other_user::text,true);
  r:=public.bf_room_raid_action('create',jsonb_build_object(
    'request_id',gen_random_uuid(),'template_id',template3,
    'card_id',other_pet,'visibility','private'));
  human_room:=(r->>'room_id')::uuid;
  select code into code_value from public.bf_room_raids where id=human_room;
  perform set_config('request.jwt.claim.sub',outsider::text,true);
  perform public.bf_room_raid_action('join',jsonb_build_object(
    'request_id',gen_random_uuid(),'code',code_value,'card_id',foreign_pet));
   select (public.bf_room_raid_apply_member_bonus(human_room,other_user,raid->'rewards')->>'coins')::integer
    into raid_coin_base from public.bf_room_raids where id=human_room;
  update public.bf_room_raids set status='defeated',total_damage=max_hp
   where id=human_room;
  perform set_config('request.jwt.claim.sub',other_user::text,true);
  insert into public.bf_room_raid_awards(room_id,user_id,card_id)
   values(human_room,other_user,other_pet);
  perform set_config('request.jwt.claim.sub',outsider::text,true);
  insert into public.bf_room_raid_awards(room_id,user_id,card_id)
   values(human_room,outsider,foreign_pet);
  select balance into before_other_coins from public.bf_wallets where user_id=other_user;
  select balance into before_outsider_coins from public.bf_wallets where user_id=outsider;
  select total_xp into before_other_xp from public.profiles where id=other_user;
  select total_xp into before_outsider_xp from public.profiles where id=outsider;
  select xp into before_other_pet_xp from public.bf_companions where card_id=other_pet;
  select xp into before_outsider_pet_xp from public.bf_companions where card_id=foreign_pet;
  select fusion_cells into before_other_cells from public.bf_care_wallets where user_id=other_user;
  select fusion_cells into before_outsider_cells from public.bf_care_wallets where user_id=outsider;
  perform set_config('bf.test_weekend','true',true);
  perform public.bf_room_raid_claim_reward(human_room,other_user);
  perform public.bf_room_raid_claim_reward(human_room,outsider);
  select balance into after_other_coins from public.bf_wallets where user_id=other_user;
  select balance into after_outsider_coins from public.bf_wallets where user_id=outsider;
  select total_xp into after_other_xp from public.profiles where id=other_user;
  select total_xp into after_outsider_xp from public.profiles where id=outsider;
  assert (select amount=raid_coin_base*4
       and details->>'human_match_multiplier'='2'
       and details->>'weekend_reward_multiplier'='2'
     from public.bf_coin_events
     where user_id=other_user and event_key='room-raid:'||human_room::text),
    'Human Room Raid coins must double and stack with Double Weekend';
  assert (select amount=raid_coin_base*4
       and details->>'human_match_multiplier'='2'
       and details->>'weekend_reward_multiplier'='2'
     from public.bf_coin_events
     where user_id=outsider and event_key='room-raid:'||human_room::text),
    'Every eligible human contributor receives the same room multiplier';
   assert (select receipt->>'account_xp'='480' and receipt->>'coins'=(raid_coin_base*4)::text
      from public.bf_room_raid_awards where room_id=human_room and user_id=other_user)
     and (select receipt->>'account_xp'='480' and receipt->>'coins'=(raid_coin_base*4)::text
      from public.bf_room_raid_awards where room_id=human_room and user_id=outsider),
    'Room Raid account XP doubles for humans and Double Weekend';
  assert (select total_xp>=before_other_xp+400 from public.profiles where id=other_user)
    and (select total_xp>=before_outsider_xp+400 from public.profiles where id=outsider),
    'Each Room Raid claim credits at least its saved, doubled account XP';
   assert (select xp=before_other_pet_xp+36 from public.bf_companions where card_id=other_pet)
     and (select xp=before_outsider_pet_xp+36 from public.bf_companions where card_id=foreign_pet),
    'Room Raid pet XP does not receive the human or weekend multiplier';
  assert (select fusion_cells=before_other_cells+2 from public.bf_care_wallets where user_id=other_user)
    and (select fusion_cells=before_outsider_cells+2 from public.bf_care_wallets where user_id=outsider),
    'Room Raid care items remain at their configured quantity';
  perform public.bf_room_raid_claim_reward(human_room,other_user);
  perform public.bf_room_raid_claim_reward(human_room,outsider);
  assert (select balance=after_other_coins from public.bf_wallets where user_id=other_user)
    and (select balance=after_outsider_coins from public.bf_wallets where user_id=outsider),
    'Retrying a Room Raid claim cannot change the credited balance';
  assert (select total_xp=after_other_xp from public.profiles where id=other_user)
    and (select total_xp=after_outsider_xp from public.profiles where id=outsider),
    'Retrying a Room Raid claim cannot change XP a second time';
  perform set_config('bf.test_weekend','false',true);
  perform set_config('request.jwt.claim.sub',u::text,true);

 -- XP carries unchanged while the new claimed level updates future raid rates.
 update public.bf_companions set xp=250 where card_id=pet_id;
 req:=gen_random_uuid();r:=public.bf_pet_pill_use(pet_id,req);
 assert(r->>'level')::integer=51 and(r->>'xp')::integer=250 and r->>'pills_used'='1','Pet Pill exact +1 level, no XP reset, and level-50 cost';
 assert public.bf_pet_pill_use(pet_id,req)->>'xp'='250','Pill retry idempotent';
 assert(select pet_pills=1 from public.bf_care_wallets where user_id=u);
 -- Offline strikes and guaranteed injury for deterministic recovery checks.
 update public.bf_room_raids set raid=jsonb_set(raid,'{injury_odds}','{"fatigued":100,"injured":0,"wounded":0}'),last_tick_at=stamp-interval '1 hour' where id=private_room;
 update public.bf_room_raid_rates set effective_at=stamp-interval '2 hours' where room_id=private_room;
 perform public.bf_room_raid_advance();
 assert(select auto_taps between 10 and 100 and manual_taps=0 from public.bf_room_raid_ticks where room_id=private_room and user_id=u),'Offline taps range';
 assert exists(select 1 from public.bf_room_raid_injuries where room_id=private_room and user_id=u and food between 1 and 30);
 select food into before_food from public.bf_care_wallets where user_id=u;
 select food into n from public.bf_room_raid_injuries where room_id=private_room and user_id=u;
 failed:=false;begin perform public.bf_room_raid_tap(private_room,1,gen_random_uuid());exception when others then failed:=true;end;
 assert failed,'Injured pets cannot tap';
 req:=gen_random_uuid();cfg:=jsonb_build_object('request_id',req,'room_id',private_room);
 perform public.bf_room_raid_action('recover',cfg);perform public.bf_room_raid_action('recover',cfg);
 assert(select food=before_food-n from public.bf_care_wallets where user_id=u),'Recovery charged once';
 assert public.bf_room_raid_state(private_room)#>'{me,injury}'='null'::jsonb;
 update public.bf_room_raid_injuries set injured_at=clock_timestamp()-interval '3 hours',recover_at=clock_timestamp()-interval '1 hour',paid_at=null
  where room_id=private_room and user_id=u;
 assert public.bf_room_raid_state(private_room)#>'{me,injury}'='null'::jsonb,'Time recovery does not cost food';
 perform public.bf_room_raid_tap(private_room,1,gen_random_uuid());
 perform public.bf_room_raid_action('resign',jsonb_build_object('request_id',gen_random_uuid(),'room_id',private_room));
 assert(select status='abandoned' from public.bf_room_raids where id=private_room),'All resign closes raid';
 assert public.bf_care_state() ? 'pet_pills','Care Den exposes pill inventory';
 assert not has_function_privilege('authenticated','public.bf_room_raid_advance()','execute'),'Worker service only';
 assert not has_function_privilege('authenticated','public.bf_room_raid_claim_reward(uuid,uuid)','execute'),'Cannot claim for another player';
  assert not has_table_privilege('authenticated','public.bf_room_raid_members','insert'),'No direct membership forgery';
  assert not has_table_privilege('authenticated','public.bf_room_raid_boss_participation','insert'),'Boss participation lock is server-only';
   raise notice 'Room Raids: resigned retries, fixed template difficulty, private codes, HP/rewards, reservations, tap dedupe, combat, injuries and claims passed.';
end $test$;
set local role authenticated;
do $roles$
declare failed boolean:=false;s jsonb;
begin
 s:=public.bf_room_raid_board();assert s ? 'pets','Authenticated role can use its scoped RPC';
 begin perform public.bf_room_raid_advance();exception when insufficient_privilege then failed:=true;end;
 assert failed,'Authenticated role cannot advance combat';
 failed:=false;begin delete from public.bf_room_raid_awards;exception when insufficient_privilege then failed:=true;end;
 assert failed,'Authenticated role cannot forge or erase entitlements';
end $roles$;
reset role;
rollback;
