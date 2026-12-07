begin;
create table public.bf_youknow_weekly_config(
 singleton boolean primary key default true check(singleton),
 first_week date not null check(extract(isodow from first_week)=1));
insert into public.bf_youknow_weekly_config values(true,public.bf_ranked_week_start(clock_timestamp()));
create table public.bf_youknow_weeks(
 week_start date primary key check(extract(isodow from week_start)=1),
 settled_at timestamptz);
create table public.bf_youknow_weekly_entries(
 week_start date not null references public.bf_youknow_weeks,
 user_id uuid not null references public.profiles(id) on delete cascade,
 won_coins bigint not null check(won_coins>0),
 wins integer not null check(wins>0),last_win_at timestamptz not null,
 final_position integer check(final_position>0),primary key(week_start,user_id));
create index bf_youknow_weekly_order on public.bf_youknow_weekly_entries(week_start,won_coins desc,last_win_at,user_id);
create table public.bf_youknow_weekly_prizes(
 week_start date not null references public.bf_youknow_weeks,
 user_id uuid not null references public.profiles(id) on delete cascade,
 position integer not null check(position between 1 and 100),
 coins integer not null,mythics integer not null,
 message_id uuid not null unique references public.bf_inbox_messages,
 mythic_cards jsonb,primary key(week_start,user_id),unique(week_start,position),
 check(coins=case when position<=10 then 21000-position*1000 else 10000 end),
 check(mythics=case when position<=10 then 3 else 1 end));

alter table public.bf_youknow_weekly_config enable row level security;
alter table public.bf_youknow_weeks enable row level security;
alter table public.bf_youknow_weekly_entries enable row level security;
alter table public.bf_youknow_weekly_prizes enable row level security;
revoke all on public.bf_youknow_weekly_config,public.bf_youknow_weeks,public.bf_youknow_weekly_entries,public.bf_youknow_weekly_prizes from public,anon,authenticated;
grant select on public.bf_youknow_weekly_entries,public.bf_youknow_weekly_prizes to authenticated;
create policy youknow_weekly_own_entries on public.bf_youknow_weekly_entries for select to authenticated using(user_id=auth.uid());
create policy youknow_weekly_own_prizes on public.bf_youknow_weekly_prizes for select to authenticated using(user_id=auth.uid());

create function public.bf_youknow_weekly_reward(p_position integer) returns jsonb
language sql immutable set search_path=public,pg_temp as $$
 select case when p_position between 1 and 100 then jsonb_build_object(
  'coins',case when p_position<=10 then 21000-p_position*1000 else 10000 end,
  'mythics',case when p_position<=10 then 3 else 1 end) end
$$;

-- Only this rollout week is backfilled; no retroactive prizes for earlier weeks.
insert into public.bf_youknow_weeks values(public.bf_ranked_week_start(clock_timestamp()),null);
insert into public.bf_youknow_weekly_entries(week_start,user_id,won_coins,wins,last_win_at)
 select public.bf_ranked_week_start(e.created_at),e.user_id,sum(e.amount),count(*)::integer,max(e.created_at)
 from public.bf_coin_events e join public.profiles p on p.id=e.user_id
 where e.created_at>=(public.bf_ranked_week_start(clock_timestamp())::timestamp at time zone 'UTC')
  and e.kind='minigame' and e.details->>'game'='youknow' and e.details->>'outcome'='win'
  and e.amount>0 and e.event_key like 'mini-result:%'
 group by 1,2;

create function public.bf_youknow_weekly_record() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
declare w date:=public.bf_ranked_week_start(new.created_at);
begin
 if w<(select first_week from public.bf_youknow_weekly_config) then return new;end if;
 perform pg_advisory_xact_lock(hashtextextended('youknow-week:'||w,0));
 insert into public.bf_youknow_weeks values(w,null) on conflict do nothing;
 if exists(select 1 from public.bf_youknow_weeks where week_start=w and settled_at is not null) then
  -- A transaction crossing the closing boundary retries with a fresh receipt timestamp.
  raise exception 'YouKnow week has settled; retry match finalization';
 end if;
 insert into public.bf_youknow_weekly_entries(week_start,user_id,won_coins,wins,last_win_at)
  values(w,new.user_id,new.amount,1,new.created_at)
 on conflict(week_start,user_id) do update set won_coins=bf_youknow_weekly_entries.won_coins+excluded.won_coins,
  wins=bf_youknow_weekly_entries.wins+1,last_win_at=greatest(bf_youknow_weekly_entries.last_win_at,excluded.last_win_at);
 return new;
