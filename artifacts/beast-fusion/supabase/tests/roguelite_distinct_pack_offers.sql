\set ON_ERROR_STOP on
begin;
do $test$
declare
  v_user uuid:='72600000-0000-0000-0000-000000000001';
  v_run uuid;
  v_state jsonb;
  v_result jsonb;
  v_floor integer;
  v_pack_count integer;
  v_distinct_count integer;
  v_found boolean:=false;
begin
  if current_database()<>'beast_fusion_test' then raise exception 'Disposable database only.'; end if;
  insert into auth.users(id,email,raw_user_meta_data)
    values(v_user,'roguelite-pack-variety@game.test','{"username":"Pack Variety Test"}');
  perform set_config('request.jwt.claim.sub',v_user::text,true);
  perform public.initialize_profile();
  insert into public.bf_wallets(user_id,balance) values(v_user,100000)
    on conflict(user_id) do update set balance=100000;

  v_result:=public.bf_roguelite_start(gen_random_uuid());
  v_run:=(v_result#>>'{run,id}')::uuid;
  update public.bf_complex_roguelite_runs
  set shop='[
    {"id":"variety_pack_a","name":"Variety Pack A","kind":"pack","visual_id":"wild_pack"},
    {"id":"variety_pack_b","name":"Variety Pack B","kind":"pack","visual_id":"wild_pack"},
    {"id":"variety_pack_c","name":"Variety Pack C","kind":"pack","visual_id":"wild_pack"}
  ]'::jsonb
  where id=v_run;

  for v_floor in 1..9 loop
    update public.bf_complex_roguelite_runs set level=v_floor where id=v_run;
    v_state:=public.bf_roguelite_encounters();
    select count(*) filter (where choice->'pack_reward' is not null
        and choice->'pack_reward'<>'null'::jsonb),
      count(distinct choice->'pack_reward'->>'id') filter (where choice->'pack_reward' is not null
        and choice->'pack_reward'<>'null'::jsonb)
    into v_pack_count,v_distinct_count
    from jsonb_array_elements(v_state->'choices') choice;
    if v_pack_count>=2 then
      if v_pack_count<>v_distinct_count then
        raise exception 'Encounter options repeated a pack even though unused packs remained.';
      end if;
      v_found:=true;
      exit;
    end if;
  end loop;

  if not v_found then raise exception 'Could not exercise multiple pack offers in the fixture.'; end if;
  if position('roguelite_distinct_packs_726' in
    pg_get_functiondef('public.bf_roguelite_encounters()'::regprocedure))=0 then
    raise exception 'The distinct-pack preference is missing from the encounter generator.';
  end if;
end
$test$;
rollback;
