begin;
create table public.bf_mini_xp_rewards (
 room_id uuid not null references public.bf_mini_rooms(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade,
 seat integer not null check(seat between 0 and 3),
 outcome text not null check(outcome in('win','loss','draw')),
 xp integer not null check(xp=case outcome when 'win' then 100 when 'loss' then 40 else 70 end),
 level_before integer not null,level_after integer not null,created_at timestamptz not null default now(),
 primary key(room_id,user_id)
);
alter table public.bf_mini_xp_rewards enable row level security;
revoke all on public.bf_mini_xp_rewards from public,anon,authenticated;
grant select on public.bf_mini_xp_rewards to authenticated;
create policy bf_mini_xp_self on public.bf_mini_xp_rewards for select to authenticated using(user_id=auth.uid());

create function public.bf_mini_award_xp() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
declare s public.bf_mini_seats;result jsonb;earned integer;before_level integer;after_level integer;
 total integer;added integer;
begin
 if new.status<>'completed' or old.status='completed' or new.game not in('war','youknow') then return new; end if;
 for s in select * from public.bf_mini_seats where room_id=new.id and not is_bot
  and not forfeited and user_id is not null order by user_id loop
  select value into result from jsonb_array_elements(new.state->'results') where (value->>'seat')::integer=s.seat;
  if result->>'outcome' is null or result->>'outcome' not in('win','loss','draw') then raise exception 'Invalid XP result'; end if;
  earned:=case result->>'outcome' when 'win' then 100 when 'loss' then 40 else 70 end;
  select total_xp,level into total,before_level from public.profiles where id=s.user_id for update;
  if not found then raise exception 'Player profile unavailable'; end if;
  after_level:=public.level_for_xp(total+earned);
  insert into public.bf_mini_xp_rewards(room_id,user_id,seat,outcome,xp,level_before,level_after)
   values(new.id,s.user_id,s.seat,result->>'outcome',earned,before_level,after_level) on conflict do nothing;
  get diagnostics added=row_count;
  if added=1 then
   perform set_config('bf.reward_match_id','',true);
   perform set_config('bf.reward_room_id',new.id::text,true);
   update public.profiles set total_xp=total_xp+earned,level=after_level where id=s.user_id;
  end if;
 end loop;
 return new;
end $$;
revoke all on function public.bf_mini_award_xp() from public,anon,authenticated;
create trigger bf_mini_completed_xp after update of status on public.bf_mini_rooms
 for each row execute function public.bf_mini_award_xp();

do $$
declare definition text;old text;
begin
 -- Same profile-before-wallet lock order as existing account XP settlement.
 definition:=pg_get_functiondef('public.bf_mini_commit(uuid,integer,jsonb,uuid,uuid)'::regprocedure);
 old:='if jsonb_typeof(p_state->''results'')=''array'' then';
 if position(old in definition)=0 then raise exception 'Unexpected minigame commit definition'; end if;
 definition:=replace(definition,old,
  'if jsonb_typeof(p_state->''results'')=''array'' and r.game in(''war'',''youknow'') then
    perform 1 from public.profiles where id in
      (select user_id from public.bf_mini_seats where room_id=p_room and not is_bot and not forfeited)
      order by id for update;
   end if;
   '||old);
 execute definition;
 definition:=pg_get_functiondef('public.bf_mini_load(uuid,uuid,uuid)'::regprocedure);
 old:='return jsonb_build_object(''room'',to_jsonb(r),''seats'',seats,''already_applied'',';
 if position(old in definition)=0 then raise exception 'Unexpected minigame state definition'; end if;
 definition:=replace(definition,old,
  'return jsonb_build_object(''room'',to_jsonb(r),''seats'',seats,
    ''xp_rewards'',(select coalesce(jsonb_agg(jsonb_build_object(''seat'',seat,''xp'',xp,
      ''level_before'',level_before,''level_after'',level_after)),''[]''::jsonb)
      from public.bf_mini_xp_rewards where room_id=p_room),''already_applied'',');
 execute definition;
end $$;
commit;
