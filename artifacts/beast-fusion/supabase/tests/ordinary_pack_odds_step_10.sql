-- Stage migration 777 in a rollback-only transaction after snapshotting odds into
-- ordinary_odds_before and the canonical Fakimal purchase into fakimal_buy_before.
do $test$
begin
  assert not exists(select 1 from ordinary_odds_before b
    left join public.bf_fakimal_pack_odds o using(user_id)
    where o.denominator is distinct from b.denominator), 'Existing progress changed';
  assert pg_get_functiondef('public.bf_buy_fakimal_pack(uuid,text)'::regprocedure)
    =(select definition from fakimal_buy_before), 'Fakimal pack purchase behavior changed';
end
$test$;

create temporary table ordinary_pack_trigger_fixture(user_id uuid,request_id uuid,quantity integer);
create trigger ordinary_pack_trigger after insert on ordinary_pack_trigger_fixture
for each row execute function public.bf_fakimal_track_pack_purchase();

do $test$
declare
  v_user uuid:='77700000-0000-0000-0000-000000000001';
  v_request uuid:=gen_random_uuid(); v_run uuid;
begin
  insert into auth.users(id,email,raw_user_meta_data)
  values(v_user,'ordinary-pack-step@game.test','{"username":"Ordinary Pack Test"}');
  perform set_config('request.jwt.claim.sub',v_user::text,true);
  perform public.initialize_profile();
  insert into public.bf_fakimal_pack_odds(user_id,denominator) values(v_user,7777);
  insert into ordinary_pack_trigger_fixture values(v_user,v_request,3);
  assert (public.bf_fakimal_shop_state()->>'denominator')::integer=7747,
    'Three ordinary packs must reduce the denominator by 30';
  insert into ordinary_pack_trigger_fixture values(v_user,v_request,3);
  assert (public.bf_fakimal_shop_state()->>'denominator')::integer=7747,
    'Replaying a batch reduced the denominator twice';

  insert into public.bf_complex_roguelite_runs(user_id,rogue_points,shop)
  values(v_user,2200,'[{"id":"ordinary-step-test","name":"Agile Pack","cost":30,"kind":"ability_pack","purchased":false}]')
  returning id into v_run;
  v_request:=gen_random_uuid();
  perform public.bf_roguelite_action(v_request,'buy_shop_item','{"item_id":"ordinary-step-test"}');
  assert (public.bf_fakimal_shop_state()->>'denominator')::integer=7737,
    'An ordinary Rogue Run pack must reduce the denominator by 10';
  perform public.bf_roguelite_action(v_request,'buy_shop_item','{"item_id":"ordinary-step-test"}');
  assert (public.bf_fakimal_shop_state()->>'denominator')::integer=7737,
    'Replaying a Rogue purchase reduced the denominator twice';
  update public.bf_fakimal_pack_odds set denominator=12 where user_id=v_user;
  insert into ordinary_pack_trigger_fixture values(v_user,gen_random_uuid(),1);
  assert (public.bf_fakimal_shop_state()->>'denominator')::integer=7, '7/7 floor changed';
end
$test$;
