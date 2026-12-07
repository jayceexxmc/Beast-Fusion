begin;

-- Keep one durable, server-only result identity for every minigame completion.
alter table public.bf_minigame_records drop constraint bf_minigame_records_game_check;
alter table public.bf_minigame_records add constraint bf_minigame_records_game_check
 check(game in('youknow','blackjack','chess','checkers','beastdoku'));

create function public.bf_record_solo_minigame_result() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
declare g text;o text;ended timestamptz;
begin
 if tg_table_name='bf_beastdoku_puzzles' then
  if new.completed_at is null or old.completed_at is not null then return new;end if;
  g:='beastdoku';o:='win';ended:=new.completed_at;
 else
  if new.finished_at is null or old.finished_at is not null then return new;end if;
  g:=case tg_table_name when 'bf_chess_games' then 'chess' when 'bf_checkers_games' then 'checkers' end;
  o:=new.position->>'outcome';ended:=new.finished_at;
  if g is null or o not in('win','loss','draw') then return new;end if;
 end if;
 insert into public.bf_minigame_records(user_id,game,mode,match_id,outcome,completed_at)
  values(new.user_id,g,new.difficulty,new.id,o,ended) on conflict do nothing;
 return new;
end $$;
create trigger bf_chess_record_result after update of finished_at on public.bf_chess_games
 for each row execute function public.bf_record_solo_minigame_result();
create trigger bf_checkers_record_result after update of finished_at on public.bf_checkers_games
 for each row execute function public.bf_record_solo_minigame_result();
create trigger bf_beastdoku_record_result after update of completed_at on public.bf_beastdoku_puzzles
 for each row execute function public.bf_record_solo_minigame_result();

create table public.bf_minigame_weekly_config(
 singleton boolean primary key default true check(singleton),
 first_week date not null check(extract(isodow from first_week)=1));
insert into public.bf_minigame_weekly_config values(true,public.bf_ranked_week_start(clock_timestamp()));
create table public.bf_minigame_weeks(
 game text not null check(game in('blackjack','chess','checkers','beastdoku')),
 week_start date not null check(extract(isodow from week_start)=1),
 settled_at timestamptz,primary key(game,week_start));
create table public.bf_minigame_weekly_entries(
 game text not null,week_start date not null,
 user_id uuid not null references public.profiles(id) on delete cascade,
 wins integer not null default 0 check(wins>=0),
 won_coins bigint not null default 0 check(won_coins>=0),
 last_win_at timestamptz not null,
 final_position integer check(final_position>0),primary key(game,week_start,user_id),
 foreign key(game,week_start) references public.bf_minigame_weeks(game,week_start),
 check(wins>0 or won_coins>0));
create index bf_minigame_weekly_order
 on public.bf_minigame_weekly_entries(game,week_start,won_coins desc,wins desc,last_win_at,user_id);
create table public.bf_minigame_weekly_prizes(
 game text not null,week_start date not null,
 user_id uuid not null references public.profiles(id) on delete cascade,
 position integer not null check(position between 1 and 100),
 coins integer not null,mythics integer not null,
 message_id uuid not null unique references public.bf_inbox_messages,
 mythic_cards jsonb,primary key(game,week_start,user_id),unique(game,week_start,position),
 foreign key(game,week_start) references public.bf_minigame_weeks(game,week_start),
 check(coins=case when position<=10 then 21000-position*1000 else 10000 end),
 check(mythics=case when position<=10 then 3 else 1 end));

alter table public.bf_minigame_weekly_config enable row level security;
alter table public.bf_minigame_weeks enable row level security;
alter table public.bf_minigame_weekly_entries enable row level security;
alter table public.bf_minigame_weekly_prizes enable row level security;
revoke all on public.bf_minigame_weekly_config,public.bf_minigame_weeks,
 public.bf_minigame_weekly_entries,public.bf_minigame_weekly_prizes from public,anon,authenticated;
