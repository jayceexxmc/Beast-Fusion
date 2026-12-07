\set ON_ERROR_STOP on
begin;
do $$begin
 if current_database()<>'beast_fusion_test' then raise exception 'Disposable test DB required';end if;
end $$;
do $test$
declare
 admin uuid:=gen_random_uuid();player uuid:=gen_random_uuid();
  base public.cards;variant uuid;win_variant uuid;event_id uuid;message_id uuid;league_message_id uuid;missing_identity text;
 animal_fixture record;
 fusion_identity text;week_start timestamptz;parent_snapshot jsonb;
  parent_count integer;copies_value integer;result jsonb;claim_again jsonb;league_receipt jsonb;
  win_source uuid;win_receipt jsonb;
 first_card uuid;second_card uuid;
begin
 insert into auth.users(id,email,raw_user_meta_data)
 values(admin,admin||'@variant-parent.test','{"username":"VariantAdminQA"}'),
       (player,player||'@variant-parent.test','{"username":"VariantPlayerQA"}');
 perform set_config('bf.golden_roll_suppressed','on',true);
 perform set_config('request.jwt.claim.sub',admin::text,true);
 perform public.initialize_profile();
 perform set_config('request.jwt.claim.sub',player::text,true);
 perform public.initialize_profile();

 -- The helper returns a base card only if the player already owns it.
 select a.* into animal_fixture from public.bf_animal_catalog a
  where not public.bf_catalog_retired('animal:'||a.id::text)
   and not exists(select 1 from public.cards c where c.owner_id=player
    and c.source_catalog_id=a.id and c.standalone_variant_id is null)
  order by a.id limit 1;
 assert animal_fixture.id is not null,'An unowned catalog animal is available for the fixture';
 insert into public.cards(owner_id,name,element,power,category,rarity,source_catalog_id,
  species,art_seed,discovery_identity)
 values(player,animal_fixture.name,animal_fixture.element,animal_fixture.power,'Animal',
  animal_fixture.rarity,animal_fixture.id,animal_fixture.species,animal_fixture.art_seed,
  'animal:'||animal_fixture.id::text)
 returning * into base;
 assert (public.bf_ranked_base_card(player,'animal:'||base.source_catalog_id::text)).id=base.id,
  'Already-owned parent cards remain available to legacy callers';
 select 'animal:'||a.id::text into missing_identity
  from public.bf_animal_catalog a
  where not public.bf_catalog_retired('animal:'||a.id::text)
   and not exists(select 1 from public.cards c where c.owner_id=player and c.standalone_variant_id is null
    and (c.discovery_identity='animal:'||a.id::text or c.source_catalog_id=a.id))
  order by a.id limit 1;
 assert missing_identity is not null,'A catalog animal without a player card is available';
 select count(*) into parent_count from public.cards
  where owner_id=player and standalone_variant_id is null
   and (discovery_identity=missing_identity or source_catalog_id::text=substring(missing_identity,8));
 assert (public.bf_ranked_base_card(player,missing_identity)).id is null,
  'Looking up an unowned parent does not create it';
 assert (select count(*)=parent_count from public.cards
  where owner_id=player and standalone_variant_id is null
   and (discovery_identity=missing_identity or source_catalog_id::text=substring(missing_identity,8))),
  'An unowned parent remains absent after lookup';
 assert not exists(
  select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
   where n.nspname='public' and p.prokind='f'
    and p.oid<>'public.bf_ranked_base_card(uuid,text)'::regprocedure
    and pg_get_functiondef(p.oid) like '%public.bf_ranked_base_card(%'
 ),'No variant reward path may call a parent-card creation helper';
 assert position('standalone_variant_id=variant.id' in
  pg_get_functiondef('public.bf_minigame_league_claim_gift(uuid,uuid,text,text)'::regprocedure))>0
  and position('standalone_variant_id=variant.id' in
  pg_get_functiondef('public.bf_minigame_win_card_deliver(uuid,text,uuid)'::regprocedure))>0
  and position('standalone_variant_id=candidate.id' in
  pg_get_functiondef('public.bf_quest_claim(text,text)'::regprocedure))>0,
  'Variant receipts return the standalone variant card, not the parent';

 -- Ordinary variant awards and duplicate claims keep only the variant card.
 insert into public.bf_card_variants(parent_identity,label,image_path,created_by,create_request,standalone_stats)
 values(missing_identity,'Variant-only reward','test/variant-only-reward.png',admin,gen_random_uuid(),
  '{"element":"Earth","power":4,"rarity":"rare","category":"Animal"}'::jsonb)
 returning id into variant;
 copies_value:=public.bf_variant_add_copies(player,variant,1);
 assert copies_value>=1,'A new variant award records at least one owned copy';
 assert exists(select 1 from public.cards where owner_id=player and standalone_variant_id=variant),
  'A newly granted variant has its own playable card';
 assert not exists(select 1 from public.cards where owner_id=player and standalone_variant_id is null
  and (discovery_identity=missing_identity or source_catalog_id::text=substring(missing_identity,8))),
  'A newly granted variant does not add its parent';
 league_message_id:=gen_random_uuid();
 insert into public.bf_inbox_messages(
  id,sender_name,request_id,audience,target_id,title,body,gifts,request_payload,action_path
 ) values(
  league_message_id,'Minigame League',gen_random_uuid(),'player',player,'Variant league reward','',
  jsonb_build_array(jsonb_build_object('kind','minigame_league_variant','quantity',1,'key','random')),
  '{}'::jsonb,null
 );
 insert into public.bf_minigame_league_awards(user_id,game,month_start,win_count,reward_type,message_id)
 values(player,'chess',date_trunc('month',current_date)::date,30,'variant',league_message_id);
 league_receipt:=public.bf_minigame_league_claim_gift(
  player,league_message_id,'minigame_league_variant','random');
 assert league_receipt#>>'{card,standalone_variant_id}'=variant::text
  and league_receipt#>>'{card,variant_id}'=variant::text,
  'Monthly league receipts identify the owned standalone variant card';
 assert not exists(select 1 from public.cards where owner_id=player and standalone_variant_id is null
  and (discovery_identity=missing_identity or source_catalog_id::text=substring(missing_identity,8))),
  'Monthly league variant rewards do not add the parent';
  insert into public.bf_card_variants(parent_identity,label,image_path,created_by,create_request,standalone_stats)
  values(missing_identity,'Five-win variant reward','test/five-win-variant.png',admin,gen_random_uuid(),
   '{"element":"Earth","power":5,"rarity":"rare","category":"Animal"}'::jsonb)
  returning id into win_variant;
  assert exists(select 1 from public.bf_crate_variant_pool where id=win_variant),
   'A fresh eligible variant is available to the five-win reward';
  win_source:=gen_random_uuid();
  insert into public.bf_minigame_win_card_rewards(user_id,game,win_count,source_match_id,reward_type)
  values(player,'chess',5,win_source,'variant');
  win_receipt:=public.bf_minigame_win_card_deliver(player,'chess',win_source);
  assert win_receipt->>'status'='awarded'
   and win_receipt#>>'{reward,kind}'='variant'
   and win_receipt#>>'{reward,variant,id}' is not null
   and win_receipt#>>'{reward,card,standalone_variant_id}'=win_receipt#>>'{reward,variant,id}'
   and win_receipt#>>'{reward,card,variant_id}'=win_receipt#>>'{reward,variant,id}',
   'Five-win rewards return the exact standalone variant card';
  assert not exists(select 1 from public.cards where owner_id=player and standalone_variant_id is null
   and (discovery_identity=missing_identity or source_catalog_id::text=substring(missing_identity,8))),
   'Five-win variant rewards do not add the parent';
  assert not exists(select 1 from public.cards where owner_id=player and standalone_variant_id is null
   and (discovery_identity=missing_identity or source_catalog_id::text=substring(missing_identity,8))),
   'Five-win variant rewards do not add the parent';
 perform public.bf_variant_add_copies(player,variant,2);
 assert (select count(*)=1 from public.cards where owner_id=player and standalone_variant_id=variant),
  'Duplicate variant claims retain one standalone variant card';
 assert exists(select 1 from public.bf_variant_ownership where user_id=player and variant_id=variant),
  'Already-owned variant rewards retain variant ownership';
 assert not exists(select 1 from public.cards where owner_id=player and standalone_variant_id is null
  and (discovery_identity=missing_identity or source_catalog_id::text=substring(missing_identity,8))),
  'Duplicate claims do not add the parent card';

 -- Exercise the weekly raid path with a non-animal parent. Historically that
 -- path reconstructed the parent's Fusion card from the frozen raid snapshot.
 fusion_identity:='fusion:variant-only-parent-'||replace(gen_random_uuid()::text,'-','');
 select id into first_card from public.cards where owner_id=admin order by created_at,id limit 1;
 select id into second_card from public.cards where owner_id=admin and id<>first_card order by created_at,id limit 1;
 assert first_card is not null and second_card is not null,'Fusion snapshot fixture cards exist';
 parent_snapshot:=jsonb_build_object(
  'name','Variant Parent Fusion','element','Earth','secondary_element','Air','tertiary_element',null,
  'power',5,'category','Fusion','rarity','rare',
  'recipe',jsonb_build_object('parents',jsonb_build_array(first_card,second_card)));
 week_start:=date_trunc('week',clock_timestamp() at time zone 'UTC') at time zone 'UTC'-interval '7 days';
 insert into public.bf_raid_events(calendar_timezone,starts_at,ends_at,status,boss,base_snapshot,last_tick_at)
 values('UTC',week_start,week_start+interval '7 days','draft',
  jsonb_build_object('identity',fusion_identity,'name','Variant Parent Fusion'),
  parent_snapshot,week_start)
 returning id into event_id;
 insert into public.bf_card_variants(
  parent_identity,label,image_path,created_by,create_request,raid_event_id,exclusive,standalone_stats
 ) values(
  fusion_identity,'Weekly raid variant','catalog/variant-parent-qa.png',admin,gen_random_uuid(),event_id,true,
  '{"element":"Water","power":6,"rarity":"epic","category":"Animal"}'::jsonb
 ) returning id into variant;
 update public.bf_raid_events set prize_variant_id=variant,status='settled',settled_at=clock_timestamp()
  where id=event_id;
 message_id:=gen_random_uuid();
 insert into public.bf_inbox_messages(
  id,sender_name,request_id,audience,target_id,title,body,gifts,request_payload,action_path
 ) values(
  message_id,'Boss Raid',gen_random_uuid(),'player',player,'Variant-only raid reward','',
  jsonb_build_array(jsonb_build_object('kind','raid_variant','quantity',1,'key',variant,'name','Weekly raid variant')),
  jsonb_build_object('raid_event',event_id),'/raid?event='||event_id::text
 );
 insert into public.bf_inbox_recipients(user_id,message_id) values(player,message_id);
 insert into public.bf_raid_awards(event_id,user_id,message_id,rank,coin_share,top_bonus,variant_id)
 values(event_id,player,message_id,1,0,0,variant);
 select count(*) into parent_count from public.cards
  where owner_id=player and discovery_identity=fusion_identity and standalone_variant_id is null;
 result:=public.bf_inbox_claim(message_id);
 assert exists(select 1 from public.bf_variant_ownership where user_id=player and variant_id=variant),
  'Weekly raid claims grant variant ownership';
 assert exists(select 1 from public.cards where owner_id=player and standalone_variant_id=variant),
  'Weekly raid claims create the playable variant card';
 assert (select count(*)=parent_count from public.cards
  where owner_id=player and discovery_identity=fusion_identity and standalone_variant_id is null),
  'Weekly raid claims never restore the parent Fusion';
 claim_again:=public.bf_inbox_claim(message_id);
 assert coalesce((claim_again->>'already_applied')::boolean,false),
  'Weekly raid retries are idempotent';
 assert (select count(*)=1 from public.cards where owner_id=player and standalone_variant_id=variant),
  'Weekly raid retries do not duplicate the variant card';
 assert (select count(*)=parent_count from public.cards
  where owner_id=player and discovery_identity=fusion_identity and standalone_variant_id is null),
  'Weekly raid retries never add the parent Fusion';
 raise notice 'PASS variant rewards grant only the standalone variant, preserve already-owned bases, and never add parent cards on retries.';
end
$test$;
rollback;
