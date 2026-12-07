-- Disposable local PostgreSQL only. Test clock fixtures, never client clocks.
begin;
create or replace function public.bf_random_int(p_limit integer) returns integer
language sql set search_path=public,pg_temp as $$
 select mod(coalesce(nullif(current_setting('bf.test_bible_roll',true),''),'0')::integer,p_limit)
$$;
do $test$
declare u uuid:='b1b1e000-0000-0000-0000-000000000001';v uuid:='b1b1e000-0000-0000-0000-000000000002';
 s uuid:=gen_random_uuid();other uuid:=gen_random_uuid();req uuid;r jsonb;baseline integer;i integer;mythic_id uuid;
begin
 insert into auth.users(id,email,raw_user_meta_data) values(u,'bible-one@game.test','{"username":"BibleTestOne"}'),(v,'bible-two@game.test','{"username":"BibleTestTwo"}');
 update public.bf_catalog_presentation set art_only=false;
 insert into public.bf_animal_catalog(name,element,power,rarity,species,art_seed)
  values('Bible fixture air animal','Air',0,'mythical','bird',801),
  ('Bible fixture air animal two','Air',1,'mythical','bird',804),
  ('Bible fixture air animal three','Air',2,'mythical','bird',805),
  ('Bible fixture earth animal','Earth',5,'mythical','mammal',802),
  ('Bible fixture water animal','Water',10,'mythical','fish',803);
 r:=public.bf_bible_state(u,s);
 assert(r->>'seconds')::integer=0 and(r->>'claims_until_crate')::integer=6;
 -- A heartbeat without a successfully loaded passage earns nothing.
 perform public.bf_bible_heartbeat(u,s,true,true,true);
 update public.bf_bible_progress set last_heartbeat_at=clock_timestamp()-interval '15 seconds',was_active=true where user_id=u;
 r:=public.bf_bible_heartbeat(u,s,true,true,true);assert(r->>'seconds')::integer=0;
 perform public.bf_bible_loaded(u,s,'JOH',3);
 assert public.bf_bible_state(u,s)->>'book_id'='JOH';
 perform public.bf_bible_heartbeat(u,s,true,true,true);
 update public.bf_bible_progress set last_heartbeat_at=clock_timestamp()-interval '15 seconds' where user_id=u;
 r:=public.bf_bible_heartbeat(u,s,true,true,true);assert(r->>'seconds')::integer=15;
 perform public.bf_bible_loaded(u,other,'GEN',1);
 update public.bf_bible_progress set last_heartbeat_at=clock_timestamp()-interval '15 seconds' where user_id=u;
 r:=public.bf_bible_heartbeat(u,other,true,true,true);
 assert(r->>'active_elsewhere')::boolean;assert(r->>'seconds')::integer=15;
 -- Offline gaps, hidden and idle flags do not credit an interval.
 update public.bf_bible_progress set last_heartbeat_at=clock_timestamp()-interval '1 hour',lease_until=clock_timestamp()+interval '40 seconds' where user_id=u;
 r:=public.bf_bible_heartbeat(u,s,true,true,true);assert(r->>'seconds')::integer=15;
 update public.bf_bible_progress set last_heartbeat_at=clock_timestamp()-interval '15 seconds' where user_id=u;
 r:=public.bf_bible_heartbeat(u,s,false,true,true);assert(r->>'seconds')::integer=15;
 r:=public.bf_bible_heartbeat(u,s,true,true,false);assert(r->>'seconds')::integer=15;
 update public.bf_bible_progress set seconds=599 where user_id=u;
 begin perform public.bf_bible_claim(u,gen_random_uuid());raise exception '599 seconds incorrectly claimed';
 exception when raise_exception then assert sqlerrm like 'Complete 10 eligible%';end;
 perform public.bf_bible_heartbeat(u,s,true,true,true);
 update public.bf_bible_progress set last_heartbeat_at=clock_timestamp()-interval '15 seconds' where user_id=u;
 r:=public.bf_bible_heartbeat(u,s,true,true,true);assert(r->>'seconds')::integer=600;
 update public.bf_bible_progress set last_heartbeat_at=clock_timestamp()-interval '15 seconds' where user_id=u;
 r:=public.bf_bible_heartbeat(u,s,true,true,true);assert(r->>'seconds')::integer=600;
 select total_xp into baseline from public.profiles where id=u;
 req:=gen_random_uuid();r:=public.bf_bible_claim(u,req);
 assert(r->>'coins')::integer=100 and(r->>'account_xp')::integer=100;
 assert public.bf_bible_claim(u,req)=r;
 assert(select successful_claims=1 and seconds=0 from public.bf_bible_progress where user_id=u);
 assert(select count(*)=1 from public.bf_coin_events where user_id=u and kind='bible');
 begin perform public.bf_bible_claim(u,gen_random_uuid());raise exception 'Duplicate reward claimed';
 exception when raise_exception then assert sqlerrm like 'Complete 10 eligible%';end;
 for i in 2..12 loop
  update public.bf_bible_progress set seconds=600 where user_id=u;
  r:=public.bf_bible_claim(u,gen_random_uuid());
  assert(r->>'crate_awarded')::boolean=(mod(i,6)=0);
 end loop;
 assert(select sealed_crates=2 and successful_claims=12 from public.bf_bible_progress where user_id=u);
 assert(select total_xp=baseline+1200 and level=public.level_for_xp(total_xp) and matches_played=0 and wins=0 from public.profiles where id=u);
 assert(select count(*)=12 and sum(amount)=1200 from public.bf_coin_events where user_id=u and kind='bible');
 -- Every open grants exactly one outcome; requests are idempotent.
 perform set_config('bf.test_bible_roll','2',true);
 req:=gen_random_uuid();r:=public.bf_bible_open_crate(u,req);
 assert r->>'outcome'='variant_token' and (r->>'variant_tokens')::integer=10;assert public.bf_bible_open_crate(u,req)=r;
 assert(select variant_tokens=10 from public.bf_ranked_inventory where user_id=u);
 perform set_config('bf.test_bible_roll','1',true);
 req:=gen_random_uuid();r:=public.bf_bible_open_crate(u,req);
  assert r->>'outcome'='coins' and(r->>'coins')::integer=3000;
 assert public.bf_bible_open_crate(u,req)=r;
 assert(select count(*)=1 from public.bf_coin_events where user_id=u and event_key='blessed-crate:'||req);
 update public.bf_bible_progress set sealed_crates=1,pending_outcome=0 where user_id=u;
 perform set_config('bf.test_bible_roll','20',true);
 req:=gen_random_uuid();r:=public.bf_bible_open_crate(u,req);
  assert r->>'outcome'='triple_fusion',r::text;mythic_id:=(r->'card'->>'id')::uuid;
  assert(select owner_id=u and category='Fusion' and rarity='mythical' and power between 0 and 10
   and secondary_element is not null and tertiary_element is not null
   and recipe->>'reward'='mythic_triad' from public.cards where cards.id=mythic_id);
 assert public.bf_bible_open_crate(u,req)=r;
  -- A second forced fusion roll creates one different undiscovered recipe.
 update public.bf_bible_progress set sealed_crates=1,pending_outcome=0 where user_id=u;
 perform set_config('bf.test_bible_roll','0',true);
 req:=gen_random_uuid();r:=public.bf_bible_open_crate(u,req);
  assert r->>'outcome'='triple_fusion' and (r->'card'->>'id')::uuid<>mythic_id,r::text;
  mythic_id:=(r->'card'->>'id')::uuid;
 assert public.bf_bible_open_crate(u,req)=r;
  -- Empty three-Mythic recipe pools reserve the selected outcome without rerolling.
 update public.bf_bible_progress set sealed_crates=1,pending_outcome=0 where user_id=u;
 update public.bf_animal_catalog set rarity='epic' where rarity='mythical';
 r:=public.bf_bible_open_crate(u,gen_random_uuid());assert r->>'outcome'='unavailable';
 assert(select sealed_crates=1 and pending_outcome=0 from public.bf_bible_progress where user_id=u);
 perform set_config('bf.test_bible_roll','1',true);
 r:=public.bf_bible_open_crate(u,gen_random_uuid());assert r->>'outcome'='unavailable';
 assert(select count(*)=4 from public.bf_blessed_openings where user_id=u);
  update public.bf_animal_catalog set rarity='mythical'
   where name in('Bible fixture air animal','Bible fixture air animal two','Bible fixture air animal three',
    'Bible fixture earth animal','Bible fixture water animal');
 req:=gen_random_uuid();r:=public.bf_bible_open_crate(u,req);
  assert r->>'outcome'='triple_fusion' and(r->>'sealed_crates')::integer=0;
 assert public.bf_bible_open_crate(u,req)=r;
 assert(select count(*)=5 from public.bf_blessed_openings where user_id=u);
 assert(select pending_outcome is null and sealed_crates=0 from public.bf_bible_progress where user_id=u);
 -- Cross-account state, private tables and mutation functions stay isolated.
 assert(public.bf_bible_state(v,other)->>'sealed_crates')::integer=0;
 assert not has_table_privilege('authenticated','public.bf_bible_progress','UPDATE');
 assert not has_table_privilege('authenticated','public.bf_bible_claims','SELECT');
 assert not has_function_privilege('authenticated','public.bf_bible_claim(uuid,uuid)','EXECUTE');
 assert not has_function_privilege('authenticated','public.bf_blessed_mythic_card(uuid)','EXECUTE');
 assert not has_function_privilege('service_role','public.bf_blessed_mythic_card(uuid)','EXECUTE');
 assert not has_function_privilege('anon','public.bf_bible_heartbeat(uuid,uuid,boolean,boolean,boolean)','EXECUTE');
 assert has_function_privilege('service_role','public.bf_bible_claim(uuid,uuid)','EXECUTE');
 assert(select bool_and(relrowsecurity) from pg_class where oid in('public.bf_bible_progress'::regclass,'public.bf_bible_readers'::regclass,'public.bf_bible_claims'::regclass,'public.bf_blessed_openings'::regclass));
 raise notice 'PASS Bible loaded-text gating, saved position, wall-clock lease, hidden/idle/offline pauses, 599/600 cap, duplicate claims, 6/12 crate milestones, XP/coin ledger, all 3 outcomes, reserved empty pool and later availability, duplicate opens and service-only/RLS isolation.';
end $test$;
rollback;
