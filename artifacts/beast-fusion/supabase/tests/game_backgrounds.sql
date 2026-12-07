begin;
do $test$
declare admin uuid:=gen_random_uuid();u uuid:=gen_random_uuid();img uuid:=gen_random_uuid();req uuid:=gen_random_uuid();
 path text;other_path text;payload jsonb;r jsonb;bid uuid;arena_id uuid;failed boolean;category text;i integer;
begin
 insert into auth.users(id,email,raw_user_meta_data)
 select x,x||'@background.game.test',jsonb_build_object('username','BackdropQA'||left(x::text,8)) from unnest(array[admin,u])x;
 insert into public.bf_admin_users(user_id) values(admin);
 path:='backgrounds/'||img||'.png';other_path:='backgrounds/'||gen_random_uuid()||'.webp';
 insert into storage.objects(id,bucket_id,name,metadata) values
  (img,'catalog-art',path,'{"mimetype":"image/png","size":2048}'),
  (gen_random_uuid(),'catalog-art',other_path,'{"mimetype":"image/webp","size":4096}');
 payload:=jsonb_build_object('request_id',req,'target','youknow','name','Card table','image_path',path);
 perform set_config('request.jwt.claim.sub',u::text,true);
 assert public.bf_backgrounds()='[]'::jsonb;
 failed:=false;begin perform public.bf_admin_background('save',payload);exception when others then failed:=true;end;assert failed;
 perform set_config('request.jwt.claim.sub',admin::text,true);
 r:=public.bf_admin_background('save',payload);bid:=(r->>'id')::uuid;
 assert jsonb_array_length(r->'backgrounds')=1;
 assert(public.bf_admin_background('save',payload)->>'id')::uuid=bid;
 assert(select count(*)=1 from public.bf_game_backgrounds where target='youknow');
 failed:=false;begin perform public.bf_admin_background('save',payload||'{"name":"Different"}');exception when others then failed:=true;end;assert failed;
 r:=public.bf_admin_background('save',payload||jsonb_build_object('id',bid,'name','Updated table','image_path',other_path));
 assert r->'backgrounds'->0->>'name'='Updated table';
 assert exists(select 1 from storage.objects where name=path); -- No old image deletion.
 foreach category in array array['arena_air','arena_water','arena_earth','blackjack'] loop
  r:=public.bf_admin_background('save',jsonb_build_object('request_id',gen_random_uuid(),'target',category,'name',category,'image_path',path));
 end loop;
 select id into arena_id from public.bf_game_backgrounds where target='arena_water';
 r:=public.bf_admin_background('save',jsonb_build_object('request_id',gen_random_uuid(),'target','arena_water','name','New ocean','image_path',other_path));
 assert(r->>'id')::uuid=arena_id;
 assert(select count(*)=1 from public.bf_game_backgrounds where target='arena_water');
 assert(select image_path=other_path from public.bf_game_backgrounds where id=arena_id);
 -- Missing object, invalid type/size, invalid target and cross-category edit.
 failed:=false;begin perform public.bf_admin_background('save',payload||jsonb_build_object('request_id',gen_random_uuid(),'image_path','backgrounds/'||gen_random_uuid()||'.png'));exception when others then failed:=true;end;assert failed;
 update storage.objects set metadata='{"mimetype":"text/html","size":200}' where name=path;
 failed:=false;begin perform public.bf_admin_background('save',payload||jsonb_build_object('request_id',gen_random_uuid()));exception when others then failed:=true;end;assert failed;
 update storage.objects set metadata='{"mimetype":"image/png","size":8388609}' where name=path;
 failed:=false;begin perform public.bf_admin_background('save',payload||jsonb_build_object('request_id',gen_random_uuid()));exception when others then failed:=true;end;assert failed;
 update storage.objects set metadata='{"mimetype":"image/png","size":2048}' where name=path;
 failed:=false;begin perform public.bf_admin_background('save',payload||'{"target":"war"}');exception when others then failed:=true;end;assert failed;
 failed:=false;begin perform public.bf_admin_background('save',payload||jsonb_build_object('id',arena_id));exception when others then failed:=true;end;assert failed;
 for i in 2..50 loop
  perform public.bf_admin_background('save',payload||jsonb_build_object('request_id',gen_random_uuid(),'name','Table '||i));
 end loop;
 failed:=false;begin perform public.bf_admin_background('save',payload||jsonb_build_object('request_id',gen_random_uuid()));exception when others then failed:=true;end;assert failed;
 assert(public.bf_admin_background('save',payload||jsonb_build_object('id',bid,'name','Rename at capacity'))->>'id')::uuid=bid;
 perform set_config('request.jwt.claim.sub',u::text,true);
 assert jsonb_array_length(public.bf_backgrounds())=54;
 failed:=false;begin perform public.bf_admin_background('remove',jsonb_build_object('id',bid));exception when others then failed:=true;end;assert failed;
 perform set_config('request.jwt.claim.sub',admin::text,true);
 perform public.bf_admin_background('remove',jsonb_build_object('id',bid));
 assert not exists(select 1 from public.bf_game_backgrounds where id=bid);
 assert exists(select 1 from storage.objects where name=other_path);
 assert not has_table_privilege('authenticated','public.bf_game_backgrounds','INSERT');
 assert not has_table_privilege('authenticated','public.bf_game_backgrounds','UPDATE');
 assert not has_table_privilege('authenticated','public.bf_game_backgrounds','DELETE');
 assert not has_function_privilege('anon','public.bf_backgrounds()','EXECUTE');
 perform set_config('request.jwt.claim.sub','',true);
 failed:=false;begin perform public.bf_backgrounds();exception when others then failed:=true;end;assert failed;
 raise notice 'PASS: admin background CRUD, retries, three unique biome slots, minigame pools, upload validation, capacity, player read-only permissions and old object retention.';
end $test$;
rollback;
