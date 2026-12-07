begin;

alter table public.bf_minigame_weeks
  add column if not exists registered_players_at_settlement integer,
  add column if not exists weekly_rewards_active boolean not null default true;

alter table public.bf_youknow_weeks
  add column if not exists registered_players_at_settlement integer,
  add column if not exists weekly_rewards_active boolean not null default true;

alter table public.bf_raid_events
  add column if not exists registered_players_at_settlement integer,
  add column if not exists weekly_rewards_active boolean not null default true;

create or replace function public.bf_weekly_board_participants(p_game text,p_week date)
returns table(user_id uuid)
language sql
stable
security definer
set search_path to 'public','pg_temp'
as $function$
  select distinct participants.user_id
  from (
    select e.user_id
    from public.bf_minigame_weekly_entries e
    where e.game=p_game and e.week_start=p_week

    union all

    select r.user_id
    from public.bf_minigame_records r
    where r.completed_at>=p_week::timestamp at time zone 'America/New_York'
      and r.completed_at<(p_week+7)::timestamp at time zone 'America/New_York'
      and (
        (p_game in ('blackjack','youknow','chess','checkers','beastdoku','connect_four')
          and r.game=p_game)
        or public.bf_minigame_weekly_board_key(r.game,r.mode,r.difficulty,r.match_id)=p_game
      )

    union all

    select q.user_id
    from public.bf_animal_quiz_runs q
    where p_game='animalquiz' and q.week_start=p_week and q.ended_at is not null

    union all

    select q.user_id
    from public.bf_bible_trivia_runs q
    where p_game='bibletrivia' and q.week_start=p_week and q.ended_at is not null
  ) participants
  where participants.user_id is not null;
$function$;

revoke all on function public.bf_weekly_board_participants(text,date) from public,anon,authenticated;

create or replace function public.bf_weekly_minigame_consolation(p_game text,p_week date)
returns integer
language plpgsql
security definer
set search_path to 'public','pg_temp'
as $function$
declare
  participant record;
  inbox_message_id uuid;
  sender_key uuid;
  request_key uuid;
  board_title text;
  awarded integer:=0;
begin
  board_title:=case when p_game='youknow' then 'YouKnow'
    else public.bf_minigame_weekly_board_title(p_game) end;

  for participant in
    select user_id from public.bf_weekly_board_participants(p_game,p_week) order by user_id
  loop
    inbox_message_id:=null;
    sender_key:=participant.user_id;
    request_key:=md5('weekly-minigame-consolation:'||p_game||':'||p_week||':'||participant.user_id)::uuid;
    insert into public.bf_inbox_messages(sender_id,sender_name,request_id,audience,target_id,title,body,gifts,request_payload)
    values(
      sender_key,
      board_title||' Weekly',
      request_key,
      'player',
      participant.user_id,
      board_title||' weekly consolation',
      'Weekly leaderboard prizes were locked because fewer than 100 player profiles were registered when standings settled. You completed a '||
        board_title||' game during the Eastern week of '||p_week||'. Claim 2,000 coins as your consolation reward.',
      jsonb_build_array(jsonb_build_object('kind','coins','quantity',2000,'name','Coins')),
      jsonb_build_object('source','weekly_minigame_consolation','game',p_game,'week_start',p_week)
    ) on conflict(sender_id,request_id) do nothing returning id into inbox_message_id;

    if inbox_message_id is null then
      select id into inbox_message_id from public.bf_inbox_messages
      where sender_id=sender_key and request_id=request_key;
    end if;
    if inbox_message_id is null then raise exception 'Weekly consolation message could not be stored';end if;

    insert into public.bf_inbox_recipients(user_id,message_id)
      values(participant.user_id,inbox_message_id) on conflict(user_id,message_id) do nothing;
    awarded:=awarded+1;
  end loop;

  return awarded;
end
$function$;

revoke all on function public.bf_weekly_minigame_consolation(text,date) from public,anon,authenticated;

do $patch$
declare
  body text;
  old_text text;
  new_text text;