grant select on public.bf_minigame_weekly_entries,public.bf_minigame_weekly_prizes to authenticated;
create policy minigame_weekly_own_entries on public.bf_minigame_weekly_entries
 for select to authenticated using(user_id=auth.uid());
create policy minigame_weekly_own_prizes on public.bf_minigame_weekly_prizes
 for select to authenticated using(user_id=auth.uid());

-- Backfill only this rollout week, not historical prize weeks.
insert into public.bf_minigame_records(user_id,game,mode,match_id,outcome,completed_at)
 select user_id,'chess',difficulty,id,position->>'outcome',finished_at from public.bf_chess_games
 where finished_at>=((select first_week from public.bf_minigame_weekly_config)::timestamp at time zone 'UTC')
  and position->>'outcome' in('win','loss','draw') on conflict do nothing;
insert into public.bf_minigame_records(user_id,game,mode,match_id,outcome,completed_at)
 select user_id,'checkers',difficulty,id,position->>'outcome',finished_at from public.bf_checkers_games
 where finished_at>=((select first_week from public.bf_minigame_weekly_config)::timestamp at time zone 'UTC')
  and position->>'outcome' in('win','loss','draw') on conflict do nothing;
insert into public.bf_minigame_records(user_id,game,mode,match_id,outcome,completed_at)
 select user_id,'beastdoku',difficulty,id,'win',completed_at from public.bf_beastdoku_puzzles
 where completed_at>=((select first_week from public.bf_minigame_weekly_config)::timestamp at time zone 'UTC')
  and abandoned_at is null on conflict do nothing;
insert into public.bf_minigame_weeks(game,week_start)
 select g,(select first_week from public.bf_minigame_weekly_config)
 from unnest(array['blackjack','chess','checkers','beastdoku']) g;
insert into public.bf_minigame_weekly_entries(game,week_start,user_id,wins,last_win_at)
 select game,public.bf_ranked_week_start(completed_at),user_id,count(*)::integer,max(completed_at)
 from public.bf_minigame_records
 where game in('blackjack','chess','checkers','beastdoku') and outcome='win'
  and public.bf_ranked_week_start(completed_at)=(select first_week from public.bf_minigame_weekly_config)
 group by 1,2,3;

-- Blackjack follows YouKnow: count positive, server-recorded coin payouts for wins,
-- not match count or the wager charged before play.
insert into public.bf_minigame_weekly_entries(game,week_start,user_id,wins,won_coins,last_win_at)
 select 'blackjack',public.bf_ranked_week_start(e.created_at),e.user_id,0,sum(e.amount),max(e.created_at)
 from public.bf_coin_events e
 where e.kind='minigame' and e.details->>'game'='blackjack' and e.details->>'outcome'='win'
  and e.amount>0 and e.event_key like 'mini-result:%'
  and public.bf_ranked_week_start(e.created_at)=(select first_week from public.bf_minigame_weekly_config)
 group by 1,2,3
 on conflict(game,week_start,user_id) do update set
  won_coins=bf_minigame_weekly_entries.won_coins+excluded.won_coins,
  last_win_at=greatest(bf_minigame_weekly_entries.last_win_at,excluded.last_win_at);

create function public.bf_minigame_weekly_record() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
declare w date:=public.bf_ranked_week_start(new.completed_at);
begin
 if w<(select first_week from public.bf_minigame_weekly_config) then return new;end if;
 perform pg_advisory_xact_lock(hashtextextended('minigame-week:'||new.game||':'||w,0));
 insert into public.bf_minigame_weeks(game,week_start) values(new.game,w) on conflict do nothing;
 if exists(select 1 from public.bf_minigame_weeks where game=new.game and week_start=w and settled_at is not null) then
  raise exception 'Minigame week has settled; retry match finalization';
 end if;
 insert into public.bf_minigame_weekly_entries(game,week_start,user_id,wins,last_win_at)
  values(new.game,w,new.user_id,1,new.completed_at)
 on conflict(game,week_start,user_id) do update
  set wins=bf_minigame_weekly_entries.wins+1,
   last_win_at=greatest(bf_minigame_weekly_entries.last_win_at,excluded.last_win_at);
 return new;
