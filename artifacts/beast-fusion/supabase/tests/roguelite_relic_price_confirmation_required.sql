\set ON_ERROR_STOP on
begin;
do $test$
declare
  v_user uuid:=gen_random_uuid();
  v_run uuid;
  v_shop jsonb;
  v_error text;
begin
  if current_database()<>'beast_fusion_test' then
    raise exception 'This regression test only runs in beast_fusion_test';
  end if;
  if strpos(pg_get_functiondef('public.bf_roguelite_action(uuid,text,jsonb)'::regprocedure),
    'roguelite_relic_price_confirmation_required_809')=0 then
    raise exception 'Rogue Run relic purchases must require the displayed price.';
  end if;

  insert into auth.users(id,email,raw_user_meta_data)
  values(v_user,'roguelite-relic-confirm-'||v_user||'@test.invalid','{"username":"RelicConfirmQA"}');
  perform set_config('request.jwt.claim.sub',v_user::text,true);
  perform set_config('bf.golden_roll_suppressed','on',true);
  perform public.initialize_profile();
  insert into public.bf_complex_roguelite_runs(user_id,rogue_points,saved_relic_ids)
  values(v_user,1000,array['last_resort'])
  returning id into v_run;

  v_shop:=public.bf_roguelite_refresh_shop(v_run);
  update public.bf_complex_roguelite_runs set shop=v_shop where id=v_run;

  v_error:=null;
  begin
    perform public.bf_roguelite_action(
      gen_random_uuid(),'buy_shop_item',jsonb_build_object('item_id','last_resort')
    );
  exception when others then
    v_error:=sqlerrm;
  end;
  if v_error is null or v_error not like '%price is unconfirmed%' then
    raise exception 'A relic purchase without a displayed price should be rejected, got: %',v_error;
  end if;
  if (select rogue_points from public.bf_complex_roguelite_runs where id=v_run)<>1000
    or jsonb_array_length((select relics from public.bf_complex_roguelite_runs where id=v_run))<>0
    or exists(
      select 1 from jsonb_array_elements(
        (select shop from public.bf_complex_roguelite_runs where id=v_run)
      ) offer
      where offer->>'id'='last_resort' and coalesce((offer->>'purchased')::boolean,false)
    ) then
    raise exception 'An unconfirmed relic purchase changed RP, inventory, or shop state.';
  end if;

  raise notice 'PASS: relic purchases without a displayed price are rejected without charging or granting the relic.';
end
$test$;
rollback;
