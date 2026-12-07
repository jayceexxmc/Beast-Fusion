-- Disposable clone only. Fixtures and deterministic random rolls roll back.
begin;
do $test$
declare uid uuid:=gen_random_uuid(); second_admin uuid:=gen_random_uuid(); outsider uuid:=gen_random_uuid();
 sticker text:='custom-sticker-'||gen_random_uuid(); image text; normal text:='qa216-normal'; p jsonb; saved jsonb; reward jsonb; room uuid; template_id_value uuid; snapshot jsonb; i integer; j jsonb; replay jsonb;
begin
 insert into auth.users(id,email,raw_user_meta_data) values
   (uid,'raid-cosmetic-admin@qa.example.test','{"username":"raid_cosmetic_admin"}'),
   (second_admin,'raid-cosmetic-admin2@qa.example.test','{"username":"raid_cosmetic_admin2"}'),
   (outsider,'raid-cosmetic-player@qa.example.test','{"username":"raid_cosmetic_player"}');
 perform set_config('request.jwt.claim.sub',uid::text,true);
 perform public.initialize_profile();
 insert into public.bf_admin_users(user_id) values(uid),(second_admin);
 insert into storage.buckets(id,name,public) values('card-stickers','card-stickers',true),('catalog-art','catalog-art',true) on conflict do nothing;
 image:='admin/'||uid||'/'||gen_random_uuid()||'.png';
 insert into storage.objects(bucket_id,name,owner_id,metadata) values
   ('card-stickers',image,uid::text,'{"mimetype":"image/png","size":200}'),
   ('catalog-art','catalog/qa216-boss.png',uid::text,'{"mimetype":"image/png","size":200}');
 execute 'set local role authenticated';
 j:=public.bf_admin_card_sticker_save(jsonb_build_object('key',sticker,'display_name','QA exclusive','image_path',image,'exclusive',true));
 if j->>'exclusive'<>'true' then raise exception 'Exclusive flag not persisted';end if;
 -- Another admin can edit an already-published image without re-uploading it.
 perform set_config('request.jwt.claim.sub',second_admin::text,true);
 perform public.bf_admin_card_sticker_save(jsonb_build_object('key',sticker,'display_name','QA renamed','image_path',image,'exclusive',false));
 execute 'reset role';
 if (select exclusive from public.bf_cosmetic_catalog where key=sticker) then raise exception 'Could not remove exclusive flag';end if;
 perform set_config('request.jwt.claim.sub',uid::text,true);
 execute 'set local role authenticated';
 perform public.bf_admin_card_sticker_save(jsonb_build_object('key',sticker,'display_name','QA exclusive','image_path',image,'exclusive',true));
 perform public.bf_admin_card_sticker_save(jsonb_build_object('key',sticker,'display_name','QA legacy edit','image_path',image));
 execute 'reset role';
 if not(select exclusive from public.bf_cosmetic_catalog where key=sticker) then raise exception 'Legacy edit silently removed exclusivity';end if;
 perform set_config('request.jwt.claim.sub',outsider::text,true);
 execute 'set local role authenticated';
 begin
   perform public.bf_admin_card_sticker_save(jsonb_build_object('key',sticker,'display_name','Unauthorized','image_path',image,'exclusive',false));
   raise exception 'Unexpected player write';
 exception when others then if sqlerrm='Unexpected player write' then raise;end if;end;
 execute 'reset role';
 perform set_config('request.jwt.claim.sub',uid::text,true);
 insert into public.bf_cosmetic_catalog(key,kind,name,symbol) values('chainmail','border','QA Chainmail','*') on conflict do nothing;
 update public.bf_cosmetic_catalog set exclusive=true;
 insert into public.bf_cosmetic_catalog(key,kind,name,symbol) values(normal,'sticker','QA normal','*');
 -- Force the bonus-chance gate; leave pool selection itself untouched.
 execute $fn$create or replace function public.bf_random_int(p_limit integer) returns integer language sql volatile as 'select 0'$fn$;
 for i in 1..12 loop
   j:=public.bf_explore_cosmetic(uid,gen_random_uuid());
   if j->>'key' is distinct from normal then raise exception 'A random drop included an exclusive cosmetic';end if;
 end loop;
 if (public.bf_reward_odds_pre_variants()#>>'{cosmetics,count}')::integer<>1 then raise exception 'Drop odds included exclusive styles';end if;
 reward:=jsonb_build_object('coins',5,'cells',0,'account_xp',0,'pet_xp',0,'pet_pills',0,
   'cosmetic_keys',jsonb_build_array('chainmail',sticker,normal));
 p:=jsonb_build_object('request_id',gen_random_uuid(),'name','QA multiple cosmetics','available',true,'base_hp',100,
   'parent_identity',null,'standalone_variant',true,'standalone_stats',jsonb_build_object('element','Earth','power',3,'rarity','rare'),
   'variant_label','QA cosmetic reward card','variant_image_path','catalog/qa216-boss.png','boosted_elements','[]'::jsonb,
   'injury_odds','{"fatigued":3,"injured":1.5,"wounded":0.5}'::jsonb,'rewards',reward);
 execute 'set local role authenticated';
 saved:=public.bf_admin_room_raid_save(p);template_id_value:=(saved->>'id')::uuid;
 if public.bf_admin_room_raid_save(p)<>saved then raise exception 'Create replay changed result';end if;
 if (public.bf_admin_room_raid_catalog()->>'multiple_cosmetics')<>'true' then raise exception 'UI capability flag missing';end if;
 execute 'reset role';
 snapshot:=public.bf_room_raid_template(template_id_value);
 if jsonb_array_length(snapshot#>'{rewards,cosmetic_keys}')<>3 then raise exception 'Snapshot lost rewards';end if;
 room:=gen_random_uuid();
 insert into public.bf_room_raids(id,template_id,title,raid,visibility,code,host_id,status,base_hp,max_hp,total_damage,last_tick_at,completed_at)
   values(room,template_id_value,'QA completed raid',snapshot,'public',upper(substr(replace(room::text,'-',''),1,8)),uid,'defeated',100,100,100,clock_timestamp(),clock_timestamp());
 insert into public.bf_room_raid_awards(room_id,user_id) values(room,uid);
 j:=public.bf_room_raid_claim_reward(room,uid);
 if jsonb_array_length(j#>'{reward,cosmetic_keys}')<>3 then raise exception 'Receipt omitted rewards';end if;
 if (select count(*) from public.bf_cosmetic_items where user_id=uid and source_exploration in(
   md5('room-raid-cosmetic:'||room||':chainmail')::uuid,md5('room-raid-cosmetic:'||room||':'||sticker)::uuid,md5('room-raid-cosmetic:'||room||':'||normal)::uuid))<>3 then
   raise exception 'Raid did not grant all three cosmetics, including the exclusive sticker';end if;
 replay:=public.bf_room_raid_claim_reward(room,uid);
 if replay->>'already_applied'<>'true' then raise exception 'Claim replay not recognized';end if;
 if (select count(*) from public.bf_cosmetic_items where user_id=uid and key=sticker)<>1 then raise exception 'Claim replay duplicated exclusive reward';end if;
 execute 'set local role authenticated';
 -- Old editors must not erase extra rewards they do not understand.
 begin
   perform public.bf_admin_room_raid_save(p||jsonb_build_object('id',template_id_value,'request_id',gen_random_uuid(),'rewards',(reward-'cosmetic_keys')||jsonb_build_object('cosmetic_key','chainmail')));
   raise exception 'Unexpected legacy overwrite';
 exception when others then if sqlerrm='Unexpected legacy overwrite' then raise;end if;end;
 perform public.bf_admin_room_raid_save(p||jsonb_build_object('id',template_id_value,'request_id',gen_random_uuid(),'rewards',reward||'{"cosmetic_keys":[]}'::jsonb));
 execute 'reset role';
 if jsonb_array_length((select rewards->'cosmetic_keys' from public.bf_room_raid_catalog where id=template_id_value))<>0 then raise exception 'Cannot clear reward list';end if;
 if (select raid from public.bf_room_raids where id=room)<>snapshot then raise exception 'Template edit changed a frozen raid snapshot';end if;
 if public.bf_room_raid_cosmetic_rewards('{"cosmetic_key":"chainmail"}')->'cosmetic_keys'<>'["chainmail"]'::jsonb then raise exception 'Legacy reward compatibility lost';end if;
 begin
   perform public.bf_room_raid_cosmetic_rewards('{"cosmetic_keys":["chainmail","chainmail"]}');
   raise exception 'Unexpected duplicate acceptance';
 exception when others then if sqlerrm='Unexpected duplicate acceptance' then raise;end if;end;
 begin
   perform public.bf_room_raid_cosmetic_rewards('{"cosmetic_keys":["missing-qa-style"]}');
   raise exception 'Unexpected unknown acceptance';
 exception when others then if sqlerrm='Unexpected unknown acceptance' then raise;end if;end;
 raise notice 'PASS multi-cosmetic grants, exclusive-drop exclusion, odds, admin edits, legacy/retry compatibility, clearing rewards and frozen snapshots.';
end $test$;
rollback;
