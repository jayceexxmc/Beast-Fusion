\if :{?animated_race_only}
\ir ranked_animated_concurrency.sql
\else
begin;
update public.bf_catalog_presentation set art_only=false;
do $test$
declare u uuid:=gen_random_uuid();ids uuid[];d uuid;m public.matches;mode text;i integer;cid uuid;
 triple public.cards;dual public.cards;state jsonb;result jsonb;req uuid;before_coins integer;v uuid;
 other uuid;mo date:='1960-01-04';
 r jsonb;room uuid;casual uuid;expected integer;arr integer[];voucher uuid;
begin
 insert into auth.users(id,email,raw_user_meta_data) values(u,'ranked-native@test.invalid','{"username":"RankedNative"}');
 perform set_config('request.jwt.claim.sub',u::text,true);perform public.initialize_profile();perform public.bf_care_tick();
 update public.bf_care_wallets set fusion_cells=10 where user_id=u;
 perform public.bf_credit_coins(u,'ranked-test','admin',1000,'{}');
 for i in 1..4 loop
  insert into public.cards(owner_id,name,element,power,category,rarity,copies)
  values(u,'Mythic Ingredient '||i,(array['Earth','Water','Air','Earth'])[i],i,'Animal','mythical',5) returning id into cid;
  ids:=array_append(ids,cid);
 end loop;
 insert into public.cards(owner_id,name,element,power,category,recipe)
 values(u,'Triple Test','Air',0,'Fusion',jsonb_build_object('parents',to_jsonb(ids[1:3]))) returning * into triple;
 assert triple.tertiary_element is not null and triple.rarity='mythical';
 insert into public.cards(owner_id,name,element,power,category,recipe)
 values(u,'Dual Test','Air',10,'Fusion',jsonb_build_object('parents',jsonb_build_array(ids[1],ids[2],ids[4]))) returning * into dual;
 assert dual.tertiary_element is null and dual.rarity='mythical' and dual.element='Earth' and dual.secondary_element='Water';
 update public.cards set copies=3 where id=triple.id;
 select array_agg(id) into ids from(select id from public.cards where owner_id=u and category='Animal' order by created_at limit 12)x;
 begin
  perform public.save_deck('Illegal triple',array[triple.id,triple.id,triple.id]||ids[1:9]);
  raise exception 'Three triples accepted';
 exception when raise_exception then assert sqlerrm like '%two triple%';end;
 d:=(public.save_deck('Two triples',array[triple.id,triple.id]||ids[1:10])).id;
 assert jsonb_array_length(public.bf_deck(u,d))=12;
 arr:=public.bf_score('[{"seat":0,"power":3,"element":"Earth","secondary_element":"Water","category":"Fusion","rarity":"mythical"},{"seat":1,"power":10,"element":"Air","category":"Animal","rarity":"common"}]',
 '{"ranked":true,"rank":"Range","powers":[2,3,4],"biomes":["Earth","Water"],"category":"Fusion"}');
 assert arr=array[5,0];
 assert public.bf_score('[{"seat":0,"power":10,"element":"Air"},{"seat":1,"power":10,"element":"Earth"}]','{"biome":"Air","rank":"Highest"}')=array[2,1];
 d:=(public.save_deck('Ranked matches',ids)).id;
 foreach mode in array array['1v1','2v2','battle-royale'] loop
  m:=public.bf_ranked_start(mode,'hard',d);
  assert m.ranked and jsonb_array_length(m.schedule)=6 and (m.schedule->0->>'ranked')::boolean;
  for i in 1..6 loop
   cid:=(m.deck_snapshot->'participants'->0->'deck'->(i-1)->>'id')::uuid;
   perform public.play_match_turn(m.id,cid,null,i);
   select * into m from public.matches where id=m.id;
  end loop;
  perform public.finish_match(m.id);perform public.finish_match(m.id);
  assert (select count(*) from public.bf_ranked_wins where user_id=u and match_id=m.id)=(select case when outcome='win' then 1 else 0 end from public.matches where id=m.id);
 end loop;
 -- Independent queues, ranked auto-bot start, native challenges and reward rows.
 r:=public.bf_online_action('quick_match',jsonb_build_object('mode','1v1','deck_id',d,'ranked',true));room:=(r->'room'->>'id')::uuid;
 assert(select ranked from public.bf_rooms where id=room);
 r:=public.bf_online_action('start_with_bots',jsonb_build_object('room_id',room));
 assert(select (schedule->0->>'ranked')::boolean from public.bf_rooms where id=room);
 foreach mode in array array['1v1','2v2','battle-royale'] loop
  if mode<>'1v1' then
   r:=public.bf_online_action('quick_match',jsonb_build_object('mode',mode,'deck_id',d,'ranked',true));
   room:=(r->'room'->>'id')::uuid;
   perform public.bf_online_action('start_with_bots',jsonb_build_object('room_id',room));
  end if;
  for i in 1..6 loop
   update public.bf_matches set deadline=clock_timestamp()-interval '1 second' where room_id=room;
   perform public.bf_worker_tick_before_ranked();
   if i<6 then
    update public.bf_matches set reveal_until=clock_timestamp()-interval '1 second' where room_id=room;
    perform public.bf_worker_tick_before_ranked();
   end if;
  end loop;
  assert(select gm.state='completed' from public.bf_matches gm where room_id=room);
  assert(select count(*)=1 from public.bf_rewards where match_id=(select id from public.bf_matches where room_id=room));
  expected:=(select case when outcome='win' then 1 else 0 end from public.bf_rewards where match_id=(select id from public.bf_matches where room_id=room));
  assert(select count(*)=expected from public.bf_ranked_wins where match_id=(select id from public.bf_matches where room_id=room));
  perform public.bf_reward((select id from public.bf_matches where room_id=room));
  assert(select count(*)=1 from public.bf_rewards where match_id=(select id from public.bf_matches where room_id=room));
 end loop;
 -- Trusted fixtures exercise milestones; the isolated closed week has no real players.
 insert into public.bf_ranked_wins select u,'solo',gen_random_uuid(),clock_timestamp() from generate_series(1,150);
 state:=public.bf_ranked_state();assert state->>'league'='Eternal' and (state->>'wins')::int>=150;
 i:=(state->'inventory'->>'mythic_plus')::int;
 assert i=5;assert(public.bf_ranked_state()->'inventory'->>'mythic_plus')::int=i;
 assert (state->'mythic_plus_offer'->'odds'->4->>'percentage')::numeric=23;
 select balance into before_coins from public.bf_wallets where user_id=u;
 req:=gen_random_uuid();result:=public.bf_ranked_action('open_mythic_plus',jsonb_build_object('request_id',req));
 assert jsonb_array_length(result->'openings')=1;
 assert(select balance=before_coins from public.bf_wallets where user_id=u);
 result:=public.bf_ranked_action('open_mythic_plus',jsonb_build_object('request_id',req));
 assert(result->>'already_applied')::boolean;
 insert into public.bf_ranked_weeks
 select distinct public.bf_ranked_week_start(completed_at),clock_timestamp(),'[]'::jsonb
 from public.bf_ranked_wins where completed_at<public.bf_ranked_week_start(clock_timestamp())::timestamp at time zone 'UTC'
 on conflict do nothing;
 update public.bf_ranked_weekly_schedule set first_week=mo;
 insert into public.bf_ranked_wins select u,'online',gen_random_uuid(),mo+interval '1 day' from generate_series(1,10);
 for i in 2..105 loop
  other:=gen_random_uuid();
  insert into auth.users(id,email,raw_user_meta_data) values(other,'ranked-'||i||'@test.invalid','{}');
  update public.profiles set username='RankedOther'||i where id=other;
  insert into public.bf_ranked_wins select other,'solo',gen_random_uuid(),mo+interval '2 days' from generate_series(1,case when i<=5 then 7-i else 1 end);
 end loop;
 assert public.bf_ranked_settle()>=1;
 assert jsonb_array_length((select results from public.bf_ranked_weeks where week_start=mo))=100;
 assert not exists(select 1 from public.bf_crate_variant_pool p join public.bf_card_variants cv on cv.id=p.id where cv.ranked_prize);
 assert(select (results->0->>'coins')::int=100000 and (results->1->>'coins')::int=50000 and (results->2->>'coins')::int=25000 and (results->3->>'coins')::int=15000 and (results->4->>'coins')::int=10000 from public.bf_ranked_weeks where week_start=mo);
 assert(select balance=before_coins+100000 from public.bf_wallets where user_id=u);
 assert(select unique_crates=10 from public.bf_ranked_inventory where user_id=u);
 assert public.bf_ranked_settle()=0;
 assert(select balance=before_coins+100000 from public.bf_wallets where user_id=u);
 -- This case deliberately tests token fallback, independently of ordinary
 -- variants an admin may have added since the previous test run.
 update public.bf_card_variants set active=false where not ranked_prize;
 req:=gen_random_uuid();result:=public.bf_ranked_action('open_unique',jsonb_build_object('request_id',req));
 assert(result->'reward'->>'variant_token')::boolean;
 assert result->'reward'->'fusion'->>'rarity'='mythical' and result->'reward'->'fusion'->>'tertiary_element' is not null;
 perform public.bf_ranked_action('open_unique',jsonb_build_object('request_id',req));
 assert(select unique_crates=9 and variant_tokens=1 from public.bf_ranked_inventory where user_id=u);
 assert result->'reward'->>'effect' is null;
 perform public.bf_ranked_action('set_effect',jsonb_build_object('request_id',gen_random_uuid(),'key',(select effect_key from public.bf_ranked_effect_ownership where user_id=u limit 1)));
 assert(select username_effect is not null from public.profiles where id=u);
 begin perform public.bf_ranked_action('redeem_variant_token',jsonb_build_object('request_id',gen_random_uuid()));raise exception 'Empty token redeemed';
 exception when raise_exception then assert sqlerrm like 'No eligible undiscovered%';end;
 insert into public.bf_card_variants(parent_identity,label,create_request)
 select 'animal:'||id,'Token Test',gen_random_uuid() from public.bf_animal_catalog limit 1 returning id into v;
 result:=public.bf_ranked_action('redeem_variant_token',jsonb_build_object('request_id',gen_random_uuid()));
 assert result->'reward'->'variant'->>'id'=v::text;
 assert(select variant_tokens=0 from public.bf_ranked_inventory where user_id=u);
 update public.bf_ranked_inventory set variant_tokens=1 where user_id=u;
 assert(select variant_tokens=1 from public.bf_ranked_inventory where user_id=u);
 select id into voucher from public.bf_ranked_custom_requests where user_id=u and month=mo;
 perform public.bf_ranked_action('submit_custom',jsonb_build_object('request_id',gen_random_uuid(),'id',voucher,'name','Clockwork Library','description','A friendly PG magical library, not an animal.','power',0,'element','Earth','complex_ability_id','herd'));
 assert(select status='pending' from public.bf_ranked_custom_requests where id=voucher);
  begin perform public.bf_ranked_admin_requests();raise exception 'Non-admin read the custom-card review queue';
  exception when raise_exception then assert sqlerrm like '%Administrator access required%';end;
 begin perform public.bf_ranked_custom_review(voucher,true,'PG');raise exception 'Non-admin approved a prize';
 exception when raise_exception then assert sqlerrm like 'Administrator%';end;
 insert into public.bf_admin_users(user_id) values(u);
 perform public.bf_ranked_custom_review(voucher,true,'Approved PG concept');perform public.bf_ranked_custom_review(voucher,true,'Retry');
 assert(select status='approved' and card_id is not null from public.bf_ranked_custom_requests where id=voucher);
 assert(select count(*)=1 from public.cards where owner_id=u and name='Clockwork Library');
  assert(select count(*)=1 from public.bf_inbox_recipients r join public.bf_inbox_messages m on m.id=r.message_id
    where r.user_id=u and m.title='Custom card approved' and m.request_payload->>'request_id'=voucher::text);
 execute 'set local role authenticated';
 update public.cards set name='Triple art-safe edit' where id=triple.id;
 assert(select tertiary_element is not null and rarity='mythical' from public.cards where id=triple.id);
 begin update public.cards set rarity='mythical' where id=ids[1];raise exception 'Client forged rarity';
 exception when insufficient_privilege then null;when raise_exception then assert sqlerrm like 'Recipes,%';end;
 execute 'reset role';
 assert not has_function_privilege('authenticated','public.bf_ranked_settle()','EXECUTE');
 assert not has_table_privilege('authenticated','public.bf_ranked_wins','INSERT');
 assert not has_table_privilege('authenticated','public.bf_ranked_inventory','UPDATE');
 raise notice 'PASS: ranked scoring/casual ties, triple fusion and deck limit, six-turn modes and one-time wins, ranked bot queues, Eternal milestones, free Mythic+ 23 percent, top100 weekly UTC payouts once, Unique loot/tokens without effects, champion effect and PG proposal.';
end $test$;
rollback;
\endif
