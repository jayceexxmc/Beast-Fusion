begin;

create or replace function public.finish_match(p_match_id uuid)
returns jsonb
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare
  v_match public.matches;
  v_profile public.profiles;
  v_level_before integer;
  v_human integer;
  v_opponent integer;
  v_xp integer;
  v_outcome text;
  v_won boolean := false;
  v_draw boolean := false;
  v_scores integer[];
  v_top integer;
  v_score_multiplier integer := 1;
begin
  select * into v_match from public.matches
    where id=p_match_id and owner_id=auth.uid() for update;
  if v_match.id is null then raise exception 'Match not found'; end if;
  if v_match.forfeited then
    return jsonb_build_object('xp',0,'outcome','loss','scores',to_jsonb(v_match.scores),
      'already_awarded',true,'forfeited',true);
  end if;
  if v_match.current_turn<>6 or v_match.status<>'completed' then
    raise exception 'Complete all six turns before claiming a result';
  end if;
  if v_match.xp_awarded>0 or v_match.outcome is not null then
    select * into v_profile from public.profiles where id=auth.uid();
    return jsonb_build_object('xp',v_match.xp_awarded,'outcome',v_match.outcome,
      'scores',to_jsonb(v_match.scores),'total_xp',v_profile.total_xp,'level',v_profile.level,
      'already_awarded',true,
      'score_bonus_multiplier',case when coalesce(v_match.scores[1],0)>=30 then 2 else 1 end);
  end if;

  v_scores:=v_match.scores;
  v_human:=v_scores[1];
  if v_match.mode='2v2' then
    -- The bonus is based on the player's own seat score, not the teammate's points.
    v_human:=v_scores[1]+v_scores[3];
    v_opponent:=v_scores[2]+v_scores[4];
    v_draw:=v_human=v_opponent;
    v_won:=v_human>v_opponent;
  elsif v_match.mode='battle-royale' then
    select max(s) into v_top from unnest(v_scores) s;
    v_draw:=false;
    v_won:=(select count(*) from unnest(v_scores) s where s>v_scores[1])<2;
  else
    v_opponent:=v_scores[2];
    v_draw:=v_human=v_opponent;
    v_won:=v_human>v_opponent;
  end if;
  v_outcome:=case when v_draw then 'draw' when v_won then 'win' else 'loss' end;
  v_xp:=case
    when v_draw then 70
    when v_match.mode='battle-royale' and v_won then 120
    when v_match.mode='battle-royale' then 40
    when v_won then 100
    else 40
  end;
  if coalesce(v_scores[1],0)>=30 then
    v_xp:=v_xp*2;
    v_score_multiplier:=2;
  end if;

  perform set_config('bf.reward_match_id',p_match_id::text,true);
  perform set_config('bf.reward_room_id','',true);
  select level into v_level_before from public.profiles where id=auth.uid();
  update public.profiles set total_xp=total_xp+v_xp,
    level=public.level_for_xp(total_xp+v_xp),
    wins=wins+case when v_won then 1 else 0 end,
    losses=losses+case when not v_won and not v_draw then 1 else 0 end,
    matches_played=matches_played+1
    where id=auth.uid() returning * into v_profile;
  update public.matches set xp_awarded=v_xp,outcome=v_outcome,
    level_before=v_level_before,level_after=v_profile.level
    where id=p_match_id;
  return jsonb_build_object('xp',v_xp,'outcome',v_outcome,'scores',to_jsonb(v_scores),
    'total_xp',v_profile.total_xp,'level',v_profile.level,'already_awarded',false,
    'score_bonus_multiplier',v_score_multiplier);
end
$$;

create or replace function public.bf_reward(p_match uuid)
returns void
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare
  m public.bf_matches;
  r public.bf_rooms;
  s public.bf_seats;
  top integer;
  a integer;
  b integer;
  v_winners integer[]:='{}';
  v_xp integer;
  v_outcome text;
  before_level integer;
  after_level integer;
  added integer;
