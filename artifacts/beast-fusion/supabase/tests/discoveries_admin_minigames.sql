\set ON_ERROR_STOP on
begin;
do $$
declare a uuid:='00000000-0000-0000-0000-00000000000a'; b uuid:='00000000-0000-0000-0000-00000000000b';
  ids uuid[]; f public.cards; g public.cards; cat public.bf_animal_catalog; d public.decks; m public.matches;
  room uuid; x jsonb; key text; original_power integer; denied boolean; i integer; old_balance bigint;
begin
  assert current_database()='beast_fusion_test','The regression must use its disposable local database';
  perform set_config('bf.golden_roll_suppressed','on',true);
  insert into auth.users(id,email,raw_user_meta_data) values(a,'founder@test.invalid','{"username":"FirstFinder"}'),(b,'later@test.invalid','{"username":"LaterFinder"}');
  insert into public.bf_care_wallets(user_id,fusion_cells) values(a,1),(b,1);
  update public.cards set copies=2 where owner_id in(a,b) and name in('Gale Owl','Reef Turtle');
  perform set_config('request.jwt.claim.sub',a::text,true);
   select array_agg(id order by discovery_identity) into ids from public.cards
     where owner_id=a and name in('Gale Owl','Reef Turtle') and standalone_variant_id is null
       and not is_golden and not is_monochrome;
   assert cardinality(ids)=2,'Fusion fixture must use two standard, non-variant ingredients';
  insert into public.cards(owner_id,name,element,power,category,recipe,image_path)
    values(a,'Founders Creature','Air',0,'Fusion',jsonb_build_object('parents',ids),'private/never-share.png') returning * into f;
   select array_agg(id order by discovery_identity desc) into ids from public.cards
     where owner_id=b and name in('Gale Owl','Reef Turtle') and standalone_variant_id is null
       and not is_golden and not is_monochrome;
   assert cardinality(ids)=2,'Second fusion fixture must use two standard, non-variant ingredients';
   perform set_config('request.jwt.claim.sub',b::text,true);
   insert into public.cards(owner_id,name,element,power,category,recipe,fusion_duplicate_confirmed)
     values(b,'Different Title','Water',10,'Fusion',jsonb_build_object('parents',ids),true) returning * into g;
   perform set_config('request.jwt.claim.sub',a::text,true);
   assert f.discovery_identity=g.discovery_identity,'Equivalent recipes share one identity';
   assert (select count(*) from public.bf_discoveries where kind='fusion' and identity=f.discovery_identity)=1,'One discovery row records the first recipe';
   assert (select founder_id=a from public.bf_discoveries where kind='fusion' and identity=f.discovery_identity),'The first discoverer remains the founder';
  x:=public.bf_bestiary('fusion','Founders Creature',null,null,0);
   assert x->'entries'->0->>'fusion_founder_username'='FirstFinder','The Bestiary shows the original founder';
   assert position('private/never-share' in x::text)=0 and position(a::text in x::text)=0,'Private card art and user IDs stay hidden';
  update public.cards set name='Renamed privately',power=6 where id=f.id;
   assert (select founder_id=a from public.bf_discoveries where kind='fusion' and identity=f.discovery_identity),'Renaming a card does not change its discovery founder';
  select * into cat from public.bf_animal_catalog where rarity='mythical' limit 1;
  if cat.id is null then
    insert into public.bf_animal_catalog(name,element,power,rarity,species,art_seed)
     values('Discoveries Mythic '||substr(gen_random_uuid()::text,1,8),'Air',1,'mythical','bird',91001)
    returning * into cat;
  end if;
  insert into public.cards(owner_id,name,element,power,category,rarity,source_catalog_id)
    values(a,cat.name,cat.element,cat.power,'Animal','mythical',cat.id);
  insert into public.cards(owner_id,name,element,power,category,rarity,source_catalog_id)
    values(b,cat.name,cat.element,cat.power,'Animal','mythical',cat.id);
   assert (select founder_id=a from public.bf_discoveries where kind='mythical' and animal_id=cat.id),'The first Mythic owner remains the founder';
   assert not public.bf_is_admin(),'A regular account is not an administrator';
  denied:=false;
  begin perform public.bf_admin_action('rename',jsonb_build_object('identity','starter:Moss Bear','name','Hacked')); exception when others then denied:=true; end;
    assert denied,'Non-admin catalog changes are rejected';
   perform public.bf_admin_grant(a); assert public.bf_is_admin(),'The fixture admin grant succeeds';
   x:=public.bf_admin_catalog('animal','',0); assert jsonb_array_length(x->'entries')=40,'Admin catalog returns its page size';
  x:=public.bf_admin_action('create_animal','{"name":"Test Custom Whale","element":"Water","power":0,"rarity":"mythical"}');
   assert (select power=0 from public.bf_animal_catalog where id=(x->>'id')::uuid),'Admin-created animal preserves zero Power';
  key:='starter:Moss Bear';
  select power into original_power from public.cards where owner_id=b and discovery_identity=key;
   select array_agg(id order by id) into ids from (
     select id from (
       select id,row_number() over(partition by power order by id) as power_copy
       from public.cards where owner_id=b
     ) ranked where power_copy<=2
     order by id limit 12
   ) t;
  perform set_config('request.jwt.claim.sub',b::text,true);
  d:=public.save_deck('Snapshot test',ids,null); m:=public.start_match('1v1','normal',d.id);
  perform set_config('request.jwt.claim.sub',a::text,true);
  perform public.bf_admin_action('rename',jsonb_build_object('identity',key,'name','Global Moss Bear'));
  insert into storage.objects(id,bucket_id,name,metadata) values(gen_random_uuid(),'catalog-art','catalog/test.png','{"mimetype":"image/png","size":636}');
  perform public.bf_admin_action('set_art',jsonb_build_object('identity',key,'image_path','catalog/test.png'));
   assert (select bool_and(shared_name='Global Moss Bear' and shared_image_path='catalog/test.png') from public.cards where discovery_identity=key),'Global name and art propagate to owned cards';
   assert (select power=original_power from public.cards where owner_id=b and discovery_identity=key),'Global art changes do not replace private Power';
   assert (select deck_snapshot=m.deck_snapshot from public.matches where id=m.id),'Existing match snapshots remain unchanged';
   assert not has_column_privilege('authenticated','public.cards','shared_name','UPDATE'),'Players cannot edit global presentation fields';
   assert not has_column_privilege('authenticated','public.cards','discovery_identity','INSERT'),'Players cannot forge discovery identity';
   assert not has_function_privilege('authenticated','public.bf_admin_grant(uuid)','EXECUTE'),'Players cannot grant themselves admin';
   assert not has_table_privilege('authenticated','public.bf_discoveries','INSERT'),'Players cannot write discovery records directly';
   for i in 1..5 loop assert public.bf_admin_login_attempt(a),'Admin login attempts remain available'; end loop;
   assert not public.bf_admin_login_attempt(a),'Admin login attempts are rate limited';
  perform public.bf_credit_coins(a,'fixture:mini','match',300,'{}');
  old_balance:=(select balance from public.bf_wallets where user_id=a);
  room:=public.bf_mini_lobby('create','{"game":"blackjack","capacity":2}');
  denied:=false;
   begin perform public.bf_mini_lobby('ready',jsonb_build_object('room_id',room,'bet',1001)); exception when others then denied:=true; end;
   assert denied,'Blackjack rejects a wager above the seat limit';
  perform public.bf_mini_lobby('ready',jsonb_build_object('room_id',room,'bet',100));
  perform public.bf_mini_lobby('fill_bots',jsonb_build_object('room_id',room));
  perform public.bf_mini_lobby('start',jsonb_build_object('room_id',room));
   assert (select reward_version=4 from public.bf_mini_rooms where id=room),'New blackjack rooms use the two-times reward version';
   assert (select balance=old_balance-100 from public.bf_wallets where user_id=a),'Ready debits the stake once';
  x:=public.bf_mini_load(room,a,null);
   assert public.bf_mini_commit(room,(x->'room'->>'version')::integer,'{"game":"blackjack","results":[{"seat":0,"outcome":"win","coins":999999},{"seat":1,"outcome":"loss","coins":999999}]}',a,gen_random_uuid()),'The first minigame settlement succeeds';
   assert (select balance=old_balance+100 from public.bf_wallets where user_id=a),'New rooms pay a two-times gross return';
   assert not public.bf_mini_commit(room,(x->'room'->>'version')::integer,'{"game":"blackjack","results":[]}',null,null),'A finished room cannot settle twice';
   assert (select count(*) from public.bf_coin_events where user_id=a and event_key='mini-result:'||room)=1,'Settlement creates one reward event';
  old_balance:=(select balance from public.bf_wallets where user_id=a);
  room:=public.bf_mini_lobby('create','{"game":"blackjack","capacity":2}');
  update public.bf_mini_rooms set reward_version=3 where id=room;
  perform public.bf_mini_lobby('ready',jsonb_build_object('room_id',room,'bet',100));
  perform public.bf_mini_lobby('fill_bots',jsonb_build_object('room_id',room));
  perform public.bf_mini_lobby('start',jsonb_build_object('room_id',room));
  x:=public.bf_mini_load(room,a,null);
   assert public.bf_mini_commit(room,(x->'room'->>'version')::integer,'{"game":"blackjack","results":[{"seat":0,"outcome":"win","coins":999999},{"seat":1,"outcome":"loss","coins":999999}]}',a,gen_random_uuid()),'Legacy room settlement succeeds';
   assert (select balance=old_balance+200 from public.bf_wallets where user_id=a),'Legacy rooms retain three-times gross returns';
  assert not has_function_privilege('authenticated','public.bf_mini_load(uuid,uuid,uuid)','EXECUTE');
  assert not has_function_privilege('authenticated','public.bf_mini_commit(uuid,integer,jsonb,uuid,uuid)','EXECUTE');
  assert not has_table_privilege('authenticated','public.bf_mini_rooms','SELECT');
  raise notice 'PASS: shared recipe founders, first Mythical, private-art isolation, protected admin roles, global names/art, immutable snapshots/Power, bet cap, new 2x Blackjack return, legacy 3x rooms, CAS and exactly-once rewards.';
end $$;
rollback;
