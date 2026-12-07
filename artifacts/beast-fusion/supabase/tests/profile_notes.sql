begin;
do $test$
declare a uuid:=gen_random_uuid();b uuid:=gen_random_uuid();ids uuid[];state jsonb;i integer;baseline bigint;parent text;
begin
 insert into auth.users(id,email,raw_user_meta_data) values(a,'favorite-a@test.invalid','{}'),(b,'favorite-b@test.invalid','{}');
 perform set_config('request.jwt.claim.sub',a::text,true);perform public.initialize_profile();
 perform set_config('request.jwt.claim.sub',b::text,true);perform public.initialize_profile();
 perform set_config('bf.golden_roll_suppressed','on',true);
 insert into public.cards(owner_id,name,element,power,category,description,copies,rarity)
 select a,'Favorite capacity test '||n,'Earth',0,'Animal','Temporary SQL fixture',1,'common'
 from generate_series(1,21)n;
 select array_agg(id order by created_at,id) into ids from public.cards
 where owner_id=a and name like 'Favorite capacity test %';
 perform set_config('request.jwt.claim.sub',a::text,true);
  assert auth.uid()=a,'Favorite test claim should match the card owner';
  assert cardinality(ids)=21,'Favorite test should have 21 generated card IDs';
  assert exists(select 1 from public.cards where id=ids[1] and owner_id=a and copies>0),
   'Favorite test fixture card should be owned with a positive copy count';
 baseline:=(public.bf_profile_notes_state()->>'coins_earned')::bigint;
 perform public.bf_credit_coins(a,'favorite-test-credit-1','care',10,'{}');
 perform public.bf_credit_coins(a,'favorite-test-credit-2','care',20,'{}');
 perform public.bf_credit_coins(a,'favorite-test-credit-2','care',20,'{}');
 perform public.bf_credit_coins(b,'favorite-other-credit','care',900,'{}');
 insert into public.bf_coin_events(user_id,event_key,kind,amount,details) values(a,'favorite-test-loss','crate',-5,'{}');
 assert(public.bf_profile_notes_state()->>'coins_earned')::bigint=baseline+30;
 for i in 1..20 loop perform public.bf_profile_favorite(ids[i],true);end loop;
 perform public.bf_profile_favorite(ids[1],true);
 assert jsonb_array_length(public.bf_profile_notes_state()->'favorite_ids')=20;
 begin perform public.bf_profile_favorite(ids[21],true);raise exception 'Twenty-first favorite accepted';
 exception when raise_exception then assert sqlerrm like 'Your 20 favorite slots%';end;
 begin perform public.bf_profile_favorite((select id from public.cards where owner_id=b limit 1),true);raise exception 'Unowned favorite accepted';
 exception when raise_exception then assert sqlerrm like 'Only owned cards%';end;
 perform public.bf_profile_favorite(ids[2],false);perform public.bf_profile_favorite(ids[21],true);
 assert public.bf_profile_notes_state()->'favorite_ids'->>1=ids[21]::text;
 perform public.bf_bible_favorite_verse(a,'GEN','Genesis',1,1,'In the beginning, God created the heavens and the earth.',true);
 state:=public.bf_profile_notes_state();
 assert jsonb_array_length(state->'favorite_verses')=1;
 assert state->'favorite_verses'->0->>'book_name'='Genesis';
 assert state->'favorite_verses'->0->>'text'='In the beginning, God created the heavens and the earth.';
 perform public.bf_bible_favorite_verse(a,'GEN','Genesis',1,1,'In the beginning, God created the heavens and the earth.',false);
 assert jsonb_array_length(public.bf_profile_notes_state()->'favorite_verses')=0;
 baseline:=(public.bf_profile_notes_state()->>'first_discoveries')::bigint;
 insert into public.bf_discoveries(kind,identity,name,element,power,rarity,founder_id,founder_username,discovered_at)
 values('fusion','favorite-fusion:'||a,'Favorite discovery','Earth',0,'common',a,'Old username',clock_timestamp()),
 ('mythical','favorite-mythical:'||a,'Favorite mythical','Air',0,'mythical',a,'Old username',clock_timestamp()),
 ('fusion','favorite-other:'||b,'Other discovery','Water',0,'common',b,'Other username',clock_timestamp());
 select 'animal:'||id into parent from public.bf_active_animal_catalog limit 1;
 insert into public.bf_card_variants(parent_identity,label,create_request,founder_id,founder_username,discovered_at)
 values(parent,'Favorite QA variant',gen_random_uuid(),a,'Old username',clock_timestamp());
 update public.profiles set username='FavoriteRenamed' where id=a;
 assert(public.bf_profile_notes_state()->>'first_discoveries')::bigint=baseline+3;
 assert not has_table_privilege('authenticated','public.bf_profile_favorites','INSERT');
 assert not has_table_privilege('authenticated','public.bf_profile_favorites','UPDATE');
 perform set_config('request.jwt.claim.sub',b::text,true);
 assert jsonb_array_length(public.bf_profile_notes_state()->'favorite_ids')=0;
 assert jsonb_array_length(public.bf_profile_notes_state()->'favorite_verses')=0;
 assert not has_function_privilege('authenticated','public.bf_bible_favorite_verse(uuid,text,text,integer,integer,text,boolean)','execute');
 assert has_function_privilege('service_role','public.bf_bible_favorite_verse(uuid,text,text,integer,integer,text,boolean)','execute');
 execute 'set local role authenticated';
 assert(select count(*)=0 from public.bf_profile_favorites);
 execute 'reset role';
 perform set_config('request.jwt.claim.sub',a::text,true);
 begin delete from public.cards where id=ids[1];raise exception 'Last-copy deletion accepted';
 exception when raise_exception then assert sqlerrm like 'Your last copy is protected%';end;
 assert jsonb_array_length(public.bf_profile_notes_state()->'favorite_ids')=20;
 perform public.bf_profile_favorite(ids[1],false);
 assert(select count(*)=21 from public.cards where id=any(ids));
 perform set_config('request.jwt.claim.sub','',true);
 begin perform public.bf_profile_notes_state();raise exception 'Anonymous read accepted';
 exception when raise_exception then assert sqlerrm like 'Sign in%';end;
 raise notice 'PASS 20-card favorite limit, verse favorite persistence/removal and account isolation, ownership, protected cards, positive coin totals and discovery credit.';
end $test$;
rollback;