begin
  select * into m from public.bf_matches where id=p_match for update;
  if m.state<>'completed' then raise exception 'Match is not complete'; end if;
  select * into r from public.bf_rooms where id=m.room_id;
  if r.mode='2v2' then
    a:=m.scores[1]+m.scores[3];
    b:=m.scores[2]+m.scores[4];
    v_winners:=case when a=b then array[0,1,2,3] when a>b then array[0,2] else array[1,3] end;
  else
    select max(x) into top from unnest(m.scores) x;
    select array_agg(i-1 order by i) into v_winners from generate_subscripts(m.scores,1) i
      where case when r.mode='battle-royale' then
        (select count(*) from unnest(m.scores) other_score where other_score>m.scores[i])<2
      else m.scores[i]=top end;
  end if;
  update public.bf_matches set winners=v_winners where id=p_match;
  for s in select * from public.bf_seats
    where room_id=r.id and not is_bot and forfeited_at is null order by user_id
  loop
    v_outcome:=case when r.mode='battle-royale' then
      case when s.seat=any(v_winners) then 'win' else 'loss' end
      when s.seat=any(v_winners) then
        case when (r.mode='2v2' and cardinality(v_winners)=4)
          or (r.mode<>'2v2' and cardinality(v_winners)>1) then 'draw' else 'win' end
      else 'loss' end;
    v_xp:=case when v_outcome='draw' then 70 when v_outcome='loss' then 40
      when r.mode='battle-royale' then 120 else 100 end;
    if coalesce(m.scores[s.seat+1],0)>=30 then v_xp:=v_xp*2; end if;
    perform set_config('bf.reward_match_id',p_match::text,true);
    perform set_config('bf.reward_room_id',r.id::text,true);
    select level into before_level from public.profiles where id=s.user_id for update;
    after_level:=public.level_for_xp((select total_xp from public.profiles where id=s.user_id)+v_xp);
    insert into public.bf_rewards(match_id,user_id,xp,outcome,level_before,level_after)
      values(p_match,s.user_id,v_xp,v_outcome,before_level,after_level) on conflict do nothing;
    get diagnostics added=row_count;
    if added=1 then
      update public.profiles set total_xp=total_xp+v_xp,level=after_level,
        wins=wins+case when v_outcome='win' then 1 else 0 end,
        losses=losses+case when v_outcome='loss' then 1 else 0 end,
        matches_played=matches_played+1 where id=s.user_id;
    end if;
  end loop;
  update public.bf_rooms set status='completed',version=version+1 where id=r.id;
  delete from public.bf_activity where room_id=r.id;
  delete from public.bf_queue where room_id=r.id;
end
$$;

create or replace function public.bf_match_coin_reward()
returns trigger
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare
  rules public.bf_economy_rules;
  uid uuid;
  mid uuid;
  room uuid;
  xp integer;
  score integer:=0;
  score_multiplier integer:=1;
  outcome text;
  mode text;
  prefix text;
  streak integer;
  base integer;
  bonus integer;
begin
  select * into rules from public.bf_economy_rules;
  if tg_table_name='matches' then
    if old.xp_awarded>0 or new.xp_awarded<=0 or new.status<>'completed' then return new; end if;
    uid:=new.owner_id;mid:=new.id;xp:=new.xp_awarded;outcome:=new.outcome;mode:=new.mode;prefix:='solo:';
    score:=coalesce(new.scores[1],0);
  else
    uid:=new.user_id;mid:=new.match_id;xp:=new.xp;outcome:=new.outcome;prefix:='online:';
    select r.mode,r.id,m.scores[seat.seat+1]
      into mode,room,score
      from public.bf_matches m
      join public.bf_rooms r on r.id=m.room_id
      join public.bf_seats seat on seat.room_id=r.id and seat.user_id=uid and not seat.is_bot
      where m.id=mid;
  end if;
  if outcome not in ('win','loss','draw') or outcome is null then raise exception 'Invalid arena reward outcome'; end if;
  insert into public.bf_wallets(user_id) values(uid) on conflict do nothing;
  perform 1 from public.bf_wallets where user_id=uid for update;
  if exists(select 1 from public.bf_coin_events where user_id=uid and event_key=prefix||mid) then return new; end if;
  insert into public.bf_arena_streaks(user_id) values(uid) on conflict do nothing;
  update public.bf_arena_streaks
    set current_streak=case when outcome='win' then current_streak+1 else 0 end,
        updated_at=clock_timestamp()
    where user_id=uid returning current_streak into streak;
  base:=case when outcome='draw' then rules.draw when outcome='loss' then rules.loss
    when mode='battle-royale' then rules.royale_win else rules.win end;
  bonus:=case when outcome='win' then streak*5 else 0 end;
  score_multiplier:=case when coalesce(score,0)>=30 then 2 else 1 end;
  perform public.bf_credit_coins(uid,prefix||mid,'match',(base+bonus)*score_multiplier,
    jsonb_strip_nulls(jsonb_build_object(
      'match_id',mid,'room_id',room,'mode',mode,'outcome',outcome,'xp',xp,
      'base_coins',base,'streak_bonus',bonus,'win_streak',streak,
      'match_score',score,'score_bonus_multiplier',score_multiplier
    )));
  return new;
end
$$;

revoke all on function public.bf_reward(uuid) from public,anon,authenticated;
revoke all on function public.bf_match_coin_reward() from public,anon,authenticated;

select pg_notify('pgrst','reload schema');
commit;
