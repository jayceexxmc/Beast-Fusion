\set ON_ERROR_STOP on
begin;
do $$begin if current_database()<>'beast_fusion_test' then raise exception 'Disposable test DB required';end if;end $$;
do $test$
declare
  user_id uuid:=gen_random_uuid();
  raid_id uuid;
  prize_id uuid;
  message_id uuid;
  parent text;
  week_start timestamptz;
  request_id uuid;
  result jsonb;
  failed boolean:=false;
  prior_last_tick timestamptz;
  prior_settled_at timestamptz;
begin
  insert into auth.users(id,email,raw_user_meta_data)
  values(user_id,user_id||'@raid-unlock.test','{"username":"RaidUnlockQA"}');
  perform set_config('request.jwt.claim.sub',user_id::text,true);
  perform public.initialize_profile();
  insert into public.bf_admin_users(user_id) values(user_id);
  select 'animal:'||id into parent from public.bf_animal_catalog
   where not public.bf_catalog_retired('animal:'||id) limit 1;
  if parent is null then raise exception 'Catalog fixture missing';end if;

  insert into storage.objects(bucket_id,name,owner_id,metadata) values
   ('catalog-art','catalog/raid-unlock-prize.png',user_id::text,'{"mimetype":"image/png","size":512}'),
   ('catalog-art','catalog/raid-unlock-boss.png',user_id::text,'{"mimetype":"image/png","size":512}');
  week_start:=date_trunc('week',clock_timestamp() at time zone 'America/New_York') at time zone 'America/New_York';
  request_id:=gen_random_uuid();
  result:=public.bf_admin_raid_save(jsonb_build_object(
    'request_id',request_id,'week',(week_start at time zone 'America/New_York')::date,
    'boss_identity',parent,'prize_parent_identity',parent,'prize_label','Unlock test prize',
    'prize_image_path','catalog/raid-unlock-prize.png','boosted_element','Water','publish',true));
  raid_id:=(result->>'id')::uuid;
  select prize_variant_id into prize_id from public.bf_raid_events where id=raid_id;

  request_id:=gen_random_uuid();
  failed:=false;
  begin
    perform public.bf_admin_raid_save(jsonb_build_object(
      'id',raid_id,'request_id',request_id,'week',(week_start at time zone 'America/New_York')::date,
      'boss_identity',parent,'boss_image_path','catalog/raid-unlock-boss.png',
      'prize_parent_identity',parent,'prize_label','Unlock test prize',
      'prize_image_path','catalog/raid-unlock-prize.png','boosted_element','Water','publish',true));
  exception when others then failed:=true;
  end;
  assert failed,'Started raids must remain locked unless the admin explicitly unlocks them';

  request_id:=gen_random_uuid();
  result:=public.bf_admin_raid_save(jsonb_build_object(
    'id',raid_id,'request_id',request_id,'week',(week_start at time zone 'America/New_York')::date,
    'boss_identity',parent,'boss_image_path','catalog/raid-unlock-boss.png',
    'prize_parent_identity',parent,'prize_label','Unlock test prize',
    'prize_image_path','catalog/raid-unlock-prize.png','boosted_element','Water',
    'publish',true,'unlock_locked',true));
  assert result->>'id'=raid_id::text;
  assert(select status='published' and boss->>'image_path'='shared:catalog/raid-unlock-boss.png'
    from public.bf_raid_events where id=raid_id),
    'Unlocking a started raid must save boss art and keep it published';

  update public.bf_raid_events
   set status='settled',total_damage=123,settled_at=clock_timestamp()
   where id=raid_id;
  select last_tick_at,settled_at into prior_last_tick,prior_settled_at
   from public.bf_raid_events where id=raid_id;
  insert into public.bf_inbox_messages(id,sender_name,request_id,audience,target_id,title,body,gifts,request_payload,action_path)
   values(gen_random_uuid(),'Boss Raid',gen_random_uuid(),'player',user_id,'Weekly Boss Raid rewards',
    'Settlement must remain unchanged.',
    jsonb_build_array(jsonb_build_object('kind','coins','quantity',123,'name','Raid coins'),
      jsonb_build_object('kind','raid_variant','quantity',1,'key',prize_id,'name','Unlock test prize')),
     jsonb_build_object('raid_event',raid_id),'/raid?event='||raid_id)
   returning id into message_id;
  insert into public.bf_inbox_recipients(user_id,message_id) values(user_id,message_id);
  insert into public.bf_raid_awards(event_id,user_id,message_id,rank,coin_share,top_bonus,variant_id)
   values(raid_id,user_id,message_id,1,123,5000,prize_id);

  request_id:=gen_random_uuid();
  result:=public.bf_admin_raid_save(jsonb_build_object(
    'id',raid_id,'request_id',request_id,'week',(week_start at time zone 'America/New_York')::date,
    'boss_identity',parent,'boss_image_path','catalog/raid-unlock-boss.png',
    'prize_parent_identity',parent,'prize_label','Unlock test prize',
    'prize_image_path','catalog/raid-unlock-prize.png','boosted_element','Water',
    'publish',false,'unlock_locked',true));
  assert result->>'id'=raid_id::text;
  assert(select status='settled' and total_damage=123 and last_tick_at=prior_last_tick and settled_at=prior_settled_at
    from public.bf_raid_events where id=raid_id),
    'Unlocking a settled raid must preserve status, damage and timestamps';
  assert(select boss->>'image_path'='shared:catalog/raid-unlock-boss.png'
    from public.bf_raid_events where id=raid_id),
    'An unlocked settled raid must accept replacement boss art';
  assert(select count(*)=1 and min(coin_share)=123 and min(top_bonus)=5000
    from public.bf_raid_awards where public.bf_raid_awards.event_id=raid_id),
    'Unlocking must retain settled payout records';
  assert(select gifts @> jsonb_build_array(jsonb_build_object('kind','coins','quantity',123,'name','Raid coins'))
    from public.bf_inbox_messages where id=message_id),
    'Unlocking must keep the original player reward message';
  raise notice 'PASS weekly raid unlock: started/settled edits, boss art replacement, status, damage, timestamps and existing payouts.';
end
$test$;
rollback;
