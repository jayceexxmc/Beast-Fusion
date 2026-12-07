begin;

-- Start rewards with the current Eastern week; older scoreboards remain visible
-- but are not retroactively paid.
create table if not exists public.bf_peggle_weekly_reward_config (
  singleton boolean primary key default true check(singleton),
  first_week date not null check(extract(isodow from first_week)=1)
);
insert into public.bf_peggle_weekly_reward_config(singleton,first_week)
values(true,public.bf_ranked_week_start(clock_timestamp()))
on conflict(singleton) do nothing;
alter table public.bf_peggle_weekly_reward_config enable row level security;
revoke all on public.bf_peggle_weekly_reward_config from public,anon,authenticated;

-- The existing generic minigame prize entitlement and Inbox claim flow handles
-- Beast Peggle Mythics and outside-top-100 cards as well.
do $constraint$
declare
  constraint_name text;
  constraint_expression text;
begin
  select conname,pg_get_expr(conbin,conrelid)
  into constraint_name,constraint_expression
  from pg_constraint
  where conrelid='public.bf_minigame_weeks'::regclass
    and contype='c'
    and conname='bf_minigame_weeks_game_check';

  if constraint_name is null then
    raise exception 'The minigame week game constraint was not found';
  end if;
  if position('beast-peggle' in constraint_expression)>0 then
    return;
  end if;

  execute format('alter table public.bf_minigame_weeks drop constraint %I',constraint_name);
  execute format(
    'alter table public.bf_minigame_weeks add constraint %I check ((%s) or game=%L)',
    constraint_name,constraint_expression,'beast-peggle'
  );
end
$constraint$;

create or replace function public.bf_peggle_weekly_rankings(p_week date)
returns table(rank_position integer,user_id uuid,username text,score integer,level_id uuid,achieved_at timestamptz)
language sql
stable
security definer
set search_path=public,pg_temp
as $$
  with best as (
    select distinct on (l.user_id)
      l.user_id,l.id as level_id,l.score,l.ended_at as achieved_at
    from public.bf_peggle_levels l
    where l.status in ('won','lost','resigned')
      and l.ended_at >= (p_week::timestamp at time zone 'America/New_York')
      and l.ended_at < ((p_week+7)::timestamp at time zone 'America/New_York')
    order by l.user_id,l.score desc,l.ended_at asc,l.id
  )
  select
    row_number() over(order by b.score desc,b.achieved_at asc,b.user_id)::integer,
    b.user_id,coalesce(nullif(p.username,''),'Explorer'),b.score,b.level_id,b.achieved_at
  from best b
  join public.profiles p on p.id=b.user_id
  order by b.score desc,b.achieved_at asc,b.user_id
$$;
revoke all on function public.bf_peggle_weekly_rankings(date) from public,anon,authenticated,service_role;

create or replace function public.bf_peggle_weekly_reward_state(p_user uuid,p_week date default null)
returns jsonb
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare
  week_value date:=coalesce(p_week,public.bf_ranked_week_start(clock_timestamp()));
  registered_players integer;
  settled_registered_players integer;
  rewards_active boolean;
  rewards_settled boolean:=false;
  own_position integer;
  reward_value jsonb;
  reward_claimed boolean:=false;
  claimed_value boolean;
begin
  if p_user is null or not exists(select 1 from public.profiles where id=p_user) then
    raise exception 'Finish account setup before viewing Beast Peggle rewards';
  end if;
  if week_value is null or extract(isodow from week_value)<>1 then
    raise exception 'Invalid Beast Peggle reward week';
  end if;

  select count(*)::integer into registered_players from public.profiles;
  select w.registered_players_at_settlement,w.weekly_rewards_active,w.settled_at is not null
  into settled_registered_players,rewards_active,rewards_settled
  from public.bf_minigame_weeks w
  where w.game='beast-peggle' and w.week_start=week_value;
  if not found or not rewards_settled then
    rewards_active:=registered_players>=100;
    rewards_settled:=false;
  else
    registered_players:=coalesce(settled_registered_players,registered_players);
  end if;

  select standings.rank_position into own_position
  from public.bf_peggle_weekly_rankings(week_value) standings
  where standings.user_id=p_user;

  if own_position is not null then
    if not rewards_active then
      reward_value:=jsonb_build_object('coins',2000,'mythics',0,'unowned_cards',0);
    elsif own_position>100 then
      reward_value:=jsonb_build_object('coins',5000,'mythics',0,'unowned_cards',1);
    else
      reward_value:=public.bf_youknow_weekly_reward(own_position);
      reward_value:=reward_value||jsonb_build_object('unowned_cards',0);
    end if;
  end if;

  if rewards_settled and not rewards_active then
    select recipient.claimed_at is not null into claimed_value
    from public.bf_inbox_messages message
    join public.bf_inbox_recipients recipient
      on recipient.message_id=message.id and recipient.user_id=p_user
    where message.sender_id=p_user
      and message.request_id=md5('weekly-minigame-consolation:beast-peggle:'||week_value||':'||p_user)::uuid;
    reward_claimed:=coalesce(claimed_value,false);
  elsif rewards_settled then
    select recipient.claimed_at is not null into claimed_value
    from public.bf_minigame_weekly_prizes prize
    join public.bf_inbox_recipients recipient
      on recipient.message_id=prize.message_id and recipient.user_id=p_user
    where prize.game='beast-peggle' and prize.week_start=week_value and prize.user_id=p_user;
    reward_claimed:=coalesce(claimed_value,false);
  end if;

  return jsonb_build_object(
    'weekly_registered_players',registered_players,
    'weekly_rewards_active',coalesce(rewards_active,false),
    'weekly_reward_threshold',100,
    'weekly_reward_position',own_position,
    'weekly_reward',reward_value,
    'weekly_rewards_settled',rewards_settled,
    'weekly_reward_claimed',reward_claimed
  );
