\set ON_ERROR_STOP on
begin;
do $$begin if current_database()<>'beast_fusion_test' then raise exception 'Disposable test DB required';end if;end $$;

do $test$
declare u uuid:=gen_random_uuid(); other_user uuid:=gen_random_uuid();
 req uuid; legacy uuid:=gen_random_uuid(); r jsonb; again jsonb; before_coins bigint; before_tokens integer;
 card_count integer; discovery_count integer; failed boolean; ids text[]; first_page text[]; a jsonb; b jsonb;
 pet uuid; template uuid; room uuid; parent text; threshold integer; starting_xp integer; i integer; stamp timestamptz;
begin
 update public.bf_catalog_presentation set art_only=false;
 insert into auth.users(id,email,raw_user_meta_data)
 select x,x||'@fulfillment.test',jsonb_build_object('username','Fulfillment'||left(x::text,8))
 from unnest(array[u,other_user]) x;
 perform set_config('request.jwt.claim.sub',u::text,true);
 perform public.initialize_profile();
 insert into public.bf_admin_users(user_id) values(u);

 -- Real fusion generation, with multiple undiscovered Mythic combinations.
 update public.bf_animal_catalog set rarity='common' where rarity='mythical';
 update public.bf_shared_defaults set rarity='common' where rarity='mythical';
 select array_agg(id::text) into ids from (
   select id,row_number() over(partition by element order by id) n
   from public.bf_animal_catalog where element in ('Air','Earth','Water')
 ) x where n<=2;
 assert cardinality(ids)=6;
 update public.bf_animal_catalog set rarity='mythical' where id::text=any(ids);
 insert into public.bf_shared_defaults(identity,rarity,retired)
 select 'animal:'||x,'mythical',false from unnest(ids) x
 on conflict(identity) do update set rarity='mythical',retired=false;
 perform public.bf_bible_state(u,gen_random_uuid());
 update public.bf_bible_progress set sealed_crates=3,pending_outcome=2 where user_id=u;
 select coalesce((select balance from public.bf_wallets where user_id=u),0) into before_coins;
 select coalesce((select variant_tokens from public.bf_ranked_inventory where user_id=u),0) into before_tokens;
 for i in 1..2 loop
   req:=gen_random_uuid();
   r:=public.bf_bible_open_crate(u,req);
   assert r->>'outcome'='all_rewards',r::text;
   assert (r->>'coins')::integer=10000 and (r->>'variant_tokens')::integer=10;
   assert (r->>'sealed_crates')::integer=3-i;
   assert exists(select 1 from public.cards where id=(r#>>'{card,id}')::uuid
     and owner_id=u and category='Fusion' and rarity='mythical'
     and element='Air' and secondary_element='Earth' and tertiary_element='Water');
   assert public.bf_bible_open_crate(u,req)=r,'Same receipt is replayed, not rerolled';
   assert (select balance=before_coins+10000*i from public.bf_wallets where user_id=u),
     format('Expected %s coins, got %s',before_coins+10000*i,
       (select balance from public.bf_wallets where user_id=u));
   assert (select variant_tokens=before_tokens+10*i from public.bf_ranked_inventory where user_id=u),
     format('Expected %s tokens, got %s on crate %s',before_tokens+10*i,
       (select variant_tokens from public.bf_ranked_inventory where user_id=u),i);
 end loop;
 -- Historical single-outcome receipts must never acquire new extra rewards.
 insert into public.bf_blessed_openings(user_id,request_id,receipt)
 values(u,legacy,jsonb_build_object('request_id',legacy,'outcome','coins','coins',3000,'sealed_crates',1));
 r:=public.bf_bible_open_crate(u,legacy);
 assert r->>'outcome'='coins' and not (r?'variant_tokens');
 assert (select variant_tokens=before_tokens+20 from public.bf_ranked_inventory where user_id=u);

 -- No eligible fusion means NO partial grants and NO consumed crate.
 update public.bf_animal_catalog set rarity='common' where rarity='mythical';
 update public.bf_shared_defaults set rarity='common' where rarity='mythical';
 req:=gen_random_uuid();r:=public.bf_bible_open_crate(u,req);
 assert r->>'outcome'='unavailable' and (r->>'sealed_crates')::integer=1;
 assert not exists(select 1 from public.bf_blessed_openings where user_id=u and request_id=req);
 assert (select balance=before_coins+20000 from public.bf_wallets where user_id=u);
 assert (select variant_tokens=before_tokens+20 from public.bf_ranked_inventory where user_id=u);
 update public.bf_animal_catalog set rarity='mythical' where id::text=any(ids);
 update public.bf_shared_defaults set rarity='mythical' where identity=any(
   select 'animal:'||x from unnest(ids) x);
 r:=public.bf_bible_open_crate(u,req);
 assert r->>'outcome'='all_rewards' and (r->>'sealed_crates')::integer=0;
 assert public.bf_bible_open_crate(u,req)=r,'Replay works even with no unopened crates left';
 assert (select balance=before_coins+30000 from public.bf_wallets where user_id=u);
 assert (select variant_tokens=before_tokens+30 from public.bf_ranked_inventory where user_id=u);

 -- A failure after fusion creation and coin credit must roll back ALL rewards.
 update public.bf_bible_progress set sealed_crates=1 where user_id=u;
 select count(*) into card_count from public.cards where owner_id=u;
 select count(*) into discovery_count from public.bf_discoveries;
 execute $ddl$create function pg_temp.reject_tokens() returns trigger language plpgsql as
   'begin raise exception ''Injected inventory failure'' using errcode=''23514''; end'$ddl$;
 execute 'create trigger fulfillment_reject_tokens before update on public.bf_ranked_inventory for each row execute function pg_temp.reject_tokens()';
 req:=gen_random_uuid(); failed:=false;
 begin perform public.bf_bible_open_crate(u,req);exception when check_violation then failed:=true;end;
 assert failed;
 execute 'drop trigger fulfillment_reject_tokens on public.bf_ranked_inventory';
 assert (select count(*)=card_count from public.cards where owner_id=u);
 assert (select count(*)=discovery_count from public.bf_discoveries);
 assert (select sealed_crates=1 from public.bf_bible_progress where user_id=u);
 assert (select balance=before_coins+30000 from public.bf_wallets where user_id=u);
 assert not exists(select 1 from public.bf_blessed_openings where user_id=u and request_id=req);
 r:=public.bf_bible_open_crate(u,req);
 assert r->>'outcome'='all_rewards';

 -- Full-catalog randomized selection, beyond the first alphabetical page.
 select array_agg(identity) into first_page from (
   select 'animal:'||c.id::text identity from public.bf_animal_catalog c
   left join public.bf_shared_defaults s on s.identity='animal:'||c.id::text
   where not coalesce(s.retired,false) and nullif(s.image_path,'') is null
   order by coalesce(s.name,c.name),c.id limit 40
 ) x;
 a:=public.bf_admin_commons_art_random_batch('',20,first_page);
 assert jsonb_array_length(a->'entries')=20,'Random sampling reaches beyond the current page';
 assert not exists(select 1 from jsonb_array_elements(a->'entries') e where e->>'identity'=any(first_page));
 assert (select count(distinct e->>'identity')=20 from jsonb_array_elements(a->'entries') e);
 assert not exists(select 1 from jsonb_array_elements(a->'entries') e
   join public.bf_shared_defaults s on s.identity=e->>'identity'
   where s.retired or nullif(s.image_path,'') is not null);
 b:=public.bf_admin_commons_art_random_batch('',20,first_page);
 assert a->'entries'<>b->'entries','Successive searches randomize their selection and order';
 b:=public.bf_admin_commons_art_random_batch(a#>>'{entries,0,identity}',5,'{}');
 assert jsonb_array_length(b->'entries')=1;
 assert b#>>'{entries,0,identity}'=a#>>'{entries,0,identity}','Exact identity search is honored';
 failed:=false;begin perform public.bf_admin_commons_art_random_batch('',21,'{}');exception when others then failed:=true;end;assert failed;
 perform set_config('request.jwt.claim.sub',other_user::text,true);
 failed:=false;begin perform public.bf_admin_commons_art_random_batch('',5,'{}');exception when others then failed:=true;end;
 assert failed,'Ordinary players cannot use the admin-only RPC';
 assert not has_function_privilege('anon','public.bf_admin_commons_art_random_batch(text,integer,text[])','execute');
 assert not has_function_privilege('authenticated','public.bf_bible_open_crate(uuid,uuid)','execute');
 perform set_config('request.jwt.claim.sub',u::text,true);

 -- Real raid create -> hourly defeat -> claim, crossing and already above the threshold.
 select id into pet from public.cards where owner_id=u and category='Animal' limit 1;
 insert into public.bf_companions(card_id,user_id,level,xp) values(pet,u,3,0);
 threshold:=public.bf_care_xp_needed(3);
 insert into storage.objects(bucket_id,name,owner_id,metadata)
 values('catalog-art','raid/fulfillment.png',u::text,'{"mimetype":"image/png","size":512}');
 for i in 1..2 loop
   select 'animal:'||id into parent from public.bf_animal_catalog order by id offset i limit 1;
   r:=public.bf_admin_room_raid_save(jsonb_build_object('request_id',gen_random_uuid(),'name','Uncapped XP test '||i,
     'base_hp',10000,'available',true,'parent_identity',parent,'variant_label','Uncapped '||i,
     'variant_image_path','raid/fulfillment.png','boosted_elements','["Air"]'::jsonb,
     'injury_odds','{"fatigued":0,"injured":0,"wounded":0}'::jsonb,
     'rewards','{"coins":10,"cells":0,"account_xp":0,"pet_xp":5000,"pet_pills":0,"cosmetic_key":null}'::jsonb));
   template:=(r->>'id')::uuid;
   r:=public.bf_room_raid_action('create',jsonb_build_object('request_id',gen_random_uuid(),
     'template_id',template,'card_id',pet,'visibility','public'));
   room:=(r->>'room_id')::uuid;
   starting_xp:=case when i=1 then threshold-5 else threshold+6000 end;
   update public.bf_companions set xp=starting_xp where card_id=pet;
   stamp:=date_trunc('hour',clock_timestamp());
   update public.bf_room_raids set total_damage=9999,last_tick_at=stamp-interval '1 hour' where id=room;
   update public.bf_room_raid_rates set effective_at=stamp-interval '2 hours' where room_id=room;
   update public.bf_room_raid_members set enrolled_at=stamp-interval '2 hours' where room_id=room;
   perform public.bf_room_raid_advance();
   assert (select status='defeated' from public.bf_room_raids where id=room);
   perform public.bf_room_raid_action('claim',jsonb_build_object('request_id',gen_random_uuid(),'room_id',room));
   assert (select xp=starting_xp+5000 and level=3 from public.bf_companions where card_id=pet),
     'Every raid XP point is retained without automatic level-ups';
   perform public.bf_room_raid_action('claim',jsonb_build_object('request_id',gen_random_uuid(),'room_id',room));
   assert (select xp=starting_xp+5000 from public.bf_companions where card_id=pet),'A second claim cannot repeat XP';
 end loop;
 perform public.bf_care_action('select',jsonb_build_object('request_id',gen_random_uuid(),'card_id',pet));
 req:=gen_random_uuid();
 perform public.bf_care_action('claim_level',jsonb_build_object('request_id',req,'card_id',pet,'level',3));
 assert (select level=4 and xp=starting_xp+5000-threshold from public.bf_companions where card_id=pet),
   'Manual pet level-up spends only the required XP and retains raid overflow';
end $test$;
rollback;
