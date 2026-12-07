begin;
create function public.bf_admin_room_raid_catalog() returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if not public.bf_is_admin() then raise exception 'Admin access required';end if;
 return jsonb_build_object('templates',coalesce((select jsonb_agg(public.bf_room_raid_template(id) order by created_at desc) from public.bf_room_raid_catalog),'[]'),
 'cosmetics',coalesce((select jsonb_agg(jsonb_build_object('key',key,'name',name,'kind',kind) order by name) from public.bf_cosmetic_catalog),'[]'));
end $$;
create function public.bf_admin_room_raid_save(p_payload jsonb) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid();req uuid:=(p_payload->>'request_id')::uuid;c public.bf_room_raid_catalog;
 v public.bf_card_variants;parent text:=p_payload->>'parent_identity';label_value text:=trim(p_payload->>'variant_label');
 art text:=p_payload->>'variant_image_path';bg text:=nullif(p_payload->>'background_path','');
 odds jsonb:=p_payload->'injury_odds';rewards_value jsonb:=p_payload->'rewards';els text[];k text;n numeric;
 previous public.bf_room_raid_requests;payload jsonb:=jsonb_build_object('admin_save',p_payload-'request_id');result jsonb;
begin
 if not public.bf_is_admin() then raise exception 'Admin access required';end if;
 if req is null then raise exception 'Request identity required';end if;
 perform pg_advisory_xact_lock(hashtextextended('room-raid-admin',0));
 select * into previous from public.bf_room_raid_requests where user_id=uid and request_id=req;
 if found then if previous.payload<>payload then raise exception 'Retry identity was used for different settings';end if;return previous.result;end if;
 if length(trim(p_payload->>'name')) not between 1 and 80 or (p_payload->>'base_hp')::bigint not between 1 and 1000000000 then raise exception 'Name and valid base HP are required';end if;
 if label_value is null or length(label_value) not between 1 and 48 then raise exception 'Variant label must be 1–48 characters';end if;
 if odds is null or jsonb_typeof(odds)<>'object' or rewards_value is null or jsonb_typeof(rewards_value)<>'object' then raise exception 'Injury odds and rewards required';end if;
 foreach k in array array['fatigued','injured','wounded'] loop
  n:=(odds->>k)::numeric;if n is null or n<0 or n>100 then raise exception 'Invalid injury odds';end if;
 end loop;
 if (odds->>'fatigued')::numeric+(odds->>'injured')::numeric+(odds->>'wounded')::numeric>100 then raise exception 'Injury odds total cannot exceed 100 percent';end if;
 foreach k in array array['coins','cells','account_xp','pet_xp','pet_pills'] loop
  n:=(rewards_value->>k)::numeric;if n is null or n<0 or n>1000000 or trunc(n)<>n then raise exception 'Reward quantities must be integers from 0 to 1,000,000';end if;
 end loop;
 if nullif(rewards_value->>'cosmetic_key','') is not null and not exists(select 1 from public.bf_cosmetic_catalog where key=rewards_value->>'cosmetic_key') then raise exception 'Choose a valid cosmetic';end if;
 select coalesce(array_agg(distinct x),'{}') into els from jsonb_array_elements_text(coalesce(p_payload->'boosted_elements','[]'))x;
 if not els<@array['Air','Water','Earth']::text[] then raise exception 'Invalid boosted element';end if;
 if public.bf_catalog_retired(parent) then raise exception 'Choose an available parent card';end if;
 if nullif(p_payload->>'id','') is not null then
  select * into c from public.bf_room_raid_catalog where id=(p_payload->>'id')::uuid for update;
  if c.id is null then raise exception 'Raid template not found';end if;
  select * into v from public.bf_card_variants where id=c.variant_id for update;
  if (parent,label_value,art) is distinct from (c.parent_identity,v.label,v.image_path)
   and exists(select 1 from public.bf_room_raids where template_id=c.id) then raise exception 'A used raid template cannot change its variant parent, label or art. Create a new template instead';end if;
 end if;
 if art is null or exists(select 1 from unnest(array[art,bg])p where p is not null and not exists(
  select 1 from storage.objects o where o.bucket_id='catalog-art' and o.name=p
   and (o.owner_id=uid::text or p=v.image_path or p=c.background_path)
   and o.metadata->>'mimetype' in('image/png','image/jpeg','image/webp')
   and (o.metadata->>'size')::bigint between 1 and 8388608)) then raise exception 'Use admin-uploaded catalog artwork, PNG/JPEG/WebP up to 8 MB';end if;
 if c.id is null then
  insert into public.bf_room_raid_catalog(name,base_hp,parent_identity,boss,base_snapshot,rewards,created_by)
   values(trim(p_payload->>'name'),(p_payload->>'base_hp')::bigint,parent,public.bf_raid_template(parent),public.bf_raid_base_snapshot(parent),rewards_value,uid) returning * into c;
  insert into public.bf_card_variants(parent_identity,label,image_path,created_by,create_request,room_raid_template_id,active)
   values(parent,label_value,art,uid,req,c.id,true) returning * into v;
 else
  perform set_config('bf.room_raid_admin',c.id::text,true);
  update public.bf_card_variants set parent_identity=parent,label=label_value,image_path=art,active=true where id=c.variant_id returning * into v;
 end if;
 update public.bf_room_raid_catalog set name=trim(p_payload->>'name'),base_hp=(p_payload->>'base_hp')::bigint,
 available=coalesce((p_payload->>'available')::boolean,false),parent_identity=parent,variant_id=v.id,
 boss=jsonb_build_object('identity',parent,'name',label_value,'image_path','shared:'||art),base_snapshot=public.bf_raid_base_snapshot(parent),
 background_path=bg,boosted_elements=els,injury_odds=odds,rewards=rewards_value where id=c.id;
 result:=jsonb_build_object('id',c.id);
 insert into public.bf_room_raid_requests values(uid,req,payload,result);
 return result;
