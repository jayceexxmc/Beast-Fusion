\set ON_ERROR_STOP on
insert into auth.users(id,email,raw_user_meta_data)
values(
  '82800000-0000-0000-0000-000000000001',
  'care-level-milestone-history@test.invalid',
  '{"username":"CareMilestoneHistoryQA"}'
)
on conflict(id) do nothing;

insert into public.bf_care_level_batch_receipts(
  user_id,request_id,action,request_payload,event,created_at
)
values(
  '82800000-0000-0000-0000-000000000001',
  '82800000-0000-0000-0000-000000000002',
  'claim_level',
  '{"level":1,"claim_all":true}',
  '{"kind":"level","level_before":1,"level_after":26,"levels_claimed":25,"level_rewards":[]}',
  clock_timestamp()-interval '1 day'
)
on conflict(user_id,request_id) do nothing;
