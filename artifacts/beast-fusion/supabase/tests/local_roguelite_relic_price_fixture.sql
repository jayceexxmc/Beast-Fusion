\set ON_ERROR_STOP on
begin;
do $fixture$
declare
  v_user uuid:='80800000-0000-0000-0000-000000000001';
begin
  insert into auth.users(id,email,raw_user_meta_data)
  values(v_user,'roguelite-relic-price-fixture@game.test','{"username":"Relic Price Fixture"}')
  on conflict(id) do nothing;
  perform set_config('request.jwt.claim.sub',v_user::text,true);
  perform public.initialize_profile();

  insert into public.bf_complex_roguelite_runs(id,user_id,rogue_points,shop)
  values(
    '80800000-0000-0000-0000-000000000008',
    v_user,
    1000,
    jsonb_build_array(
      jsonb_build_object('id','last_resort','kind','relic','cost',90,'purchased',false),
      jsonb_build_object('id','lucky_purse','kind','relic','cost',98,'original_cost',120,
        'mystery_discount',true,'purchased',false),
      jsonb_build_object('id','victory_dividend','kind','relic','cost',180,'purchased',true)
    )
  );
end
$fixture$;
commit;