begin
  body:=pg_get_functiondef('public.bf_minigame_weekly_settle()'::regprocedure);
  if position('registered_players_at_settlement' in body)=0 then
    old_text:=$old$declare w record;e record;mid uuid;payout jsonb;processed integer:=0;title text;$old$;
    new_text:=$new$declare w record;e record;mid uuid;payout jsonb;processed integer:=0;title text;registered_players integer;rewards_active boolean;$new$;
    if position(old_text in body)=0 then raise exception 'Minigame settlement declaration changed';end if;
    body:=replace(body,old_text,new_text);

    old_text:=$old$title:=case w.game$old$;
    new_text:=$new$select count(*) into registered_players from public.profiles;
  rewards_active:=registered_players>=100;
  if not rewards_active then
   processed:=processed+public.bf_weekly_minigame_consolation(w.game,w.week_start);
   update public.bf_minigame_weeks set settled_at=clock_timestamp(),
    registered_players_at_settlement=registered_players,weekly_rewards_active=false
    where game=w.game and week_start=w.week_start;
   continue;
  end if;
  title:=case w.game$new$;
    if position(old_text in body)=0 then raise exception 'Minigame settlement reward anchor changed';end if;
    body:=replace(body,old_text,new_text);

    old_text:=$old$update public.bf_minigame_weeks set settled_at=clock_timestamp() where game=w.game and week_start=w.week_start;$old$;
    new_text:=$new$update public.bf_minigame_weeks set settled_at=clock_timestamp(),
  registered_players_at_settlement=registered_players,weekly_rewards_active=true
  where game=w.game and week_start=w.week_start;$new$;
    if position(old_text in body)=0 then raise exception 'Minigame settlement close anchor changed';end if;
    body:=replace(body,old_text,new_text);
    execute body;
  end if;

  body:=pg_get_functiondef('public.bf_youknow_weekly_settle()'::regprocedure);
  if position('registered_players_at_settlement' in body)=0 then
    old_text:=$old$declare w record;e record;mid uuid;payout jsonb;processed integer:=0;$old$;
    new_text:=$new$declare w record;e record;mid uuid;payout jsonb;processed integer:=0;registered_players integer;$new$;
    if position(old_text in body)=0 then raise exception 'YouKnow settlement declaration changed';end if;
    body:=replace(body,old_text,new_text);

    old_text:=$old$for e in select t.*,p.username from public.bf_youknow_weekly_entries t join public.profiles p on p.id=t.user_id$old$;
    new_text:=$new$select count(*) into registered_players from public.profiles;
  if registered_players<100 then
   processed:=processed+public.bf_weekly_minigame_consolation('youknow',w.week_start);
   update public.bf_youknow_weeks set settled_at=clock_timestamp(),
    registered_players_at_settlement=registered_players,weekly_rewards_active=false
    where week_start=w.week_start;
   continue;
  end if;
  for e in select t.*,p.username from public.bf_youknow_weekly_entries t join public.profiles p on p.id=t.user_id$new$;
    if position(old_text in body)=0 then raise exception 'YouKnow settlement reward anchor changed';end if;
    body:=replace(body,old_text,new_text);

    old_text:=$old$update public.bf_youknow_weeks set settled_at=clock_timestamp() where week_start=w.week_start;$old$;
    new_text:=$new$update public.bf_youknow_weeks set settled_at=clock_timestamp(),
  registered_players_at_settlement=registered_players,weekly_rewards_active=true
  where week_start=w.week_start;$new$;
    if position(old_text in body)=0 then raise exception 'YouKnow settlement close anchor changed';end if;
    body:=replace(body,old_text,new_text);
    execute body;
  end if;

  body:=pg_get_functiondef('public.bf_minigame_weekly_state(text,date)'::regprocedure);
  if position('weekly_reward_threshold' in body)=0 then
    old_text:=$old$w date:=coalesce(p_week,current_week);closed boolean;board jsonb;mine jsonb;periods jsonb;$old$;
    new_text:=$new$w date:=coalesce(p_week,current_week);closed boolean;board jsonb;mine jsonb;periods jsonb;
 registered_players integer;weekly_rewards_active boolean;consolation_prize jsonb;$new$;
    if position(old_text in body)=0 then raise exception 'Minigame state declaration changed';end if;
    body:=replace(body,old_text,new_text);

    old_text:=$old$select settled_at is not null into closed from public.bf_minigame_weeks where game=p_game and week_start=w;$old$;
    new_text:=$new$select settled_at is not null into closed from public.bf_minigame_weeks where game=p_game and week_start=w;
 select count(*) into registered_players from public.profiles;
 if coalesce(closed,false) then
   select coalesce(week_row.registered_players_at_settlement,registered_players),coalesce(week_row.weekly_rewards_active,true)
    into registered_players,weekly_rewards_active
    from public.bf_minigame_weeks week_row where week_row.game=p_game and week_row.week_start=w;
 else
  weekly_rewards_active:=registered_players>=100;
 end if;$new$;
    if position(old_text in body)=0 then raise exception 'Minigame state gate anchor changed';end if;
    body:=replace(body,old_text,new_text);

    old_text:=$old$case when r.position>100 then jsonb_build_object('coins',5000,'mythics',0,'unowned_cards',1) else public.bf_youknow_weekly_reward(r.position) end$old$;
    new_text:=$new$case when weekly_rewards_active then
    case when r.position>100 then jsonb_build_object('coins',5000,'mythics',0,'unowned_cards',1)
     else public.bf_youknow_weekly_reward(r.position) end
    else jsonb_build_object('coins',2000,'mythics',0,'unowned_cards',0) end$new$;
    if position(old_text in body)=0 then raise exception 'Minigame state reward anchor changed';end if;
    body:=replace(body,old_text,new_text);

    old_text:=$old$case when p_game='animalquiz' and r.position<=10 then jsonb_build_object('blessed_crates',1) else '{}'::jsonb end$old$;
    new_text:=$new$case when weekly_rewards_active and p_game='animalquiz' and r.position<=10 then jsonb_build_object('blessed_crates',1) else '{}'::jsonb end$new$;
    if position(old_text in body)=0 then raise exception 'Minigame quiz prize anchor changed';end if;
    body:=replace(body,old_text,new_text);

    old_text:=$old$select coalesce(jsonb_agg(jsonb_build_object('week_start',week_start,'settled',settled_at is not null) order by week_start desc),'[]')
 into periods from public.bf_minigame_weeks where game=p_game and week_start<=current_week;$old$;
    new_text:=$new$select jsonb_build_object('message_id',m.id,'claimed',ir.claimed_at is not null)
 into consolation_prize
 from public.bf_inbox_messages m join public.bf_inbox_recipients ir on ir.message_id=m.id and ir.user_id=uid
 where m.target_id=uid and m.request_payload->>'source'='weekly_minigame_consolation'
  and m.request_payload->>'game'=p_game and (m.request_payload->>'week_start')::date=w
 order by m.sent_at desc limit 1;
 select coalesce(jsonb_agg(jsonb_build_object('week_start',week_start,'settled',settled_at is not null) order by week_start desc),'[]')
 into periods from public.bf_minigame_weeks where game=p_game and week_start<=current_week;$new$;
    if position(old_text in body)=0 then raise exception 'Minigame state consolation anchor changed';end if;
    body:=replace(body,old_text,new_text);

    old_text:=$old$'mythic_pool_size',(select count(*) from public.bf_youknow_mythic_pool(uid))$old$;
    new_text:=$new$'registered_players',registered_players,'weekly_reward_threshold',100,
  'weekly_rewards_active',weekly_rewards_active,'consolation_prize',consolation_prize,
  'mythic_pool_size',(select count(*) from public.bf_youknow_mythic_pool(uid))$new$;
    if position(old_text in body)=0 then raise exception 'Minigame state response anchor changed';end if;
    body:=replace(body,old_text,new_text);
    execute body;
  end if;

  body:=pg_get_functiondef('public.bf_youknow_weekly_state(date)'::regprocedure);
  if position('weekly_reward_threshold' in body)=0 then
    old_text:=$old$w date:=coalesce(p_week,current_week);closed boolean;board jsonb;mine jsonb;periods jsonb;$old$;
    new_text:=$new$w date:=coalesce(p_week,current_week);closed boolean;board jsonb;mine jsonb;periods jsonb;
 registered_players integer;weekly_rewards_active boolean;consolation_prize jsonb;$new$;
    if position(old_text in body)=0 then raise exception 'YouKnow state declaration changed';end if;
    body:=replace(body,old_text,new_text);

    old_text:=$old$insert into public.bf_youknow_weeks values(current_week,null) on conflict do nothing;$old$;
    new_text:=$new$insert into public.bf_youknow_weeks(week_start,settled_at) values(current_week,null) on conflict do nothing;$new$;
    if position(old_text in body)=0 then raise exception 'YouKnow state week insert changed';end if;
    body:=replace(body,old_text,new_text);

    old_text:=$old$select settled_at is not null into closed from public.bf_youknow_weeks where week_start=w;$old$;
    new_text:=$new$select settled_at is not null into closed from public.bf_youknow_weeks where week_start=w;
 select count(*) into registered_players from public.profiles;
 if coalesce(closed,false) then
   select coalesce(week_row.registered_players_at_settlement,registered_players),coalesce(week_row.weekly_rewards_active,true)
    into registered_players,weekly_rewards_active
    from public.bf_youknow_weeks week_row where week_row.week_start=w;
 else
  weekly_rewards_active:=registered_players>=100;
 end if;$new$;
    if position(old_text in body)=0 then raise exception 'YouKnow state gate anchor changed';end if;
    body:=replace(body,old_text,new_text);

    old_text:=$old$select coalesce(jsonb_agg(jsonb_build_object('week_start',week_start,'settled',settled_at is not null) order by week_start desc),'[]')
 into periods from public.bf_youknow_weeks where week_start<=current_week;$old$;
    new_text:=$new$select jsonb_build_object('message_id',m.id,'claimed',ir.claimed_at is not null)
 into consolation_prize
 from public.bf_inbox_messages m join public.bf_inbox_recipients ir on ir.message_id=m.id and ir.user_id=uid
 where m.target_id=uid and m.request_payload->>'source'='weekly_minigame_consolation'
  and m.request_payload->>'game'='youknow' and (m.request_payload->>'week_start')::date=w
 order by m.sent_at desc limit 1;
 select coalesce(jsonb_agg(jsonb_build_object('week_start',week_start,'settled',settled_at is not null) order by week_start desc),'[]')
 into periods from public.bf_youknow_weeks where week_start<=current_week;$new$;
    if position(old_text in body)=0 then raise exception 'YouKnow state consolation anchor changed';end if;
    body:=replace(body,old_text,new_text);

    old_text:=$old$public.bf_youknow_weekly_reward(r.position)$old$;
    new_text:=$new$case when weekly_rewards_active then public.bf_youknow_weekly_reward(r.position)
    else jsonb_build_object('coins',2000,'mythics',0) end$new$;
    if position(old_text in body)=0 then raise exception 'YouKnow state reward anchor changed';end if;
    body:=replace(body,old_text,new_text);

    old_text:=$old$'mythic_pool_size',(select count(*) from public.bf_youknow_mythic_pool(uid))$old$;
    new_text:=$new$'registered_players',registered_players,'weekly_reward_threshold',100,
  'weekly_rewards_active',weekly_rewards_active,'consolation_prize',consolation_prize,
  'mythic_pool_size',(select count(*) from public.bf_youknow_mythic_pool(uid))$new$;
    if position(old_text in body)=0 then raise exception 'YouKnow state response anchor changed';end if;
    body:=replace(body,old_text,new_text);
    execute body;
  end if;

  body:=pg_get_functiondef('public.bf_raid_advance()'::regprocedure);
  if position('registered_players_at_settlement' in body)=0 then
    old_text:=$old$bonus integer;$old$;
    new_text:=$new$bonus integer;registered_players integer;v_weekly_rewards_active boolean;$new$;
    if position(old_text in body)=0 then raise exception 'Raid advance declaration changed';end if;
    body:=replace(body,old_text,new_text);

    old_text:=$old$select * into v from public.bf_card_variants where id=e.prize_variant_id;$old$;
    new_text:=$new$select * into v from public.bf_card_variants where id=e.prize_variant_id;
   select count(*) into registered_players from public.profiles;
   v_weekly_rewards_active:=registered_players>=100;$new$;
    if position(old_text in body)=0 then raise exception 'Raid settlement count anchor changed';end if;
    body:=replace(body,old_text,new_text);

    old_text:=$old$bonus:=case when entry.place<=100 then 5000 else 0 end;$old$;
    new_text:=$new$bonus:=case when v_weekly_rewards_active and entry.place<=100 then 5000 else 0 end;$new$;
    if position(old_text in body)=0 then raise exception 'Raid top-100 bonus anchor changed';end if;
    body:=replace(body,old_text,new_text);

    old_text:=$old$' coins. Top-100 bonus: '||bonus||
      ' coins. Your event-exclusive variant: '||v.label||'. Remainders and tied ranks use damage, earlier enrollment, then player ID.'$old$;
    new_text:=$new$' coins. Top-100 bonus: '||bonus||' coins'||
      case when v_weekly_rewards_active then '.' else ' (locked because fewer than 100 players were registered).' end||
      ' Your event-exclusive variant: '||v.label||'. Remainders and tied ranks use damage, earlier enrollment, then player ID.'$new$;
    if position(old_text in body)=0 then raise exception 'Raid reward message anchor changed';end if;
    body:=replace(body,old_text,new_text);

    old_text:=$old$update public.bf_raid_events set status='settled',settled_at=stamp where id=e.id;$old$;
    new_text:=$new$update public.bf_raid_events set status='settled',settled_at=stamp,
     registered_players_at_settlement=registered_players,weekly_rewards_active=v_weekly_rewards_active
    where id=e.id;$new$;
    if position(old_text in body)=0 then raise exception 'Raid event close anchor changed';end if;
    body:=replace(body,old_text,new_text);
    execute body;
  end if;

  body:=pg_get_functiondef('public.bf_raid_state(uuid,integer)'::regprocedure);
  if position('weekly_reward_threshold' in body)=0 then
    old_text:=$old$mine jsonb;pets_value jsonb;next_event jsonb;total integer;page_num integer:=$old$;
    new_text:=$new$mine jsonb;pets_value jsonb;next_event jsonb;total integer;
 registered_players integer;weekly_rewards_active boolean;page_num integer:=$new$;
    if position(old_text in body)=0 then raise exception 'Raid state declaration changed';end if;
    body:=replace(body,old_text,new_text);

    old_text:=$old$into mine from public.bf_raid_participants p join public.profiles pr on pr.id=p.user_id where p.event_id=e.id and p.user_id=auth.uid();
 return jsonb_build_object('event',public.bf_raid_event_info(e.id),'upcoming',next_event,'server_time',clock_timestamp(),$old$;
    new_text:=$new$into mine from public.bf_raid_participants p join public.profiles pr on pr.id=p.user_id where p.event_id=e.id and p.user_id=auth.uid();
 select count(*) into registered_players from public.profiles;
 if e.status='settled' then
  registered_players:=coalesce(e.registered_players_at_settlement,registered_players);
  weekly_rewards_active:=coalesce(e.weekly_rewards_active,true);
 else
  weekly_rewards_active:=registered_players>=100;
 end if;
 return jsonb_build_object('event',public.bf_raid_event_info(e.id),'upcoming',next_event,'server_time',clock_timestamp(),
  'registered_players',registered_players,'weekly_reward_threshold',100,'weekly_rewards_active',weekly_rewards_active,$new$;
    if position(old_text in body)=0 then raise exception 'Raid state response anchor changed';end if;
    body:=replace(body,old_text,new_text);
    execute body;
  end if;
 end;
$patch$;

notify pgrst,'reload schema';
commit;
