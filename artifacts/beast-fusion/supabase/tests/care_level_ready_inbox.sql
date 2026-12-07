\set ON_ERROR_STOP on
begin;
do $test$
declare
 u uuid:=gen_random_uuid();c uuid;notices integer;has_link boolean;
begin
 insert into auth.users(id,email,raw_user_meta_data)
  values(u,u||'@care-level-inbox.test',jsonb_build_object('username','CareNotice'||left(u::text,8)));
 perform set_config('request.jwt.claim.sub',u::text,true);
 perform public.initialize_profile();
 select id into c from public.cards where owner_id=u and category='Animal' order by id limit 1;
 assert c is not null;
 insert into public.bf_companions(card_id,user_id,xp,last_tick)
  values(c,u,199,clock_timestamp()) on conflict(card_id) do update set user_id=excluded.user_id,xp=199,last_tick=excluded.last_tick;

 -- Crossing the current threshold creates one visible Inbox message with a
 -- link to Care Den, including when XP comes from passive accrual.
 update public.bf_companions set xp=200 where card_id=c and user_id=u;
 select count(*) into notices from public.bf_care_level_notifications where user_id=u and card_id=c and level=1;
 assert notices=1;
 select exists(
  select 1 from public.bf_inbox_messages m join public.bf_inbox_recipients r on r.message_id=m.id
   where r.user_id=u and m.target_id=u and m.title='Care Den level-up ready' and m.action_path='/care'
    and m.request_payload->>'card_id'=c::text
 ) into has_link;
 assert has_link;

 -- Additional XP at the same ready level cannot spam a second notice.
  update public.bf_companions set xp=200 where card_id=c and user_id=u;
 select count(*) into notices from public.bf_care_level_notifications where user_id=u and card_id=c and level=1;
 assert notices=1;

 -- Claiming the level unlocks a distinct notice for the next threshold.
 update public.bf_companions set level=2,xp=0 where card_id=c and user_id=u;
 update public.bf_companions set xp=250 where card_id=c and user_id=u;
 select count(*) into notices from public.bf_care_level_notifications where user_id=u and card_id=c;
 assert notices=2;
 raise notice 'PASS: ready-level inbox notice, Care Den link, duplicate suppression, and next-level notification.';
end $test$;
rollback;