end $$;
create trigger bf_youknow_weekly_coin_receipt after insert on public.bf_coin_events
 for each row when(new.kind='minigame' and new.amount>0 and new.details->>'game'='youknow'
  and new.details->>'outcome'='win' and new.event_key like 'mini-result:%')
 execute function public.bf_youknow_weekly_record();

create function public.bf_youknow_weekly_settle() returns integer
language plpgsql security definer set search_path=public,pg_temp as $$
declare w record;e record;mid uuid;payout jsonb;processed integer:=0;
begin
 for w in select week_start from public.bf_youknow_weeks where settled_at is null
  and ((week_start+7)::timestamp at time zone 'UTC')<=clock_timestamp() order by week_start loop
  perform pg_advisory_xact_lock(hashtextextended('youknow-week:'||w.week_start,0));
  if exists(select 1 from public.bf_youknow_weeks where week_start=w.week_start and settled_at is not null) then continue;end if;
  with ranked as(select user_id,row_number() over(order by won_coins desc,last_win_at,user_id)::integer position
   from public.bf_youknow_weekly_entries where week_start=w.week_start)
   update public.bf_youknow_weekly_entries t set final_position=r.position from ranked r
    where t.week_start=w.week_start and t.user_id=r.user_id;
  for e in select t.*,p.username from public.bf_youknow_weekly_entries t join public.profiles p on p.id=t.user_id
   where t.week_start=w.week_start and t.final_position<=100 order by final_position loop
   payout:=public.bf_youknow_weekly_reward(e.final_position);
   insert into public.bf_inbox_messages(sender_name,request_id,audience,target_id,title,body,gifts,request_payload)
    values('YouKnow Weekly',md5('youknow-week:'||w.week_start||':'||e.user_id)::uuid,'player',e.user_id,
     'YouKnow weekly prize · #'||e.final_position,
     'You finished #'||e.final_position||' for the UTC week of '||w.week_start||', winning '||e.won_coins||' coins. Claim your coins and guaranteed Mythic animal rewards below.',
     jsonb_build_array(jsonb_build_object('kind','coins','quantity',(payout->>'coins')::integer,'name','Coins'),
      jsonb_build_object('kind','youknow_mythic','quantity',(payout->>'mythics')::integer,'name','Random Mythic animal')),
     jsonb_build_object('source','youknow_weekly','week_start',w.week_start,'position',e.final_position))
     returning id into mid;
   insert into public.bf_inbox_recipients(user_id,message_id) values(e.user_id,mid);
   insert into public.bf_youknow_weekly_prizes(week_start,user_id,position,coins,mythics,message_id)
    values(w.week_start,e.user_id,e.final_position,(payout->>'coins')::integer,(payout->>'mythics')::integer,mid);
   processed:=processed+1;
  end loop;
  update public.bf_youknow_weeks set settled_at=clock_timestamp() where week_start=w.week_start;
 end loop;
 return processed;
end $$;

create function public.bf_youknow_weekly_grant(p_user uuid,p_message uuid) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare a public.bf_youknow_weekly_prizes;t record;c public.cards;items jsonb:='[]';i integer;
begin
 select * into a from public.bf_youknow_weekly_prizes where user_id=p_user and message_id=p_message for update;
 if a.message_id is null then raise exception 'Invalid YouKnow prize entitlement';end if;
 if a.mythic_cards is not null then return a.mythic_cards;end if;
 for i in 1..a.mythics loop
  select * into t from public.bf_level_card_pool(p_user,'mythical') order by random() limit 1;
  if not found then raise exception 'No eligible Mythic animal is currently available. Your prize remains in your inbox; try again when cards are available or use duplicates to free copy capacity.';end if;
  select * into c from public.cards where owner_id=p_user and source_catalog_id=t.id and rarity='mythical' and copies<99 order by created_at,id limit 1 for update;
  if found then update public.cards set copies=copies+1 where id=c.id returning * into c;
  else
   insert into public.cards(owner_id,name,element,power,category,rarity,source_catalog_id,species,art_seed,description)
    values(p_user,t.name,t.element,t.power,'Animal','mythical',t.id,t.species,t.art_seed,'A Mythic reward from the weekly YouKnow leaderboard. Power is unchanged from the catalog.') returning * into c;
  end if;
  items:=items||jsonb_build_array(to_jsonb(c));
 end loop;
 update public.bf_youknow_weekly_prizes set mythic_cards=items where user_id=p_user and message_id=p_message;
 return items;
end $$;