end $$;

create function public.bf_room_raid_board() returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid();pets jsonb;
begin
 if uid is null then raise exception 'Sign in required';end if;
 select coalesce(jsonb_agg(public.bf_room_raid_pet(cp.card_id,uid)||jsonb_build_object('assigned_room',
  (select room_id from public.bf_room_raid_members m where m.card_id=cp.card_id and m.reserved)) order by cp.level desc,cp.card_id),'[]') into pets
 from public.bf_companions cp join public.cards c on c.id=cp.card_id
 where cp.user_id=uid and c.owner_id=uid and c.copies>0 and cp.level>=2;
 return jsonb_build_object('templates',coalesce((select jsonb_agg(public.bf_room_raid_template(id) order by created_at desc) from public.bf_room_raid_catalog where available),'[]'),
 'public_rooms',coalesce((select jsonb_agg(public.bf_room_raid_info(id,uid) order by created_at desc)
  from(select id,created_at from public.bf_room_raids where visibility='public' and status='active' order by created_at desc limit 100)x),'[]'),
 'mine',coalesce((select jsonb_agg(public.bf_room_raid_info(r.id,uid) order by r.created_at desc)
  from public.bf_room_raids r join public.bf_room_raid_members m on m.room_id=r.id where m.user_id=uid),'[]'),
 'pets',pets,'food',coalesce((select food from public.bf_care_wallets where user_id=uid),0),
 'pet_pills',coalesce((select pet_pills from public.bf_care_wallets where user_id=uid),0),'server_time',clock_timestamp());
end $$;
create function public.bf_room_raid_state(p_room uuid) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid();r public.bf_room_raids;members jsonb;mine jsonb;
begin
 if uid is null then raise exception 'Sign in required';end if;
 select * into r from public.bf_room_raids where id=p_room;
 if r.id is null or (r.visibility='private' and not public.bf_is_admin() and not exists(select 1 from public.bf_room_raid_members where room_id=r.id and user_id=uid)) then raise exception 'Raid room unavailable or unauthorized';end if;
 select coalesce(jsonb_agg(j.value order by m.damage desc,m.joined_at),'[]') into members
 from public.bf_room_raid_members m join public.profiles pr on pr.id=m.user_id
 cross join lateral(select jsonb_build_object('user_id',m.user_id,'username',pr.username,'pet',m.pet,'status',m.status,
  'damage',m.damage,'manual_taps',m.manual_taps,'auto_taps',m.auto_taps,
  'pending_taps',case when m.user_id=uid then coalesce((select taps from public.bf_room_raid_taps where room_id=r.id and user_id=uid and hour_at=date_trunc('hour',clock_timestamp())),0) else 0 end,
  'injury',(select jsonb_build_object('kind',i.kind,'food',i.food,'recover_at',i.recover_at) from public.bf_room_raid_injuries i
   where i.card_id=m.card_id and i.injured_at<=clock_timestamp() and least(i.recover_at,coalesce(i.paid_at,i.recover_at))>clock_timestamp() order by i.injured_at desc limit 1),
  'eligible',exists(select 1 from public.bf_room_raid_awards a where a.room_id=r.id and a.user_id=m.user_id),
  'claimed',exists(select 1 from public.bf_room_raid_awards a where a.room_id=r.id and a.user_id=m.user_id and a.claimed_at is not null))value)j
 where m.room_id=r.id;
 select x into mine from jsonb_array_elements(members)x where x->>'user_id'=uid::text;
 return jsonb_build_object('room',public.bf_room_raid_info(r.id,uid),'members',members,'me',mine,
  'food',coalesce((select food from public.bf_care_wallets where user_id=uid),0),'server_time',clock_timestamp());
