-- Run only in the disposable database clone, never against player data.
begin;
do $test$
declare uid uuid:=gen_random_uuid(); outsider uuid:=gen_random_uuid(); boss uuid; second uuid; event_id uuid;
 p jsonb; r jsonb; before_snapshot jsonb; parent text; own text; other_path text; j jsonb;
begin
 insert into auth.users(id,email,raw_user_meta_data) values(uid,'music-admin@qa.example.test','{"username":"music_admin_qa"}'),
   (outsider,'music-player@qa.example.test','{"username":"music_player_qa"}');
 perform set_config('request.jwt.claim.sub',uid::text,true);
 perform public.initialize_profile();
 insert into public.bf_admin_users(user_id) values(uid);
 insert into storage.buckets(id,name,public) values('catalog-art','catalog-art',true),('arena-music','arena-music',false) on conflict do nothing;
 insert into storage.objects(bucket_id,name,owner_id,metadata) values
   ('catalog-art','catalog/qa-boss-music.png',uid::text,'{"mimetype":"image/png","size":200}');
 own:=uid::text||'/boss.mp3';other_path:=uid::text||'/weekly.mp3';
 insert into storage.objects(bucket_id,name,owner_id,metadata) values
   ('arena-music',own,uid::text,'{"mimetype":"audio/mpeg","size":200}'),
   ('arena-music',other_path,uid::text,'{"mimetype":"audio/mpeg","size":300}');
 insert into public.bf_raid_music_config(singleton,name,path) values(true,'Shared fallback','default.mp3')
   on conflict(singleton) do update set name=excluded.name,path=excluded.path;
 p:=jsonb_build_object('request_id',gen_random_uuid(),'name','QA music boss','available',true,'base_hp',100,
   'parent_identity',null,'standalone_variant',true,'standalone_stats',jsonb_build_object('element','Earth','power',3,'rarity','rare'),
   'variant_label','QA music variant','variant_image_path','catalog/qa-boss-music.png',
   'boosted_elements','[]'::jsonb,'injury_odds','{"fatigued":3,"injured":1.5,"wounded":0.5}'::jsonb,
   'rewards','{"coins":0,"cells":0,"account_xp":0,"pet_xp":0,"pet_pills":0,"cosmetic_key":null}'::jsonb);
 execute 'set local role authenticated';
 r:=public.bf_admin_room_raid_save(p);boss:=(r->>'id')::uuid;
 r:=public.bf_admin_room_raid_save(p||jsonb_build_object('request_id',gen_random_uuid(),'name','QA second music boss','variant_label','QA second music variant'));
 second:=(r->>'id')::uuid;
 execute 'reset role';
 before_snapshot:=public.bf_room_raid_template(boss);
 select 'animal:'||id::text into parent from public.bf_animal_catalog
   where public.bf_variant_parent('animal:'||id::text) is not null limit 1;
 if parent is null then raise exception 'An eligible parent is required for the weekly test fixture';end if;
 p:=jsonb_build_object('request_id',gen_random_uuid(),'week','2028-01-03','boss_identity',parent,
   'boss_image_path','catalog/qa-boss-music.png','prize_parent_identity',parent,'prize_label','QA weekly music',
   'prize_image_path','catalog/qa-boss-music.png','boosted_element',null,'publish',false);
 execute 'set local role authenticated';
 r:=public.bf_admin_raid_save(p);event_id:=(r->>'id')::uuid;
 perform public.bf_admin_raid_boss_music('room',boss,own,'Boss theme');
 perform public.bf_admin_raid_boss_music('room',boss,own,'Boss theme'); -- retry is an idempotent upsert
 j:=public.bf_raid_boss_music_get('room',boss);
 if j->>'path'<>own or j->>'custom'<>'true' then raise exception 'Boss override missing';end if;
 if public.bf_raid_boss_music_get('room',second)->>'custom'<>'false' then raise exception 'A different boss inherited the override';end if;
 perform public.bf_admin_raid_boss_music('weekly',event_id,other_path,'Weekly theme');
 if public.bf_raid_boss_music_get('weekly',event_id)->>'path'<>other_path then raise exception 'Weekly override missing';end if;
 begin
   perform public.bf_admin_raid_boss_music('room',boss,outsider::text||'/unowned.mp3','Bad');
   raise exception 'Unexpected owner acceptance';
 exception when others then if sqlerrm='Unexpected owner acceptance' then raise;end if;end;
 begin
   perform public.bf_admin_raid_boss_music('room',boss,uid::text||'/missing.mp3','Bad');
   raise exception 'Unexpected missing upload acceptance';
 exception when others then if sqlerrm='Unexpected missing upload acceptance' then raise;end if;end;
 execute 'reset role';
 if public.bf_room_raid_template(boss)<>before_snapshot then raise exception 'Music rewrote boss or reward stats';end if;
 perform set_config('request.jwt.claim.sub',outsider::text,true);
 execute 'set local role authenticated';
 if public.bf_raid_boss_music_get('room',boss)->>'path'<>own
   or not public.bf_raid_boss_music_path_allowed(own) then raise exception 'Public boss track unavailable to players';end if;
 begin
   perform public.bf_admin_raid_boss_music('room',boss,null,null);
   raise exception 'Unexpected player write acceptance';
 exception when others then if sqlerrm='Unexpected player write acceptance' then raise;end if;end;
 begin
   perform public.bf_raid_boss_music_get('weekly',event_id);
   raise exception 'Unexpected draft music disclosure';
 exception when others then if sqlerrm='Unexpected draft music disclosure' then raise;end if;end;
 execute 'reset role';
 perform set_config('request.jwt.claim.sub',uid::text,true);
 execute 'set local role authenticated';
 perform public.bf_admin_raid_boss_music('room',boss,null,null);
 if public.bf_raid_boss_music_get('room',boss)->>'custom'<>'false' then raise exception 'Clear did not restore shared music';end if;
 if public.bf_raid_boss_music_get('weekly',event_id)->>'path'<>other_path then raise exception 'Clearing room music changed weekly music';end if;
 execute 'reset role';
 if (select count(*) from public.bf_raid_boss_music where raid_event_id=event_id)<>1 then raise exception 'Retry duplicated soundtrack';end if;
 raise notice 'PASS: room/weekly isolation, shared fallback, admin-only writes, draft privacy, upload validation, replay-safe saves, storage access and unchanged boss/reward snapshots.';
end $test$;
rollback;