-- Preserve every other inbox gift path and its existing exact-once lock.
do $$
declare body text;old text;replacement text;
begin
 body:=pg_get_functiondef('public.bf_inbox_claim(uuid)'::regprocedure);
 old:='if g->>''kind''=''raid_variant'' then';
 if strpos(body,old)=0 then raise exception 'Unexpected inbox claim gift definition';end if;
 replacement:='if g->>''kind''=''youknow_mythic'' then
   if not exists(select 1 from public.bf_youknow_weekly_prizes where user_id=uid and message_id=m.id and mythics=qty) then raise exception ''Invalid YouKnow prize quantity'';end if;
   perform public.bf_youknow_weekly_grant(uid,m.id);
  elsif g->>''kind''=''raid_variant'' then';
 body:=replace(body,old,replacement);
 old:='update public.bf_inbox_recipients set claimed_at=clock_timestamp()';
 if strpos(body,old)=0 then raise exception 'Unexpected inbox claim receipt definition';end if;
 replacement:='if exists(select 1 from public.bf_youknow_weekly_prizes where user_id=uid and message_id=m.id) then
  result:=result||jsonb_build_object(''mythic_cards'',(select mythic_cards from public.bf_youknow_weekly_prizes where user_id=uid and message_id=m.id));
 end if;
 update public.bf_inbox_recipients set claimed_at=clock_timestamp()';
 execute replace(body,old,replacement);
end $$;

create function public.bf_youknow_weekly_state(p_week date default null) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid();current_week date:=public.bf_ranked_week_start(clock_timestamp());
 w date:=coalesce(p_week,current_week);closed boolean;board jsonb;mine jsonb;periods jsonb;
begin
 if uid is null then raise exception 'Sign in required';end if;
 if w<(select first_week from public.bf_youknow_weekly_config) or w>current_week or extract(isodow from w)<>1 then raise exception 'Invalid leaderboard week';end if;
 insert into public.bf_youknow_weeks values(current_week,null) on conflict do nothing;
 perform public.bf_youknow_weekly_settle();
 select settled_at is not null into closed from public.bf_youknow_weeks where week_start=w;
 with ranked as(select t.*,coalesce(final_position,row_number() over(order by won_coins desc,last_win_at,user_id)::integer) position
  from public.bf_youknow_weekly_entries t where week_start=w),
 rows as(select jsonb_build_object('position',r.position,'user_id',r.user_id,'username',p.username,
  'won_coins',r.won_coins,'wins',r.wins,'reward',public.bf_youknow_weekly_reward(r.position)) item,r.position
  from ranked r join public.profiles p on p.id=r.user_id where r.position<=100)
 select coalesce(jsonb_agg(item order by position),'[]') into board from rows;
 with ranked as(select t.*,coalesce(final_position,row_number() over(order by won_coins desc,last_win_at,user_id)::integer) position
  from public.bf_youknow_weekly_entries t where week_start=w)
 select jsonb_build_object('position',r.position,'won_coins',r.won_coins,'wins',r.wins,
  'reward',public.bf_youknow_weekly_reward(r.position),
  'prize',case when a.message_id is not null then jsonb_build_object('message_id',a.message_id,'claimed',ir.claimed_at is not null) end)
 into mine from ranked r left join public.bf_youknow_weekly_prizes a on a.week_start=r.week_start and a.user_id=r.user_id
 left join public.bf_inbox_recipients ir on ir.message_id=a.message_id and ir.user_id=uid where r.user_id=uid;
 select coalesce(jsonb_agg(jsonb_build_object('week_start',week_start,'settled',settled_at is not null) order by week_start desc),'[]')
 into periods from public.bf_youknow_weeks where week_start<=current_week;
 return jsonb_build_object('week_start',w,'week_end',(w+7)::timestamp at time zone 'UTC','server_time',clock_timestamp(),
  'settled',coalesce(closed,false),'weeks',periods,'leaderboard',board,
  'own',coalesce(mine,jsonb_build_object('position',null,'won_coins',0,'wins',0,'reward',null,'prize',null)),
  'mythic_pool_size',(select count(*) from public.bf_level_card_pool(uid,'mythical')));
end $$;
revoke all on function public.bf_youknow_weekly_record(),public.bf_youknow_weekly_reward(integer),
 public.bf_youknow_weekly_settle(),public.bf_youknow_weekly_grant(uuid,uuid),public.bf_youknow_weekly_state(date) from public,anon,authenticated;
grant execute on function public.bf_youknow_weekly_state(date) to authenticated;
grant execute on function public.bf_youknow_weekly_settle() to service_role;
notify pgrst,'reload schema';
commit;
