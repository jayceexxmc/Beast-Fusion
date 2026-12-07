\set ON_ERROR_STOP on
do $fixture$
declare
  v_user uuid:='73200000-0000-0000-0000-000000000001';
  v_run uuid;
begin
  insert into auth.users(id,email,raw_user_meta_data)
  values(v_user,'roguelite-wild-card@game.test','{"username":"Wild Card Preview Test"}');
  perform set_config('request.jwt.claim.sub',v_user::text,true);
  perform public.initialize_profile();

  insert into public.bf_complex_roguelite_runs(user_id,level)
  values(v_user,1)
  returning id into v_run;

  insert into public.bf_roguelite_encounter_sets(run_id,level,choices)
  values(v_run,1,jsonb_build_array(
    jsonb_build_object(
      'id',gen_random_uuid(),'name','Standard test bot','difficulty','Standard',
      'boss',false,'pack_reward',null,'card_reward',null,
      'event',jsonb_build_object(
        'id','nonexclusive_card','title','Wild Encounter',
        'description','A new non-exclusive animal joins your run and permanent collection.'
      )
    ),
    jsonb_build_object(
      'id',gen_random_uuid(),'name','Elite test bot','difficulty','Elite',
      'boss',false,'pack_reward',null,'card_reward',null,
      'event',jsonb_build_object(
        'id','nonexclusive_card','title','Wild Encounter',
        'description','A new non-exclusive animal joins your run and permanent collection.'
      )
    )
  ));
end
$fixture$;
