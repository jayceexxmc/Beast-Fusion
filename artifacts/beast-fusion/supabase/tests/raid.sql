\set ON_ERROR_STOP on
begin;
do $$begin if current_database()<>'beast_fusion_test' then raise exception 'Disposable test DB required';end if;end $$;
do $test$
declare u uuid:=gen_random_uuid();other_user uuid:=gen_random_uuid();c uuid;c2 uuid;fusion_card uuid;foreign_card uuid;parent text;
 active_before uuid;wallet_before jsonb;care_before jsonb;req uuid:=gen_random_uuid();payload jsonb;r jsonb;s jsonb;
 live uuid;closed uuid;small_event uuid;variant uuid;small_variant uuid;w timestamptz;stamp timestamptz;
  user_value uuid;card_value uuid;pet_value jsonb;top_user uuid;late_user uuid;zero_user uuid;
  message uuid;amount bigint;before_coins bigint;total_value bigint;
  n integer;failed boolean;iterations integer:=0;expected_rate integer;
begin
 perform set_config('bf.golden_roll_suppressed','on',true);
 update public.bf_catalog_presentation set art_only=false;
 insert into auth.users(id,email,raw_user_meta_data)
 select x,x||'@raid.test',jsonb_build_object('username','RaidQA'||left(x::text,8)) from unnest(array[u,other_user])x;
 perform set_config('request.jwt.claim.sub',other_user::text,true);perform public.initialize_profile();
 perform set_config('request.jwt.claim.sub',u::text,true);perform public.initialize_profile();
 insert into public.bf_admin_users(user_id) values(u);
 perform set_config('request.jwt.claim.sub',u::text,true);
 select id into c from public.cards where owner_id=u order by id limit 1;
 select id into c2 from public.cards where owner_id=u and id<>c order by id limit 1;
 select id into foreign_card from public.cards where owner_id=other_user order by id limit 1;
 perform public.bf_care_action('select',jsonb_build_object('card_id',c2,'request_id',gen_random_uuid()));
 insert into public.bf_companions(card_id,user_id,level,xp) values(c,u,2,0) on conflict(card_id) do update set level=2,xp=0;
 update public.cards set power=0,image_path='private/never-publish.png',description='PRIVATE NOTES',element='Water',secondary_element=null where id=c;
 select 'animal:'||id into parent from public.bf_animal_catalog where not public.bf_catalog_retired('animal:'||id) limit 1;
 insert into storage.objects(bucket_id,name,owner_id,metadata)
 values('catalog-art','catalog/raid-prize.png',u::text,'{"mimetype":"image/png","size":512}');
 w:=date_trunc('week',clock_timestamp() at time zone 'UTC') at time zone 'UTC';
 payload:=jsonb_build_object('request_id',req,'week',(w at time zone 'UTC')::date,'boss_identity',parent,
  'prize_parent_identity',parent,'prize_label','Current weekly raid','prize_image_path','catalog/raid-prize.png',
  'boosted_element','Water','publish',true);
 r:=public.bf_admin_raid_save(payload);live:=(r->>'id')::uuid;
 assert public.bf_admin_raid_save(payload)=r;
 failed:=false;begin perform public.bf_admin_raid_save(payload||jsonb_build_object('publish',false));exception when others then failed:=true;end;assert failed;
 failed:=false;begin perform public.bf_admin_raid_save(payload||jsonb_build_object('id',live,'request_id',gen_random_uuid()));exception when others then failed:=true;end;assert failed;
 select card_id into active_before from public.bf_care_active where user_id=u;
 select to_jsonb(x) into wallet_before from public.bf_care_wallets x where user_id=u;
 select to_jsonb(x) into care_before from public.bf_companions x where card_id=c;
 req:=gen_random_uuid();
 perform public.bf_raid_assign(live,c,req);
 perform public.bf_raid_assign(live,c,req);
 assert(select count(*)=1 from public.bf_raid_rates where event_id=live and user_id=u);
 assert(select card_id=active_before from public.bf_care_active where user_id=u);
 assert(select to_jsonb(x)=wallet_before from public.bf_care_wallets x where user_id=u);
 assert(select to_jsonb(x)=care_before from public.bf_companions x where card_id=c);
 r:=public.bf_raid_state(live,0);
 assert(r#>>'{me,pet,level}')::integer=2 and(r#>>'{me,pet,rate}')::integer=4;
 assert r::text not like '%private/never-publish%' and r::text not like '%PRIVATE NOTES%';
 assert not(r#>>'{me,qualified}')::boolean;
 failed:=false;begin perform public.bf_raid_assign(live,foreign_card,gen_random_uuid());exception when others then failed:=true;end;assert failed;
 failed:=false;begin perform public.bf_raid_assign(live,c2,gen_random_uuid());exception when others then failed:=true;end;assert failed;
 -- Legitimate manual level claims update future raid rates, never auto-claim.
 perform public.bf_care_action('select',jsonb_build_object('card_id',c,'request_id',gen_random_uuid()));
  if to_regprocedure('public.bf_care_claim_levels(text,jsonb)') is null then
    -- Earlier migration checkpoints cap banked XP at the current threshold.
    update public.bf_companions set level=5,xp=400 where card_id=c and user_id=u;
  else
    -- The current curve allows 30 XP to carry over after claiming level five.
    update public.bf_companions set level=5,xp=public.bf_care_xp_needed(5)+30 where card_id=c and user_id=u;
  end if;
  if to_regprocedure('public.bf_care_claim_levels(text,jsonb)') is null then
    perform public.bf_care_action('claim_level',jsonb_build_object('level',5,'request_id',gen_random_uuid()));
     assert (select level=6 and xp=0 from public.bf_companions where card_id=c),
     'Legacy single-level claim should reset XP at this schema checkpoint';
  else
   r:=public.bf_care_claim_levels('claim_level',jsonb_build_object(
     'level',5,'claim_all',false,'request_id',gen_random_uuid()));
     assert (select level=6 and xp=30 from public.bf_companions where card_id=c),
     format('Current single-level claim should retain 30 XP; got %s',
      coalesce((select jsonb_build_object('level',level,'xp',xp)::text
       from public.bf_companions where card_id=c),'no companion row'));
  end if;
   assert (public.bf_raid_state(live,0)#>>'{me,pet,level}')::integer=6,
   'Raid status should show the claimed level';
   select (public.bf_raid_pet(c,u,boosted_element)->>'rate')::integer into expected_rate
   from public.bf_raid_events where id=live;
   assert (public.bf_raid_state(live,0)#>>'{me,pet,rate}')::integer=expected_rate,
    'Future raid rate should reflect the claimed level';
 insert into public.bf_companions(card_id,user_id,level) values(c2,u,2) on conflict(card_id) do update set level=2;
 stamp:=(select joined_at from public.bf_raid_participants where event_id=live and user_id=u);
 perform public.bf_raid_assign(live,c2,gen_random_uuid());
 assert(select joined_at=stamp and damage=0 and card_id=c2 from public.bf_raid_participants where event_id=live and user_id=u);
 assert(select card_id=c from public.bf_care_active where user_id=u);
 update public.cards set copies=2 where id in(c,c2);
 update public.cards set element='Air' where id=c2;
 update public.bf_care_wallets set fusion_cells=greatest(fusion_cells,1) where user_id=u;
 insert into public.cards(owner_id,name,element,secondary_element,power,category,recipe,fusion_duplicate_confirmed)
 values(u,'Raid Fusion QA','Air','Water',0,'Fusion',jsonb_build_object('parents',jsonb_build_array(c,c2)),true) returning id into fusion_card;
 insert into public.bf_companions(card_id,user_id,level) values(fusion_card,u,2);
 assert public.bf_raid_pet(fusion_card,u,'Water')->>'category'='Fusion';
 perform public.bf_raid_assign(live,fusion_card,gen_random_uuid());
 assert(public.bf_raid_state(live,0)#>>'{me,pet,rate}')::integer=4;
 perform set_config('request.jwt.claim.sub',other_user::text,true);
 failed:=false;begin perform public.bf_admin_raid_events();exception when others then failed:=true;end;assert failed;
 perform set_config('request.jwt.claim.sub',u::text,true);

 -- Two completed weeks are seeded as historical authoritative snapshots.
 -- A 103-player cohort includes 102 qualifiers and one boundary-only join.
 w:=w-interval '14 days';
  if exists(select 1 from information_schema.columns
    where table_schema='public' and table_name='bf_raid_events' and column_name='calendar_timezone') then
   execute 'insert into public.bf_raid_events(calendar_timezone,starts_at,ends_at,boss,last_tick_at,boosted_element)'
    ||' values($1,$2,$3,$4,$5,$6) returning id'
    into closed using 'UTC',w,w+interval '7 days',public.bf_raid_template(parent),w,'Water';
  else
   insert into public.bf_raid_events(starts_at,ends_at,boss,last_tick_at,boosted_element)
    values(w,w+interval '7 days',public.bf_raid_template(parent),w,'Water') returning id into closed;
  end if;
 insert into public.bf_card_variants(parent_identity,label,image_path,created_by,create_request,raid_event_id)
 values(parent,'Historical raid','catalog/raid-prize.png',u,gen_random_uuid(),closed) returning id into variant;
 update public.bf_raid_events set status='published',prize_variant_id=variant where id=closed;
 for n in 0..102 loop
  user_value:=gen_random_uuid();
  insert into auth.users(id,email,raw_user_meta_data) values(user_value,user_value||'@raid.test',jsonb_build_object('username','Raider'||n));
  perform set_config('request.jwt.claim.sub',user_value::text,true);perform public.initialize_profile();
  select id into card_value from public.cards where owner_id=user_value order by id limit 1;
  pet_value:=jsonb_build_object('id',card_value,'name','Historical pet','category',case when n=0 then 'Fusion' else 'Animal' end,
   'level',2,'elements',case when n=0 then '["Air","Water"]'::jsonb else '["Air"]'::jsonb end,'image_path',null,'rate',case when n=0 then 4 else 2 end);
  stamp:=w+case when n=101 then interval '90 minutes' when n=102 then interval '7 days' else interval '10 minutes' end;
  insert into public.bf_raid_participants(event_id,user_id,card_id,joined_at,pet) values(closed,user_value,card_value,stamp,pet_value);
  insert into public.bf_raid_rates(event_id,user_id,effective_at,pet) values(closed,user_value,stamp,pet_value);
  if n=0 then
   top_user:=user_value;
   insert into public.bf_raid_rates(event_id,user_id,effective_at,pet) values
    (closed,user_value,w+interval '150 minutes',pet_value||'{"level":5,"rate":10}'),
    (closed,user_value,w+interval '100 hours 30 minutes',pet_value||jsonb_build_object('id',gen_random_uuid(),'level',4,'rate',8,'elements','["Air","Earth","Water"]'::jsonb));
  elsif n=101 then late_user:=user_value;
  elsif n=102 then zero_user:=user_value;end if;
 end loop;
  if exists(select 1 from information_schema.columns
    where table_schema='public' and table_name='bf_raid_events' and column_name='calendar_timezone') then
   execute 'insert into public.bf_raid_events(calendar_timezone,starts_at,ends_at,boss,last_tick_at)'
    ||' values($1,$2,$3,$4,$5) returning id'
    into small_event using 'UTC',w+interval '7 days',w+interval '14 days',
     public.bf_raid_template(parent),w+interval '7 days';
  else
   insert into public.bf_raid_events(starts_at,ends_at,boss,last_tick_at)
    values(w+interval '7 days',w+interval '14 days',public.bf_raid_template(parent),w+interval '7 days') returning id into small_event;
  end if;
 insert into public.bf_card_variants(parent_identity,label,image_path,created_by,create_request,raid_event_id)
 values(parent,'Small raid','catalog/raid-prize.png',u,gen_random_uuid(),small_event) returning id into small_variant;
 update public.bf_raid_events set status='published',prize_variant_id=small_variant where id=small_event;
 for user_value in select id from auth.users where id in(u,other_user) loop
  select id into card_value from public.cards where owner_id=user_value order by id limit 1;
  pet_value:=jsonb_build_object('id',card_value,'name','Small pet','category','Animal','level',2,'elements','["Air"]'::jsonb,'image_path',null,'rate',2);
  insert into public.bf_raid_participants(event_id,user_id,card_id,pet,joined_at) values(small_event,user_value,card_value,pet_value,w+interval '7 days 10 minutes');
  insert into public.bf_raid_rates(event_id,user_id,effective_at,pet) values(small_event,user_value,w+interval '7 days 10 minutes',pet_value);
 end loop;
 assert not exists(select 1 from public.bf_crate_variant_pool where id in(variant,small_variant));
 r:=public.bf_ranked_variant(u);
 assert coalesce(r->>'id','') not in(variant::text,small_variant::text);
 failed:=false;begin insert into public.bf_variant_ownership(user_id,variant_id) values(u,variant);exception when others then failed:=true;end;assert failed;
  perform set_config('request.jwt.claim.role','service_role',true);
 while exists(select 1 from public.bf_raid_events where id in(closed,small_event) and status<>'settled') loop
  perform public.bf_raid_advance();iterations:=iterations+1;assert iterations<20;
 end loop;
  perform set_config('request.jwt.claim.role','authenticated',true);
 assert(select count(*)=168 from public.bf_raid_ticks where event_id=closed and user_id=top_user);
 assert(select sum(damage)=1532 from public.bf_raid_ticks where event_id=closed and user_id=top_user);
 assert(select count(*)=167 and min(tick_at)=w+interval '2 hours' from public.bf_raid_ticks where event_id=closed and user_id=late_user);
 assert not exists(select 1 from public.bf_raid_ticks where event_id=closed and user_id=zero_user);
 assert(select total_damage=35466 from public.bf_raid_events where id=closed);
 assert(select count(*)=102 and sum(coin_share)=35466 and sum(top_bonus)=500000 from public.bf_raid_awards where event_id=closed);
 assert(select coin_share=348 and rank=1 and top_bonus=5000 from public.bf_raid_awards where event_id=closed and user_id=top_user);
 assert(select rank=102 and top_bonus=0 from public.bf_raid_awards where event_id=closed and user_id=late_user);
 assert not exists(select 1 from public.bf_raid_awards where event_id=closed and user_id=zero_user);
 assert(select count(*)=2 and sum(coin_share)=672 and sum(top_bonus)=10000 from public.bf_raid_awards where event_id=small_event);
 total_value:=(select total_damage from public.bf_raid_events where id=closed);
 perform public.bf_raid_advance();
 assert(select total_damage=total_value from public.bf_raid_events where id=closed);
 assert(select count(*)=102 from public.bf_raid_awards where event_id=closed);
 perform set_config('request.jwt.claim.sub',top_user::text,true);
 r:=public.bf_raid_state(closed,0);
 assert jsonb_array_length(r->'participants')=30 and jsonb_array_length(r->'top')=100;
 assert jsonb_array_length(public.bf_raid_state(closed,3)->'participants')=13;
 select message_id,coin_share+top_bonus into message,amount from public.bf_raid_awards where event_id=closed and user_id=top_user;
 select coalesce((select balance from public.bf_wallets where user_id=top_user),0) into before_coins;
 r:=public.bf_inbox_claim(message);s:=public.bf_inbox_claim(message);
 assert(s->>'already_applied')::boolean;
 assert(select balance=before_coins+amount from public.bf_wallets where user_id=top_user);
 assert(select count(*)=1 from public.bf_variant_ownership where user_id=top_user and variant_id=variant);
 assert exists(select 1 from public.cards where owner_id=top_user and discovery_identity=parent and image_path is null);
 perform set_config('request.jwt.claim.sub',zero_user::text,true);
 failed:=false;begin perform public.bf_inbox_claim(message);exception when others then failed:=true;end;assert failed;
 failed:=false;begin insert into public.bf_variant_ownership(user_id,variant_id) values(zero_user,variant);exception when others then failed:=true;end;assert failed;
 failed:=false;begin update public.bf_card_variants set image_path='changed.png' where id=variant;exception when others then failed:=true;end;assert failed;
 assert not has_function_privilege('authenticated','public.bf_raid_advance()','EXECUTE');
 assert not has_function_privilege('authenticated','public.bf_raid_grant(uuid,uuid)','EXECUTE');
 assert not has_table_privilege('authenticated','public.bf_raid_ticks','SELECT');
 assert not has_table_privilege('authenticated','public.bf_raid_events','UPDATE');
 raise notice 'PASS raid: UTC hourly/week boundaries, historical levels/switches/offline catch-up, dual/triple boost once, 103 players/top100/remainders/ties, zero-contribution exclusion, independent Care Den/manual levels, private art, frozen configs, exclusive variants, inbox ownership/once-only claims and RLS.';
end $test$;
rollback;