end $$;
create trigger bf_minigame_weekly_result after insert on public.bf_minigame_records
 for each row when(new.game in('blackjack','chess','checkers','beastdoku') and new.outcome='win')
 execute function public.bf_minigame_weekly_record();

create function public.bf_minigame_weekly_blackjack_coin() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
declare w date:=public.bf_ranked_week_start(new.created_at);
begin
 if w<(select first_week from public.bf_minigame_weekly_config) then return new;end if;
 perform pg_advisory_xact_lock(hashtextextended('minigame-week:blackjack:'||w,0));
 insert into public.bf_minigame_weeks(game,week_start) values('blackjack',w) on conflict do nothing;
 if exists(select 1 from public.bf_minigame_weeks where game='blackjack' and week_start=w and settled_at is not null) then
  raise exception 'Blackjack week has settled; retry match finalization';
 end if;
 insert into public.bf_minigame_weekly_entries(game,week_start,user_id,wins,won_coins,last_win_at)
  values('blackjack',w,new.user_id,0,new.amount,new.created_at)
 on conflict(game,week_start,user_id) do update set
  won_coins=bf_minigame_weekly_entries.won_coins+excluded.won_coins,
  last_win_at=greatest(bf_minigame_weekly_entries.last_win_at,excluded.last_win_at);
 return new;
end $$;
create trigger bf_minigame_weekly_blackjack_coin_receipt after insert on public.bf_coin_events
 for each row when(new.kind='minigame' and new.amount>0 and new.details->>'game'='blackjack'
  and new.details->>'outcome'='win' and new.event_key like 'mini-result:%')
 execute function public.bf_minigame_weekly_blackjack_coin();

create function public.bf_minigame_weekly_settle() returns integer
language plpgsql security definer set search_path=public,pg_temp as $$
declare w record;e record;mid uuid;payout jsonb;processed integer:=0;title text;
begin
 for w in select game,week_start from public.bf_minigame_weeks where settled_at is null
  and ((week_start+7)::timestamp at time zone 'UTC')<=clock_timestamp() order by week_start,game loop
  perform pg_advisory_xact_lock(hashtextextended('minigame-week:'||w.game||':'||w.week_start,0));
  if exists(select 1 from public.bf_minigame_weeks where game=w.game and week_start=w.week_start and settled_at is not null) then continue;end if;
   with ranked as(select user_id,row_number() over(order by
    case when game='blackjack' then won_coins else wins::bigint end desc,last_win_at,user_id)::integer position
   from public.bf_minigame_weekly_entries where game=w.game and week_start=w.week_start)
   update public.bf_minigame_weekly_entries t set final_position=r.position from ranked r
   where t.game=w.game and t.week_start=w.week_start and t.user_id=r.user_id;
  title:=case w.game when 'beastdoku' then 'Beastdoku' when 'blackjack' then 'Blackjack' when 'chess' then 'Chess' else 'Checkers' end;
  for e in select * from public.bf_minigame_weekly_entries
   where game=w.game and week_start=w.week_start and final_position<=100 order by final_position loop
   payout:=public.bf_youknow_weekly_reward(e.final_position);
   insert into public.bf_inbox_messages(sender_name,request_id,audience,target_id,title,body,gifts,request_payload)
    values(title||' Weekly',md5('minigame-week:'||w.game||':'||w.week_start||':'||e.user_id)::uuid,'player',e.user_id,
     title||' weekly prize · #'||e.final_position,
      'You finished #'||e.final_position||' for the UTC week of '||w.week_start||' with '||
       case when w.game='blackjack' then e.won_coins||' coins won'
        when w.game='beastdoku' then e.wins||' puzzles cleared' else e.wins||' wins' end||
       '. Claim your coins and guaranteed Mythic animal rewards below. Each minigame awards its own weekly prizes.',
     jsonb_build_array(jsonb_build_object('kind','coins','quantity',(payout->>'coins')::integer,'name','Coins'),
      jsonb_build_object('kind','minigame_weekly_mythic','key',w.game,'quantity',(payout->>'mythics')::integer,'name','Random Mythic animal')),
     jsonb_build_object('source','minigame_weekly','game',w.game,'week_start',w.week_start,'position',e.final_position)) returning id into mid;
   insert into public.bf_inbox_recipients(user_id,message_id) values(e.user_id,mid);
   insert into public.bf_minigame_weekly_prizes(game,week_start,user_id,position,coins,mythics,message_id)
    values(w.game,w.week_start,e.user_id,e.final_position,(payout->>'coins')::integer,(payout->>'mythics')::integer,mid);
   processed:=processed+1;
  end loop;
  update public.bf_minigame_weeks set settled_at=clock_timestamp() where game=w.game and week_start=w.week_start;
 end loop;
 return processed;
