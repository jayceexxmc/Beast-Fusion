begin;
set local statement_timeout='45s';

create or replace function public.bf_random_int(p_limit integer)
returns integer language sql volatile set search_path=public,pg_temp as $$
  select greatest(0,p_limit-1)
$$;

do $test$
declare
  v_user uuid:=gen_random_uuid();
  v_backfilled_progress integer;
  v_backfilled_packs bigint;
  v_run uuid;
  v_active_run uuid;
  v_catalog uuid;
  v_ability text;
  v_turn uuid:=gen_random_uuid();
  v_request uuid;
  v_result jsonb;
  v_retry jsonb;
  v_state jsonb;
  v_error boolean;
  v_points integer;
  v_card uuid;
begin
  select rp_toward_pack,packs_ready into v_backfilled_progress,v_backfilled_packs
  from public.bf_fakimal_rogue_progress
  where user_id='81100000-0000-0000-0000-000000000001';
  if v_backfilled_progress<>150 or v_backfilled_packs<>3 then
    raise exception 'Existing RP remainder above 500 must become one ready pack without losing the remainder.';
  end if;

  insert into auth.users(id,email,raw_user_meta_data)
    values(v_user,v_user::text||'@rogue-progress.test','{"username":"Rogue Progress Test"}');
  perform set_config('request.jwt.claim.sub',v_user::text,true);
  perform public.initialize_profile();
  insert into public.bf_complex_roguelite_runs(user_id,status,rogue_points)
    values(v_user,'complete',0) returning id into v_run;

  perform public.bf_roguelite_award_points(v_run,400,'fakimal-progress-test:first');
  perform public.bf_roguelite_award_points(v_run,200,'fakimal-progress-test:second');
  perform public.bf_roguelite_award_points(v_run,200,'fakimal-progress-test:second');
  v_state:=public.bf_fakimal_shop_state();
  if (v_state#>>'{roguelite_progress,total_rp_earned}')::bigint<>600
    or (v_state#>>'{roguelite_progress,rp_toward_pack}')::integer<>100
    or (v_state#>>'{roguelite_progress,packs_ready}')::bigint<>1 then
    raise exception 'RP across calls must unlock one pack and preserve the remainder: %',v_state; end if;

  perform public.bf_roguelite_award_points(v_run,500,'turn:'||v_turn::text||':1');
  v_state:=public.bf_fakimal_shop_state();
  if (v_state#>>'{roguelite_progress,total_rp_earned}')::bigint<>600 then
    raise exception 'Unsettled turn RP must not count toward permanent progress.'; end if;
  perform public.bf_fakimal_record_rogue_rp(v_user,'settled-turn-rp:'||v_turn::text,200);
  v_state:=public.bf_fakimal_shop_state();
  if (v_state#>>'{roguelite_progress,total_rp_earned}')::bigint<>800
    or (v_state#>>'{roguelite_progress,rp_toward_pack}')::integer<>300
    or (v_state#>>'{roguelite_progress,packs_ready}')::bigint<>1 then
    raise exception 'Settled turn RP must carry across runs: %',v_state; end if;

  select f.id into v_catalog from public.bf_fakimal_catalog f
    where f.rarity<>'one_of_one' and f.complex_ability_id is not null
      and coalesce(f.animated_image_path,f.still_image_path,f.image_path) is not null
      and not exists(select 1 from public.bf_fakimal_unique_claims claimed where claimed.catalog_id=f.id)
    limit 1;
  if v_catalog is null then
    select a.id into v_ability from public.bf_complex_ability_catalog a
      where not exists(select 1 from public.bf_fakimal_catalog f where f.complex_ability_id=a.id)
      order by a.id limit 1;
    if v_ability is null then raise exception 'No ability is available to create a Fakimal pack test fixture.'; end if;
    insert into public.bf_fakimal_catalog(name,element,power,rarity,complex_ability_id,image_path,
      created_by,create_request)
    values('Rogue Progress Test Fakimal','Air',4,'rare',v_ability,'test/rogue-progress.webp',
      v_user,gen_random_uuid())
    returning id into v_catalog;
  end if;
  v_points:=(select rogue_points from public.bf_complex_roguelite_runs where id=v_run);
  v_request:=gen_random_uuid();
  v_result:=public.bf_buy_fakimal_pack(v_request,'rp');
  v_card:=(v_result#>>'{purchase,card,id}')::uuid;
  if (v_result#>>'{purchase,cost}')::integer<>0
    or (v_result#>>'{state,roguelite_progress,packs_ready}')::bigint<>0
    or (v_result#>>'{state,roguelite_progress,rp_toward_pack}')::integer<>300
    or (v_result#>>'{state,denominator}')::integer<>7677 then
    raise exception 'Claiming a ready pack must cost no RP, preserve remainder and lower odds by 100: %',v_result; end if;
  if (select rogue_points from public.bf_complex_roguelite_runs where id=v_run)<>v_points then
    raise exception 'Claiming a progress pack must not deduct run RP.'; end if;
  v_retry:=public.bf_buy_fakimal_pack(v_request,'rp');
  if v_retry->'purchase'<>v_result->'purchase'
    or (v_retry#>>'{state,roguelite_progress,packs_ready}')::bigint<>0 then
    raise exception 'Retrying a claimed progress pack must not consume another unlock.'; end if;
  v_error:=false;
  begin
    perform public.bf_buy_fakimal_pack(gen_random_uuid(),'rp');
  exception when others then
     v_error:=position('Earn 500 Rogue Points' in sqlerrm)>0;
  end;
  if not v_error then raise exception 'A pack must not be claimable before another progress milestone.'; end if;

  insert into public.bf_complex_roguelite_runs(user_id,status,rogue_points)
    values(v_user,'active',400) returning id into v_active_run;
   perform public.bf_roguelite_award_points(v_active_run,200,'fakimal-progress-test:third-run');
  v_state:=public.bf_fakimal_shop_state();
   if (v_state#>>'{roguelite_progress,total_rp_earned}')::bigint<>1000
    or (v_state#>>'{roguelite_progress,packs_ready}')::bigint<>1
    or (v_state#>>'{roguelite_progress,rp_toward_pack}')::integer<>0 then
    raise exception 'Progress must persist across separate Rogue Runs: %',v_state; end if;
  v_request:=gen_random_uuid();
  v_result:=public.bf_buy_fakimal_pack(v_request,'rp');
  if (v_result#>>'{purchase,cost}')::integer<>0
     or not exists(select 1 from public.bf_complex_roguelite_runs
       where id=v_active_run and rogue_points=600 and (v_result#>>'{purchase,card,id}')::uuid=any(obtained_card_ids))
    or not exists(select 1 from public.bf_complex_roguelite_card_copies
      where run_id=v_active_run and source_card_id=(v_result#>>'{purchase,card,id}')::uuid) then
    raise exception 'A claimed pack during a run must add its card without spending RP.'; end if;

  if has_function_privilege('authenticated','public.bf_fakimal_record_rogue_rp(uuid,text,integer)','execute')
    or has_table_privilege('authenticated','public.bf_fakimal_rogue_progress','update') then
    raise exception 'Players must not alter Rogue RP progress directly.'; end if;
end
$test$;

rollback;