end
$$;

create or replace function public.bf_peggle_state_with_rewards(p_user uuid)
returns jsonb
language sql
security definer
set search_path=public,pg_temp
as $$
  select public.bf_peggle_state(p_user)
    ||public.bf_peggle_weekly_reward_state(p_user,null)
$$;

revoke all on function public.bf_peggle_weekly_reward_state(uuid,date) from public,anon,authenticated;
revoke all on function public.bf_peggle_state_with_rewards(uuid) from public,anon,authenticated;
grant execute on function public.bf_peggle_state_with_rewards(uuid) to service_role;

create or replace function public.bf_peggle_weekly_reward_settle()
returns integer
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare
  candidate record;
  entry record;
  reward_message_id uuid;
  registered_players integer;
  rewards_active boolean;
  prize jsonb;
  reward_text text;
  announcement_entries jsonb;
  processed integer:=0;
begin
  for candidate in
    select distinct public.bf_ranked_week_start(level.ended_at) as week_start
    from public.bf_peggle_levels level
    cross join public.bf_peggle_weekly_reward_config config
    where level.status in ('won','lost','resigned')
      and level.ended_at >= (config.first_week::timestamp at time zone 'America/New_York')
      and (
        ((public.bf_ranked_week_start(level.ended_at)+7)::timestamp at time zone 'America/New_York')
        +interval '1 hour'
      )<=clock_timestamp()
      and not exists(
        select 1 from public.bf_minigame_weeks settled
        where settled.game='beast-peggle'
          and settled.week_start=public.bf_ranked_week_start(level.ended_at)
          and settled.settled_at is not null
      )
    order by week_start
  loop
    perform pg_advisory_xact_lock(
      hashtextextended('minigame-week:beast-peggle:'||candidate.week_start,0)
    );
    if exists(
      select 1 from public.bf_minigame_weeks
      where game='beast-peggle' and week_start=candidate.week_start and settled_at is not null
    ) then
      continue;
    end if;

    select count(*)::integer into registered_players from public.profiles;
    rewards_active:=registered_players>=100;
    insert into public.bf_minigame_weeks(
      game,week_start,registered_players_at_settlement,weekly_rewards_active
    ) values(
      'beast-peggle',candidate.week_start,registered_players,rewards_active
    ) on conflict(game,week_start) do update
      set registered_players_at_settlement=excluded.registered_players_at_settlement,
          weekly_rewards_active=excluded.weekly_rewards_active
      where public.bf_minigame_weeks.settled_at is null;

    if not rewards_active then
      for entry in
        select distinct level.user_id
        from public.bf_peggle_levels level
        where level.status in ('won','lost','resigned')
          and level.ended_at >= (candidate.week_start::timestamp at time zone 'America/New_York')
          and level.ended_at < ((candidate.week_start+7)::timestamp at time zone 'America/New_York')
        order by level.user_id
      loop
        reward_message_id:=null;
        insert into public.bf_inbox_messages(
          sender_id,sender_name,request_id,audience,target_id,title,body,gifts,request_payload
        ) values(
          entry.user_id,
          'Beast Peggle Weekly',
          md5('weekly-minigame-consolation:beast-peggle:'||candidate.week_start||':'||entry.user_id)::uuid,
          'player',
          entry.user_id,
          'Beast Peggle weekly consolation',
          'Weekly placement rewards were locked because fewer than 100 player profiles were registered when standings settled. You completed a Beast Peggle level during the Eastern week of '||candidate.week_start||'. Claim 2,000 coins as your consolation reward.',
          jsonb_build_array(jsonb_build_object('kind','coins','quantity',2000,'name','Coins')),
          jsonb_build_object('source','weekly_minigame_consolation','game','beast-peggle','week_start',candidate.week_start)
        ) on conflict(sender_id,request_id) do nothing
        returning id into reward_message_id;

        if reward_message_id is null then
          select id into reward_message_id from public.bf_inbox_messages
          where sender_id=entry.user_id
            and request_id=md5('weekly-minigame-consolation:beast-peggle:'||candidate.week_start||':'||entry.user_id)::uuid;
        end if;
        if reward_message_id is null then
          raise exception 'Beast Peggle consolation message could not be stored';
        end if;
        insert into public.bf_inbox_recipients(user_id,message_id)
        values(entry.user_id,reward_message_id) on conflict(user_id,message_id) do nothing;
        processed:=processed+1;
      end loop;

      select coalesce(jsonb_agg(jsonb_build_object(
        'position',standings.rank_position,
        'username',standings.username,
        'score',standings.score,
        'reward','2,000 coins locked-week compensation'
      ) order by standings.rank_position),'[]'::jsonb)
      into announcement_entries
      from public.bf_peggle_weekly_rankings(candidate.week_start) standings
      where standings.rank_position<=100;
      perform public.bf_weekly_leaderboard_announce(
        'beast-peggle',
        'Beast Peggle',
        candidate.week_start,
        'points',
        announcement_entries
      );
    else
      announcement_entries:='[]'::jsonb;
      for entry in select * from public.bf_peggle_weekly_rankings(candidate.week_start) order by rank_position
      loop
        reward_message_id:=md5(
          'bf-beast-peggle-weekly-prize:'||candidate.week_start||':'||entry.user_id
        )::uuid;

        if entry.rank_position<=100 then
          prize:=public.bf_youknow_weekly_reward(entry.rank_position);
          reward_text:=(prize->>'coins')||' coins + '||(prize->>'mythics')||' Mythic cards';
          insert into public.bf_inbox_messages(
            id,sender_name,request_id,audience,target_id,title,body,gifts,request_payload
          ) values(
            reward_message_id,
            'Beast Peggle Weekly',
            md5('minigame-week:beast-peggle:'||candidate.week_start||':'||entry.user_id)::uuid,
            'player',entry.user_id,
            'Beast Peggle weekly prize · #'||entry.rank_position,
            'You finished #'||entry.rank_position||' on the Beast Peggle highest-single-level-score board for the Eastern week of '||candidate.week_start||' with '||entry.score||' points. Claim your weekly coins and guaranteed Mythic rewards below.',
            jsonb_build_array(
              jsonb_build_object('kind','coins','quantity',(prize->>'coins')::integer,'name','Coins'),
              jsonb_build_object('kind','minigame_weekly_mythic','key','beast-peggle','quantity',(prize->>'mythics')::integer,'name','Random Mythic animal')
            ),
            jsonb_build_object('source','minigame_weekly','game','beast-peggle','week_start',candidate.week_start,'position',entry.rank_position)
          ) on conflict(id) do nothing;

          announcement_entries:=announcement_entries||jsonb_build_array(jsonb_build_object(
            'position',entry.rank_position,'username',entry.username,'score',entry.score,'reward',reward_text
          ));
          insert into public.bf_minigame_weekly_prizes(
            game,week_start,user_id,position,coins,mythics,message_id
          ) values(
            'beast-peggle',candidate.week_start,entry.user_id,entry.rank_position,
            (prize->>'coins')::integer,(prize->>'mythics')::integer,reward_message_id
          ) on conflict(game,week_start,user_id) do nothing;
        else
          reward_text:='5,000 coins + one random unowned animal card';
          insert into public.bf_inbox_messages(
            id,sender_name,request_id,audience,target_id,title,body,gifts,request_payload
          ) values(
            reward_message_id,
            'Beast Peggle Weekly',
            md5('minigame-week-beyond100:beast-peggle:'||candidate.week_start||':'||entry.user_id)::uuid,
            'player',entry.user_id,
            'Beast Peggle weekly reward',
            'You placed #'||entry.rank_position||' on the Beast Peggle board for the Eastern week of '||candidate.week_start||'. Claim 5,000 coins and one random active animal card you do not own.',
            jsonb_build_array(
              jsonb_build_object('kind','coins','quantity',5000,'name','Coins'),
              jsonb_build_object('kind','minigame_weekly_unowned_card','key','beast-peggle','quantity',1,'name','Random unowned card')
            ),
            jsonb_build_object('source','minigame_weekly','game','beast-peggle','week_start',candidate.week_start,'position',entry.rank_position,'reward_scope','outside_top_100')
          ) on conflict(id) do nothing;
          insert into public.bf_minigame_weekly_prizes(
            game,week_start,user_id,position,coins,mythics,message_id
          ) values(
            'beast-peggle',candidate.week_start,entry.user_id,entry.rank_position,5000,0,reward_message_id
          ) on conflict(game,week_start,user_id) do nothing;
        end if;

        insert into public.bf_inbox_recipients(user_id,message_id)
        values(entry.user_id,reward_message_id) on conflict(user_id,message_id) do nothing;
        processed:=processed+1;
      end loop;

      perform public.bf_weekly_leaderboard_announce(
        'beast-peggle',
        'Beast Peggle',
        candidate.week_start,
        'points',
        announcement_entries
      );
    end if;

    update public.bf_minigame_weeks
    set settled_at=clock_timestamp(),
        registered_players_at_settlement=registered_players,
        weekly_rewards_active=rewards_active
    where game='beast-peggle' and week_start=candidate.week_start;
  end loop;
  return processed;
end
$$;
revoke all on function public.bf_peggle_weekly_reward_settle() from public,anon,authenticated;
grant execute on function public.bf_peggle_weekly_reward_settle() to service_role;

notify pgrst,'reload schema';
commit;