end $$;

create function public.bf_minigame_weekly_grant(p_user uuid,p_message uuid) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare a public.bf_minigame_weekly_prizes;t record;c public.cards;items jsonb:='[]';i integer;
begin
 select * into a from public.bf_minigame_weekly_prizes where user_id=p_user and message_id=p_message for update;
 if a.message_id is null then raise exception 'Invalid weekly minigame prize entitlement';end if;
 if a.mythic_cards is not null then return a.mythic_cards;end if;
 for i in 1..a.mythics loop
  select * into t from public.bf_youknow_mythic_pool(p_user) order by random() limit 1;
  if not found then raise exception 'No eligible Mythic animal is currently available. Your complete prize remains in your inbox; try again when cards are available or use duplicates to free copy capacity.';end if;
  select * into c from public.cards where owner_id=p_user and source_catalog_id=t.id and copies<99 order by created_at,id limit 1 for update;
  if found then update public.cards set copies=copies+1,rarity='mythical' where id=c.id returning * into c;
  else
   insert into public.cards(owner_id,name,element,power,category,rarity,source_catalog_id,species,art_seed,description)
    values(p_user,t.name,t.element,t.power,'Animal','mythical',t.id,t.species,t.art_seed,'A Mythic reward from a weekly minigame leaderboard. Power is unchanged from the catalog.') returning * into c;
  end if;
  items:=items||jsonb_build_array(to_jsonb(c));
 end loop;
 update public.bf_minigame_weekly_prizes set mythic_cards=items where user_id=p_user and message_id=p_message;
 return items;
end $$;

-- Extend the inspected claim routine, retaining its ownership/receipt/wallet locks.
do $$
declare body text;old text;replacement text;
begin
 body:=pg_get_functiondef('public.bf_inbox_claim(uuid)'::regprocedure);
 old:='if g->>''kind''=''youknow_mythic'' then';
 if strpos(body,old)=0 then raise exception 'Unexpected inbox weekly gift definition';end if;
 replacement:='if g->>''kind''=''minigame_weekly_mythic'' then
   if not exists(select 1 from public.bf_minigame_weekly_prizes where user_id=uid and message_id=m.id and mythics=qty and game=g->>''key'') then raise exception ''Invalid weekly minigame prize quantity'';end if;
   perform public.bf_minigame_weekly_grant(uid,m.id);
  elsif g->>''kind''=''youknow_mythic'' then';
 body:=replace(body,old,replacement);
 old:='update public.bf_inbox_recipients set claimed_at=clock_timestamp()';
 if strpos(body,old)=0 then raise exception 'Unexpected inbox receipt definition';end if;
 replacement:='if exists(select 1 from public.bf_minigame_weekly_prizes where user_id=uid and message_id=m.id) then
  result:=result||jsonb_build_object(''mythic_cards'',(select mythic_cards from public.bf_minigame_weekly_prizes where user_id=uid and message_id=m.id));
 end if;
 update public.bf_inbox_recipients set claimed_at=clock_timestamp()';
 execute replace(body,old,replacement);
