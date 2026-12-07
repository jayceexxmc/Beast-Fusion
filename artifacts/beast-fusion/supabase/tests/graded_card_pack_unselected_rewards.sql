\set ON_ERROR_STOP on
begin;
set local statement_timeout = '60s';

do $guard$
begin
  if current_database() <> 'beast_fusion_test' then
    raise exception 'Disposable database required';
  end if;
end
$guard$;

do $test$
declare
  v_user uuid := gen_random_uuid();
  v_request uuid := gen_random_uuid();
  v_result jsonb;
  v_grade smallint;
  v_counts integer[];
begin
  insert into auth.users(id, email, raw_user_meta_data)
  values (
    v_user,
    'untargeted-graded-pack-' || v_user::text || '@game.test',
    jsonb_build_object('username', 'UntargetedGrade' || substr(replace(v_user::text, '-', ''), 1, 8))
  );
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  perform public.initialize_profile();

  insert into public.bf_crate_inventory(user_id, crate_key, quantity)
  values (v_user, 'graded_card', 1)
  on conflict (user_id, crate_key) do update
  set quantity = public.bf_crate_inventory.quantity + excluded.quantity;

  v_result := public.bf_open_crate_inventory_item(v_request, 'graded_card', false);
  v_grade := (v_result #>> '{opening,cards,0,bfa_grade}')::smallint;
  assert v_grade between 1 and 10,
    'A rewarded graded pack without a saved target should still open and award a valid grade';
  assert (select quantity = 0 from public.bf_crate_inventory
    where user_id = v_user and crate_key = 'graded_card'),
    'Opening an untargeted rewarded pack should consume its generic inventory item';

  v_result := public.bf_open_crate_inventory_item(v_request, 'graded_card', false);
  assert coalesce((v_result #> '{change,already_applied}')::boolean, false),
    'Retrying an untargeted rewarded pack should replay its saved opening';
  assert (select count(*) = 1 from public.bf_crate_inventory_opens
    where user_id = v_user and request_id = v_request),
    'An untargeted graded-pack retry should not create another opening';

  select array_agg(grade_count order by grade)
  into v_counts
  from (
    select grade, count(*)::integer as grade_count
    from generate_series(1, 10000) as samples(sample_index)
      cross join lateral (
        select public.bf_graded_card_pack_draw_grade(
          case when samples.sample_index = 0 then 1::smallint else null::smallint end
        ) as grade
      ) draw
    group by grade
  ) distribution;
  assert cardinality(v_counts) = 10
    and (select min(sample_count) from unnest(v_counts) as samples(sample_count)) between 850 and 1150
    and (select max(sample_count) from unnest(v_counts) as samples(sample_count)) between 850 and 1150,
    'Untargeted graded-pack draws should be uniformly distributed across all ten grades';
end
$test$;

rollback;
