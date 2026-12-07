begin;
do $test$
declare f record;current_level bigint;current_xp bigint;current_total numeric;
begin
  select * into strict f from public.care_xp_rebase_fixture;
  assert public.bf_care_xp_needed(1::bigint)=800;
  assert public.bf_care_xp_needed(2::bigint)=880;
  assert public.bf_care_xp_needed(3::integer)=960;

  select level,xp into current_level,current_xp
  from public.bf_companions where user_id=f.user_id and card_id=f.card_id;
  assert current_level=2 and current_xp=820,
    'A level-5 pet with 700 XP should become level 2 with 820 XP';
  current_total:=40::numeric*(current_level-1)*(current_level+18)+current_xp;
  assert current_total=f.total_xp,
    'Rebasing must preserve the pet’s accumulated XP';
  assert current_xp<public.bf_care_xp_needed(current_level),
    'The converted pet should not be ready for a level claim';
  assert not exists(
    select 1 from public.bf_care_level_notifications
    where user_id=f.user_id and card_id=f.card_id and level>current_level
  ),'Old future-level notification keys should not suppress alerts under the new curve';
  assert exists(select 1 from public.bf_inbox_messages where id=f.notice_id),
    'Existing Care Den Inbox history must remain intact';
  assert exists(select 1 from public.bf_inbox_recipients where user_id=f.user_id and message_id=f.notice_id),
    'The original Inbox notice must remain available to the player';
end
$test$;

do $cleanup$
declare u uuid;
begin
  select user_id into u from public.care_xp_rebase_fixture;
  delete from public.bf_inbox_recipients where user_id=u;
  delete from public.bf_inbox_messages where target_id=u;
  delete from public.bf_care_pet_leaderboard_snapshot where user_id=u;
  delete from auth.users where id=u;
  drop table public.care_xp_rebase_fixture;
end
$cleanup$;
commit;
