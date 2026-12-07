\set ON_ERROR_STOP on
begin;

insert into auth.users(id,email,raw_user_meta_data)
values
  ('81000000-0000-0000-0000-000000000001','roguelite-floor-old@test.invalid','{"username":"LegacyFloor"}'),
  ('81000000-0000-0000-0000-000000000002','roguelite-floor-new@test.invalid','{"username":"NewFloor"}');

select set_config('request.jwt.claim.sub','81000000-0000-0000-0000-000000000001',true);
select public.initialize_profile();
select set_config('request.jwt.claim.sub','81000000-0000-0000-0000-000000000002',true);
select public.initialize_profile();

insert into public.bf_complex_roguelite_runs(
  id,user_id,status,level,streak,bosses_defeated,battles_won
) values
  ('81000000-0000-0000-0000-000000000101','81000000-0000-0000-0000-000000000001','complete',23,0,5,11),
  ('81000000-0000-0000-0000-000000000102','81000000-0000-0000-0000-000000000002','complete',14,7,2,8);

insert into public.bf_complex_roguelite_leaderboard(
  user_id,username,highest_streak,bosses_defeated,battles_won
) values ('81000000-0000-0000-0000-000000000001','LegacyFloor',10,4,9);

commit;
