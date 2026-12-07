\set ON_ERROR_STOP on
begin;

insert into auth.users(id,email,raw_user_meta_data)
values('81100000-0000-0000-0000-000000000001','fakimal-rogue-progress-500@test.invalid','{"username":"Progress500"}');

insert into public.bf_fakimal_rogue_progress(
  user_id,total_rp_earned,rp_toward_pack,packs_ready
) values ('81100000-0000-0000-0000-000000000001',2650,650,2);

commit;
