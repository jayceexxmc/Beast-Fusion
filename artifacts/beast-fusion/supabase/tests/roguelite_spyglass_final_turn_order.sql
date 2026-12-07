\set ON_ERROR_STOP on
begin;

do $test$
declare
  v_user uuid:=gen_random_uuid();
  v_start jsonb;
  v_prepared jsonb;
  v_run uuid;
  v_match uuid;
  v_version integer;
  v_bot_submitted boolean;
  v_player_submit jsonb;
begin
  if current_database()<>'beast_fusion_test' then
    raise exception 'Disposable test DB required';
  end if;

  insert into auth.users(id,email,raw_user_meta_data)
    values(v_user,'roguelite-spyglass-'||v_user||'@test.invalid','{"username":"RogueSpyglassQA"}');
  perform set_config('request.jwt.claim.sub',v_user::text,true);
  perform set_config('bf.golden_roll_suppressed','on',true);
  perform public.initialize_profile();
  insert into public.bf_wallets(user_id,balance) values(v_user,10000)
    on conflict(user_id) do update set balance=10000;

  v_start:=public.bf_roguelite_start(gen_random_uuid());
  v_run:=(v_start->'run'->>'id')::uuid;
  v_prepared:=public.bf_roguelite_prepare_battle(gen_random_uuid());
  v_match:=(v_prepared->'battle'->>'match_id')::uuid;
  if v_run is null or v_match is null then
    raise exception 'Could not prepare a Roguelite bot match.';
  end if;

  update public.bf_complex_matches
  set status='planning',
      state=jsonb_build_object(
        'turn',6,
        'turnLimit',6,
        'roguelite',jsonb_build_object(
          'playerRelics',jsonb_build_array(jsonb_build_object('id','battlefield_compass'))
        )
      ),
      host_plan=null,
      guest_plan=null,
      turn_deadline_at=null,
      version=version+1
  where id=v_match;
  select version into v_version from public.bf_complex_matches where id=v_match;

  v_bot_submitted:=public.bf_complex_match_bot_submit(v_match,v_version,'[]'::jsonb);
  if not v_bot_submitted or not exists(
    select 1 from public.bf_complex_matches
    where id=v_match and status='planning' and host_plan is null
      and guest_plan='[]'::jsonb and version=v_version+1
  ) then
    raise exception 'Spyglass must save the hidden bot plan while leaving the player turn open.';
  end if;

  select version into v_version from public.bf_complex_matches where id=v_match;
  v_player_submit:=public.bf_complex_match_submit(v_user,v_match,v_version,'[]'::jsonb);
  if v_player_submit->>'status'<>'resolving'
    or not exists(select 1 from public.bf_complex_matches where id=v_match
      and host_plan='[]'::jsonb and guest_plan='[]'::jsonb) then
    raise exception 'The player plan must begin resolving against the saved Spyglass placements.';
  end if;

  update public.bf_complex_matches
  set status='planning',
      state=jsonb_set(state,'{roguelite,playerRelics}','[]'::jsonb,true),
      host_plan=null,
      guest_plan=null,
      version=version+1
  where id=v_match;
  select version into v_version from public.bf_complex_matches where id=v_match;
  v_bot_submitted:=public.bf_complex_match_bot_submit(v_match,v_version,'[]'::jsonb);
  if v_bot_submitted or exists(select 1 from public.bf_complex_matches
      where id=v_match and guest_plan is not null) then
    raise exception 'A bot must not pre-plan before the player without Spyglass.';
  end if;

  update public.bf_complex_matches
  set state=jsonb_set(
        jsonb_set(state,'{roguelite,playerRelics}','[{"id":"battlefield_compass"}]'::jsonb,true),
        '{turn}','5'::jsonb,true
      ),
      version=version+1
  where id=v_match;
  select version into v_version from public.bf_complex_matches where id=v_match;
  v_bot_submitted:=public.bf_complex_match_bot_submit(v_match,v_version,'[]'::jsonb);
  if v_bot_submitted then
    raise exception 'Spyglass must not reveal bot placements before the final turn.';
  end if;
end
$test$;

rollback;