end $$;

create function public.bf_minigame_weekly_state(p_game text,p_week date default null) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid();current_week date:=public.bf_ranked_week_start(clock_timestamp());
 w date:=coalesce(p_week,current_week);closed boolean;board jsonb;mine jsonb;periods jsonb;
begin
 if uid is null then raise exception 'Sign in required';end if;
 if p_game is null or p_game not in('blackjack','chess','checkers','beastdoku') then raise exception 'Invalid minigame leaderboard';end if;
 if w<(select first_week from public.bf_minigame_weekly_config) or w>current_week or extract(isodow from w)<>1 then raise exception 'Invalid leaderboard week';end if;
 insert into public.bf_minigame_weeks(game,week_start) values(p_game,current_week),(p_game,w) on conflict do nothing;
 perform public.bf_minigame_weekly_settle();
 select settled_at is not null into closed from public.bf_minigame_weeks where game=p_game and week_start=w;
 with ranked as(select t.*,coalesce(final_position,row_number() over(order by
  case when game='blackjack' then won_coins else wins::bigint end desc,last_win_at,user_id)::integer) position
  from public.bf_minigame_weekly_entries t where game=p_game and week_start=w),
 rows as(select jsonb_build_object('position',r.position,'user_id',r.user_id,'username',p.username,
   'wins',r.wins,'won_coins',r.won_coins,
   'score',case when p_game='blackjack' then r.won_coins else r.wins end,
   'reward',public.bf_youknow_weekly_reward(r.position)) item,r.position
  from ranked r join public.profiles p on p.id=r.user_id where r.position<=100)
 select coalesce(jsonb_agg(item order by position),'[]') into board from rows;
 with ranked as(select t.*,coalesce(final_position,row_number() over(order by
  case when game='blackjack' then won_coins else wins::bigint end desc,last_win_at,user_id)::integer) position
  from public.bf_minigame_weekly_entries t where game=p_game and week_start=w)
 select jsonb_build_object('position',r.position,'wins',r.wins,'won_coins',r.won_coins,
  'score',case when p_game='blackjack' then r.won_coins else r.wins end,
  'reward',public.bf_youknow_weekly_reward(r.position),
  'prize',case when a.message_id is not null then jsonb_build_object('message_id',a.message_id,'claimed',ir.claimed_at is not null) end)
 into mine from ranked r left join public.bf_minigame_weekly_prizes a
  on a.game=r.game and a.week_start=r.week_start and a.user_id=r.user_id
 left join public.bf_inbox_recipients ir on ir.message_id=a.message_id and ir.user_id=uid where r.user_id=uid;
 select coalesce(jsonb_agg(jsonb_build_object('week_start',week_start,'settled',settled_at is not null) order by week_start desc),'[]')
 into periods from public.bf_minigame_weeks where game=p_game and week_start<=current_week;
 return jsonb_build_object('game',p_game,'week_start',w,'week_end',(w+7)::timestamp at time zone 'UTC','server_time',clock_timestamp(),
  'settled',coalesce(closed,false),'weeks',periods,'leaderboard',board,
  'own',coalesce(mine,jsonb_build_object('position',null,'wins',0,'won_coins',0,'score',0,'reward',null,'prize',null)),
  'mythic_pool_size',(select count(*) from public.bf_youknow_mythic_pool(uid)));
end $$;

revoke all on function public.bf_record_solo_minigame_result(),public.bf_minigame_weekly_record(),
 public.bf_minigame_weekly_blackjack_coin(),public.bf_minigame_weekly_settle(),public.bf_minigame_weekly_grant(uuid,uuid),
 public.bf_minigame_weekly_state(text,date) from public,anon,authenticated;
grant execute on function public.bf_minigame_weekly_state(text,date) to authenticated;
grant execute on function public.bf_minigame_weekly_settle() to service_role;
notify pgrst,'reload schema';
commit;
