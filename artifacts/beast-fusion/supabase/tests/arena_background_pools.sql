begin;
do $$declare admin uuid:=gen_random_uuid();u uuid:=gen_random_uuid();img uuid:=gen_random_uuid();
 path text;target_name text;payload jsonb;r jsonb;id1 uuid;id2 uuid;req uuid;before_n integer;failed boolean;
begin
 insert into auth.users(id,email,raw_user_meta_data)
 select x,x||'@background-pool.test',jsonb_build_object('username','PoolQA'||left(x::text,8)) from unnest(array[admin,u])x;
 insert into public.bf_admin_users(user_id) values(admin);
 path:='backgrounds/'||img||'.png';
 insert into storage.objects(id,bucket_id,name,metadata)
 values(img,'catalog-art',path,'{"mimetype":"image/png","size":2048}');
 perform set_config('request.jwt.claim.sub',admin::text,true);
 foreach target_name in array array['arena_air','arena_water','arena_earth'] loop
  select count(*) into before_n from public.bf_game_backgrounds where target=target_name;
  req:=gen_random_uuid();
  payload:=jsonb_build_object('request_id',req,'target',target_name,'name','Pool one','image_path',path);
  r:=public.bf_admin_background('save',payload);id1:=(r->>'id')::uuid;
  assert id1=req;
  assert(public.bf_admin_background('save',payload)->>'id')::uuid=id1;
  r:=public.bf_admin_background('save',payload||jsonb_build_object('request_id',gen_random_uuid(),'name','Pool two'));
  id2:=(r->>'id')::uuid;
  assert id2<>id1;
  assert(select count(*)=before_n+2 from public.bf_game_backgrounds where target=target_name);
  failed:=false;begin perform public.bf_admin_background('save',payload||'{"name":"Conflicting retry"}');exception when others then failed:=true;end;assert failed;
  perform public.bf_admin_background('save',payload||jsonb_build_object('id',id1,'name','Renamed first'));
  assert(select name='Pool two' from public.bf_game_backgrounds where id=id2);
  assert(select name='Renamed first' from public.bf_game_backgrounds where id=id1);
  failed:=false;begin perform public.bf_admin_background('save',payload||jsonb_build_object('id',id1,'target','blackjack'));exception when others then failed:=true;end;assert failed;
  for i in before_n+3..50 loop
   perform public.bf_admin_background('save',payload||jsonb_build_object('request_id',gen_random_uuid(),'name','Pool '||i));
  end loop;
  assert(select count(*)=50 from public.bf_game_backgrounds where target=target_name);
  failed:=false;begin perform public.bf_admin_background('save',payload||jsonb_build_object('request_id',gen_random_uuid()));exception when others then failed:=true;end;assert failed;
  perform public.bf_admin_background('save',payload||jsonb_build_object('id',id2,'name','Edit at capacity'));
  perform public.bf_admin_background('remove',jsonb_build_object('id',id1));
  assert(select count(*)=49 from public.bf_game_backgrounds where target=target_name);
  assert exists(select 1 from storage.objects where id=img);
 end loop;
 perform set_config('request.jwt.claim.sub',u::text,true);
 assert jsonb_array_length(public.bf_backgrounds())>=147;
 failed:=false;begin perform public.bf_admin_background('remove',jsonb_build_object('id',id2));exception when others then failed:=true;end;assert failed;
 assert not has_table_privilege('authenticated','public.bf_game_backgrounds','INSERT');
 assert not has_table_privilege('authenticated','public.bf_game_backgrounds','UPDATE');
 assert not has_table_privilege('authenticated','public.bf_game_backgrounds','DELETE');
 assert not has_function_privilege('anon','public.bf_admin_background(text,jsonb)','EXECUTE');
 raise notice 'PASS: three arena pools, independent add/edit/remove, stored object retention, retries, conflicts, 50-per-element cap and admin-only writes.';
end $$;
rollback;