end $$;

create function public.bf_room_raid_action(p_action text,p_payload jsonb) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid();req uuid:=(p_payload->>'request_id')::uuid;r public.bf_room_raids;c public.bf_room_raid_catalog;
 m public.bf_room_raid_members;inj public.bf_room_raid_injuries;pet jsonb;card_value uuid;code_value text;
 previous public.bf_room_raid_requests;payload jsonb:=jsonb_build_object('action',p_action,'args',p_payload-'request_id');result jsonb;stamp timestamptz;
begin
 if uid is null then raise exception 'Sign in required';end if;
 if req is null then raise exception 'Request identity required';end if;
 perform 1 from public.profiles where id=uid for update;
 select * into previous from public.bf_room_raid_requests where user_id=uid and request_id=req;
 if found then if previous.payload<>payload then raise exception 'Retry identity used for a different action';end if;return previous.result||'{"already_applied":true}';end if;
 if p_action in('create','join') then
  card_value:=(p_payload->>'card_id')::uuid;
  perform 1 from public.cards where id=card_value and owner_id=uid and copies>0 for share;
  if not found then raise exception 'Choose a pet you own';end if;
  pet:=public.bf_room_raid_pet(card_value,uid);
  if exists(select 1 from public.bf_room_raid_members where card_id=card_value and reserved) then raise exception 'This pet is already fighting in an active raid';end if;
 end if;
 if p_action in('recover','claim') then perform public.bf_care_tick();end if;
 if p_action='create' then
  select * into c from public.bf_room_raid_catalog where id=(p_payload->>'template_id')::uuid and available for share;
  if c.id is null then raise exception 'This raid is not available to start';end if;
  if p_payload->>'visibility' not in('public','private') or p_payload->>'visibility' is null then raise exception 'Choose public or private';end if;
  code_value:=upper(encode(gen_random_bytes(8),'hex'));stamp:=clock_timestamp();
  insert into public.bf_room_raids(template_id,title,raid,visibility,code,host_id,base_hp,max_hp,last_tick_at)
   values(c.id,coalesce(nullif(trim(p_payload->>'title'),''),c.name),public.bf_room_raid_template(c.id),p_payload->>'visibility',code_value,uid,c.base_hp,c.base_hp,date_trunc('hour',stamp)) returning * into r;
 elsif p_action='join' then
  if nullif(p_payload->>'code','') is not null then
   select * into r from public.bf_room_raids where code=upper(regexp_replace(p_payload->>'code','[^a-zA-Z0-9]','','g')) for update;
  else select * into r from public.bf_room_raids where id=(p_payload->>'room_id')::uuid and visibility='public' for update;end if;
  if r.id is null then raise exception 'Invalid raid code or unavailable public room';end if;
  if r.status<>'active' then raise exception 'This raid has ended';end if;
 else
  select * into r from public.bf_room_raids where id=(p_payload->>'room_id')::uuid for update;
  select * into m from public.bf_room_raid_members where room_id=r.id and user_id=uid for update;
  if r.id is null or m.user_id is null then raise exception 'You are not a member of this raid';end if;
 end if;
 if p_action in('create','join') then
  select * into m from public.bf_room_raid_members where room_id=r.id and user_id=uid for update;
  if m.status='active' then raise exception 'You are already in this raid';end if;
  if m.user_id is null and p_action='join' then
   if r.max_hp+r.base_hp>9007199254740991 then raise exception 'This raid has reached its HP capacity';end if;
   update public.bf_room_raids set max_hp=max_hp+base_hp where id=r.id;
  end if;
  stamp:=clock_timestamp();
  insert into public.bf_room_raid_members(room_id,user_id,card_id,pet,enrolled_at) values(r.id,uid,card_value,pet,stamp)
   on conflict(room_id,user_id) do update set card_id=excluded.card_id,pet=excluded.pet,status='active',reserved=true,enrolled_at=stamp;
  insert into public.bf_room_raid_rates(room_id,user_id,effective_at,pet,active) values(r.id,uid,stamp,pet,true);
 elsif p_action='resign' then
  if r.status<>'active' then raise exception 'This raid has ended';end if;
  update public.bf_room_raid_members set status='resigned',reserved=false where room_id=r.id and user_id=uid;
  delete from public.bf_room_raid_taps where room_id=r.id and user_id=uid and hour_at=date_trunc('hour',clock_timestamp());
  insert into public.bf_room_raid_rates(room_id,user_id,effective_at,pet,active) values(r.id,uid,clock_timestamp(),m.pet,false);
  if not exists(select 1 from public.bf_room_raid_members where room_id=r.id and status='active') then
   update public.bf_room_raids set status='abandoned',completed_at=clock_timestamp() where id=r.id;
  elsif r.host_id=uid then
   update public.bf_room_raids set host_id=(select user_id from public.bf_room_raid_members where room_id=r.id and status='active' order by joined_at,user_id limit 1) where id=r.id;
  end if;
 elsif p_action='recover' then
  select * into inj from public.bf_room_raid_injuries where card_id=m.card_id and user_id=uid and injured_at<=clock_timestamp()
   and least(recover_at,coalesce(paid_at,recover_at))>clock_timestamp() order by injured_at desc limit 1 for update;
  if inj.id is null then raise exception 'This pet does not need recovery';end if;
  update public.bf_care_wallets set food=food-inj.food where user_id=uid and food>=inj.food;
  if not found then raise exception 'Not enough food; you can wait until the recovery timer ends';end if;
  update public.bf_room_raid_injuries set paid_at=clock_timestamp() where id=inj.id;
 elsif p_action='claim' then
  result:=public.bf_room_raid_claim_reward(r.id,uid);
 else raise exception 'Unknown raid action';end if;
 result:=coalesce(result,'{}'::jsonb)||jsonb_build_object('room_id',r.id);
 insert into public.bf_room_raid_requests values(uid,req,payload,result);
 return result;
