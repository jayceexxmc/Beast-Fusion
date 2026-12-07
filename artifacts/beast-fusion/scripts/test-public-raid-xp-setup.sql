-- Runs in the disposable clone BEFORE migration 217.
create temporary table raid_xp_players(n integer primary key,uid uuid,card_id uuid);
create temporary table raid_xp_rooms(label text primary key,room_id uuid,snapshot jsonb);
create temporary table raid_xp_template(id uuid);
do $test$
declare u uuid;c uuid;tid uuid;p jsonb;j jsonb;r public.bf_room_raids;i integer;historical_id uuid;
begin
 for i in 1..9 loop
  u:=gen_random_uuid();
  insert into auth.users(id,email,raw_user_meta_data) values(u,'raid-xp-'||i||'@qa.example.test',jsonb_build_object('username','raid_xp_qa_'||i));
  perform set_config('request.jwt.claim.sub',u::text,true);
  perform public.initialize_profile();
  perform set_config('session_replication_role','replica',true);
  insert into public.cards(owner_id,name,element,power,category,rarity,source_catalog_id,species,art_seed,copies,discovery_identity)
   select u,left(name,40),element,power,'Animal',rarity,id,species,art_seed,1,'animal:'||id
   from public.bf_animal_catalog order by id limit 1 returning id into c;
  perform set_config('session_replication_role','origin',true);
  if c is null then raise exception 'Public animal fixture missing';end if;
  insert into public.bf_companions(user_id,card_id,level,xp) values(u,c,2,10000);
  insert into raid_xp_players values(i,u,c);
 end loop;
 select uid into u from raid_xp_players where n=1;
 perform set_config('request.jwt.claim.sub',u::text,true);
 insert into public.bf_admin_users(user_id) values(u);
 insert into storage.buckets(id,name,public) values('catalog-art','catalog-art',true) on conflict do nothing;
 insert into storage.objects(bucket_id,name,owner_id,metadata) values('catalog-art','catalog/qa217-boss.png',u::text,'{"mimetype":"image/png","size":200}');
 p:=jsonb_build_object('request_id',gen_random_uuid(),'name','QA XP boss','available',true,'base_hp',100,
  'parent_identity',null,'standalone_variant',true,'standalone_stats','{"element":"Earth","power":3,"rarity":"rare"}'::jsonb,
  'variant_label','QA XP reward','variant_image_path','catalog/qa217-boss.png','boosted_elements','[]'::jsonb,
  'injury_odds','{"fatigued":0,"injured":0,"wounded":0}'::jsonb,
  'rewards','{"coins":100,"account_xp":200,"pet_xp":300,"cells":1,"pet_pills":2,"cosmetic_keys":[]}'::jsonb);
 j:=public.bf_admin_room_raid_save(p);tid:=(j->>'id')::uuid;
 insert into raid_xp_template values(tid);
 for i in 1..3 loop
  select uid,card_id into u,c from raid_xp_players where n=i;
  perform set_config('request.jwt.claim.sub',u::text,true);
  if i=1 then
   j:=public.bf_room_raid_action('create',jsonb_build_object('request_id',gen_random_uuid(),'template_id',tid,'card_id',c,'visibility','public','title','QA existing public'));
   select * into r from public.bf_room_raids where id=(j->>'room_id')::uuid;
   insert into raid_xp_rooms values('public',r.id,null);
  else
   perform public.bf_room_raid_action('join',jsonb_build_object('request_id',gen_random_uuid(),'room_id',r.id,'card_id',c));
  end if;
 end loop;
 update public.bf_room_raids set total_damage=30 where id=r.id;
 select uid,card_id into u,c from raid_xp_players where n=5;
 perform set_config('request.jwt.claim.sub',u::text,true);
 j:=public.bf_room_raid_action('create',jsonb_build_object('request_id',gen_random_uuid(),'template_id',tid,'card_id',c,'visibility','private','title','QA private'));
 insert into raid_xp_rooms values('private',(j->>'room_id')::uuid,null);
 for i in 1..2 loop
  historical_id:=gen_random_uuid();
  insert into public.bf_room_raids(id,template_id,title,raid,visibility,code,status,base_hp,max_hp,total_damage,last_tick_at,completed_at)
   values(historical_id,tid,'QA history',public.bf_room_raid_template(tid),'public',upper(replace(historical_id::text,'-','')),
    case when i=1 then 'defeated' else 'abandoned' end,100,100,case when i=1 then 100 else 0 end,clock_timestamp(),clock_timestamp());
  insert into raid_xp_rooms values(case when i=1 then 'completed' else 'abandoned' end,historical_id,public.bf_room_raid_template(tid));
 end loop;
 historical_id:=gen_random_uuid();
 insert into public.bf_room_raids(id,template_id,title,raid,visibility,code,status,base_hp,max_hp,last_tick_at,summoned)
  values(historical_id,tid,'QA summoned',public.bf_room_raid_template(tid),'private',upper(replace(historical_id::text,'-','')),
   'active',1000000,1000000,clock_timestamp(),true);
 insert into raid_xp_rooms values('summoned',historical_id,public.bf_room_raid_template(tid));
end $test$;
