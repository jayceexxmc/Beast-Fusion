\set ON_ERROR_STOP on
begin;

do $test$
declare
  v_user uuid:=gen_random_uuid();
  v_start jsonb;
  v_run uuid;
  v_preview jsonb;
begin
  if current_database()<>'beast_fusion_test' then
    raise exception 'Disposable test DB required';
  end if;

  insert into auth.users(id,email,raw_user_meta_data)
    values(v_user,'roguelite-boss-relics-'||v_user||'@test.invalid','{"username":"RogueBossRelicsQA"}');
  perform set_config('request.jwt.claim.sub',v_user::text,true);
  perform set_config('bf.golden_roll_suppressed','on',true);
  perform public.initialize_profile();
  insert into public.bf_wallets(user_id,balance) values(v_user,10000)
    on conflict(user_id) do update set balance=10000;

  v_start:=public.bf_roguelite_start(gen_random_uuid());
  v_run:=(v_start->'run'->>'id')::uuid;

  update public.bf_complex_roguelite_runs set level=10,event=null where id=v_run;
  v_preview:=public.bf_roguelite_boss_preview(v_run,10,false);
  if jsonb_array_length(v_preview->'cursed_relics')<>2 then
    raise exception 'A Floor 10 Boss must have two relics.';
  end if;

  update public.bf_complex_roguelite_runs set level=20,event=null where id=v_run;
  v_preview:=public.bf_roguelite_boss_preview(v_run,20,false);
  if jsonb_array_length(v_preview->'cursed_relics')<>4 then
    raise exception 'A Floor 20 Boss must have four relics.';
  end if;

  update public.bf_complex_roguelite_runs set level=9,
    event=jsonb_build_object('id','optional_boss','choices',jsonb_build_array('fight_boss','skip_boss_event'))
    where id=v_run;
  v_preview:=public.bf_roguelite_boss_preview(v_run,9,true);
  if jsonb_array_length(v_preview->'cursed_relics')<>1 then
    raise exception 'An optional Boss before Floor 10 must have one relic.';
  end if;
end
$test$;

rollback;