end $$;

create function public.bf_room_raid_tap(p_room uuid,p_count integer,p_request uuid) returns jsonb
language plpgsql security definer set search_path=public,pg_temp set timezone='UTC' as $$
declare uid uuid:=auth.uid();m public.bf_room_raid_members;r public.bf_room_raids;prev public.bf_room_raid_requests;
 payload jsonb:=jsonb_build_object('tap_room',p_room,'count',p_count);result jsonb;stamp timestamptz;tokens numeric;total integer;
begin
 if uid is null then raise exception 'Sign in required';end if;
 if p_request is null or p_count is null or p_count not between 1 and 100 then raise exception 'Tap batch must be 1–100 with a request identity';end if;
 perform pg_advisory_xact_lock(hashtextextended('room-raid-tap:'||uid,0));
 select * into prev from public.bf_room_raid_requests where user_id=uid and request_id=p_request;
 if found then if prev.payload<>payload then raise exception 'Tap retry identity changed';end if;return prev.result;end if;
 select * into r from public.bf_room_raids where id=p_room for share;
 select * into m from public.bf_room_raid_members where room_id=p_room and user_id=uid for update;
 stamp:=clock_timestamp();
 if r.status is distinct from 'active' or m.status is distinct from 'active' or not m.reserved then raise exception 'Join an active raid before tapping';end if;
 if exists(select 1 from public.bf_room_raid_injuries where card_id=m.card_id and injured_at<=stamp and least(recover_at,coalesce(paid_at,recover_at))>stamp) then raise exception 'Your pet must recover before attacking';end if;
 tokens:=least(100,m.tap_tokens+greatest(0,extract(epoch from stamp-m.tap_token_at))*8);
 if p_count>floor(tokens) then raise exception 'Taps are syncing too quickly. Wait a few seconds and retry the same batch';end if;
 insert into public.bf_room_raid_taps(room_id,user_id,hour_at,taps) values(p_room,uid,date_trunc('hour',stamp),0) on conflict do nothing;
 select taps into total from public.bf_room_raid_taps where room_id=p_room and user_id=uid and hour_at=date_trunc('hour',stamp) for update;
 if total+p_count>28800 then raise exception 'The 28,800-tap hourly limit is reached';end if;
 update public.bf_room_raid_taps set taps=taps+p_count where room_id=p_room and user_id=uid and hour_at=date_trunc('hour',stamp);
 update public.bf_room_raid_members set tap_tokens=tokens-p_count,tap_token_at=stamp where room_id=p_room and user_id=uid;
 result:=jsonb_build_object('accepted',p_count,'pending_taps',total+p_count,'server_time',stamp);
 insert into public.bf_room_raid_requests values(uid,p_request,payload,result);
 return result;
end $$;
revoke all on function public.bf_admin_room_raid_catalog(),public.bf_admin_room_raid_save(jsonb),public.bf_room_raid_board(),
 public.bf_room_raid_state(uuid),public.bf_room_raid_action(text,jsonb),public.bf_room_raid_tap(uuid,integer,uuid) from public,anon,authenticated;
grant execute on function public.bf_admin_room_raid_catalog(),public.bf_admin_room_raid_save(jsonb),public.bf_room_raid_board(),
 public.bf_room_raid_state(uuid),public.bf_room_raid_action(text,jsonb),public.bf_room_raid_tap(uuid,integer,uuid) to authenticated;
commit;
