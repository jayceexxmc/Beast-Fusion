begin;
do $test$
declare
  admin_id uuid:=gen_random_uuid();
  player_id uuid:=gen_random_uuid();
  image_a uuid:=gen_random_uuid();
  image_b uuid:=gen_random_uuid();
  path_a text;
  path_b text;
  first_id uuid;
  second_id uuid;
  care_id uuid;
  result jsonb;
  payload jsonb;
  failed boolean;
  i integer;
begin
  insert into auth.users(id,email,raw_user_meta_data)
    values
      (admin_id,admin_id||'@hub-backgrounds.test',jsonb_build_object('username','HubAdmin'||left(admin_id::text,8))),
      (player_id,player_id||'@hub-backgrounds.test',jsonb_build_object('username','HubPlayer'||left(player_id::text,8)));
  insert into public.bf_admin_users(user_id) values(admin_id);

  path_a:='backgrounds/'||image_a||'.png';
  path_b:='backgrounds/'||image_b||'.webp';
  insert into storage.objects(id,bucket_id,name,metadata) values
    (image_a,'catalog-art',path_a,'{"mimetype":"image/png","size":2048}'),
    (image_b,'catalog-art',path_b,'{"mimetype":"image/webp","size":4096}');

  perform set_config('request.jwt.claim.sub',player_id::text,true);
  assert public.bf_backgrounds()='[]'::jsonb;
  failed:=false;
  begin
    perform public.bf_admin_background('save',jsonb_build_object(
      'request_id',gen_random_uuid(),'target','hub_bible','name','Private upload','image_path',path_a));
  exception when others then failed:=true;
  end;
  assert failed;

  perform set_config('request.jwt.claim.sub',admin_id::text,true);
  result:=public.bf_admin_background('save',jsonb_build_object(
    'request_id',gen_random_uuid(),'target','hub_bible','name','Quiet library','image_path',path_a));
  first_id:=(result->>'id')::uuid;
  assert (select not is_active from public.bf_game_backgrounds where id=first_id);
  assert (result->'backgrounds'->0->>'is_active')::boolean=false;
  result:=public.bf_admin_background('save',jsonb_build_object(
    'request_id',gen_random_uuid(),'target','hub_bible','name','Window light','image_path',path_b));
  second_id:=(result->>'id')::uuid;

  result:=public.bf_admin_background('activate',jsonb_build_object('id',first_id));
  assert (select is_active from public.bf_game_backgrounds where id=first_id);
  assert public.bf_admin_background('activate',jsonb_build_object('id',second_id))->>'id'=second_id::text;
  assert (select count(*)=1 from public.bf_game_backgrounds where target='hub_bible' and is_active);
  assert (select not is_active from public.bf_game_backgrounds where id=first_id);
  assert (select is_active from public.bf_game_backgrounds where id=second_id);

  result:=public.bf_admin_background('save',jsonb_build_object(
    'request_id',gen_random_uuid(),'target','hub_care_den','name','Fern glade','image_path',path_a));
  care_id:=(result->>'id')::uuid;
  perform public.bf_admin_background('activate',jsonb_build_object('id',care_id));
  assert (select is_active from public.bf_game_backgrounds where id=care_id);
  assert (select is_active from public.bf_game_backgrounds where id=second_id);

  perform public.bf_admin_background('deactivate',jsonb_build_object('id',second_id));
  assert (select not is_active from public.bf_game_backgrounds where id=second_id);
  assert (select count(*)=0 from public.bf_game_backgrounds where target='hub_bible' and is_active);
  failed:=false;
  begin
    perform public.bf_admin_background('activate',jsonb_build_object('id',(select id from public.bf_game_backgrounds where target='youknow' limit 1)));
  exception when others then failed:=true;
  end;
  assert failed;

  perform public.bf_admin_background('activate',jsonb_build_object('id',first_id));
  perform public.bf_admin_background('remove',jsonb_build_object('id',first_id));
  assert (select count(*)=0 from public.bf_game_backgrounds where target='hub_bible' and is_active);
  assert exists(select 1 from storage.objects where name=path_a);

  -- New rows are bounded per hub; already uploaded images remain shared objects.
  for i in 1..50 loop
    perform public.bf_admin_background('save',jsonb_build_object(
      'request_id',gen_random_uuid(),'target','hub_market','name','Market scene '||i,'image_path',path_a));
  end loop;
  failed:=false;
  begin
    perform public.bf_admin_background('save',jsonb_build_object(
      'request_id',gen_random_uuid(),'target','hub_market','name','Market scene 51','image_path',path_a));
  exception when others then failed:=true;
  end;
  assert failed;

  assert has_function_privilege('authenticated','public.bf_backgrounds()','EXECUTE');
  assert not has_function_privilege('anon','public.bf_backgrounds()','EXECUTE');
  assert not has_table_privilege('authenticated','public.bf_game_backgrounds','INSERT');
  assert not has_table_privilege('authenticated','public.bf_game_backgrounds','UPDATE');
  assert not has_table_privilege('authenticated','public.bf_game_backgrounds','DELETE');
  raise notice 'PASS: hub images default inactive, admin activation is exclusive per hub, hubs are independent, deactivation/removal restore fallback, uploads remain stored, and the per-hub limit is enforced.';
end $test$;
rollback;
