begin;

-- A forfeit below the existing effort threshold earns nothing: two knockouts
-- or one base hit are required before it is treated as a normal loss.
create or replace function public.bf_trophy_wars_finish(
  p_match_id uuid,p_state jsonb,p_winner text,p_forfeited boolean default false
)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
  match_row public.bf_trophy_wars_matches;
  uid uuid;
  player_stats jsonb:=coalesce(p_state->'stats'->'south','{}'::jsonb);
  knockouts integer:=greatest(0,coalesce((player_stats->>'knockouts')::integer,0));
  base_hits integer:=greatest(0,coalesce((player_stats->>'base_hits')::integer,0));
  won boolean:=p_winner='south';
  unearned_forfeit boolean:=false;
  coins_amount integer;
  xp_amount integer;
  gem_amount integer;
  xp_base integer;
  week_value date:=date_trunc('week',clock_timestamp() at time zone 'America/New_York')::date;
  gem_index integer;
  trophy_piece jsonb;
  trophy_wins integer;
  payout_value jsonb;
begin
  if p_winner not in ('north','south') then raise exception 'A completed match needs a winner'; end if;
  select * into match_row from public.bf_trophy_wars_matches where id=p_match_id for update;
  if match_row.id is null then raise exception 'Trophy Wars match not found'; end if;
  if match_row.payout is not null then return match_row.payout; end if;
  uid:=match_row.user_id;

  unearned_forfeit:=p_forfeited and knockouts<2 and base_hits<1;
  coins_amount:=((case when won then 1000 else 300 end)+knockouts*100+base_hits*200)/4;
  xp_base:=case when won then 600 else 200 end;
  xp_amount:=(xp_base+knockouts*100+base_hits*200)/4;
  if unearned_forfeit then
    coins_amount:=0;
    xp_amount:=0;
  end if;

  if coins_amount>0 then
    perform public.bf_credit_coins(uid,'trophy-wars:'||p_match_id::text,'minigame',coins_amount,
      jsonb_build_object('game','trophy_wars','match_id',p_match_id,'outcome',p_winner,
        'knockouts',knockouts,'base_hits',base_hits,'forfeit',p_forfeited));
  end if;
  if xp_amount>0 then
    update public.profiles
      set total_xp=total_xp+xp_amount,level=public.level_for_xp(total_xp+xp_amount)
      where id=uid;
  end if;

  gem_amount:=0;
  if not unearned_forfeit then
    gem_amount:=case when won then 20 else 5 end;
    for gem_index in 1..(knockouts+base_hits) loop
      gem_amount:=gem_amount+case when won then 5+floor(random()*6)::integer else 1+floor(random()*4)::integer end;
    end loop;
    insert into public.bf_trophy_wars_gem_events(user_id,event_key,amount,details)
      values(uid,'match:'||p_match_id::text,gem_amount,
        jsonb_build_object('match_id',p_match_id,'outcome',p_winner,'knockouts',knockouts,'base_hits',base_hits))
      on conflict(user_id,event_key) do nothing;
    if found then
      insert into public.bf_trophy_wars_gems(user_id,balance,updated_at)
        values(uid,gem_amount,clock_timestamp())
        on conflict(user_id) do update set balance=bf_trophy_wars_gems.balance+excluded.balance,
          updated_at=clock_timestamp();
    else
      select amount into gem_amount from public.bf_trophy_wars_gem_events
        where user_id=uid and event_key='match:'||p_match_id::text;
    end if;
  end if;

  if won then
    for trophy_piece in select value from jsonb_array_elements(coalesce(p_state->'pieces','[]'::jsonb)) value
      where value->>'side'='south' loop
      insert into public.bf_trophy_wars_trophy_progress(user_id,trophy_id,wins)
        values(uid,(trophy_piece->>'trophy_id')::uuid,1)
        on conflict(user_id,trophy_id) do update set wins=bf_trophy_wars_trophy_progress.wins+1,
          updated_at=clock_timestamp()
        returning wins into trophy_wins;
      if trophy_wins>=20 then
        update public.bf_trophy_wars_trophy_progress
          set gold_unlocked_at=coalesce(gold_unlocked_at,clock_timestamp()),updated_at=clock_timestamp()
          where user_id=uid and trophy_id=(trophy_piece->>'trophy_id')::uuid;
      end if;
    end loop;
  end if;

  if not unearned_forfeit then
    insert into public.bf_trophy_wars_weekly_scores(week_start,user_id,wins,knockouts,base_hits,score,updated_at)
      values(week_value,uid,case when won then 1 else 0 end,knockouts,base_hits,
        (case when won then 1000 else 0 end)+knockouts*100+base_hits*200,clock_timestamp())
      on conflict(week_start,user_id) do update set
        wins=bf_trophy_wars_weekly_scores.wins+excluded.wins,
        knockouts=bf_trophy_wars_weekly_scores.knockouts+excluded.knockouts,
        base_hits=bf_trophy_wars_weekly_scores.base_hits+excluded.base_hits,
        score=bf_trophy_wars_weekly_scores.score+excluded.score,
        updated_at=clock_timestamp();
  end if;

  payout_value:=jsonb_build_object('winner',p_winner,'coins',coins_amount,'xp',xp_amount,
    'gems',gem_amount,'knockouts',knockouts,'base_hits',base_hits,'forfeited',p_forfeited);
  update public.bf_trophy_wars_matches
    set state=p_state||jsonb_build_object('winner',p_winner,'payout',payout_value),
      payout=payout_value,forfeited=p_forfeited,status='completed',completed_at=clock_timestamp(),updated_at=clock_timestamp()
    where id=p_match_id;
  return payout_value;
end
$$;

create or replace function public.bf_trophy_wars_reward_coop_player(
  p_user_id uuid,p_match_id uuid,p_won boolean,p_stats jsonb,p_forfeited boolean
)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
  knockouts integer:=greatest(0,coalesce((p_stats->>'knockouts')::integer,0));
  base_hits integer:=greatest(0,coalesce((p_stats->>'base_hits')::integer,0));
  unearned_forfeit boolean:=p_forfeited
    and greatest(0,coalesce((p_stats->>'knockouts')::integer,0))<2
    and greatest(0,coalesce((p_stats->>'base_hits')::integer,0))<1;
  coin_amount integer;
  xp_amount integer;
  gem_amount integer;
  gem_index integer;
  week_value date:=date_trunc('week',clock_timestamp() at time zone 'America/New_York')::date;
begin
  coin_amount:=((case when p_won then 1000 else 300 end)+knockouts*100+base_hits*200)/4;
  xp_amount:=((case when p_won then 600 else 200 end)+knockouts*100+base_hits*200)/4;
  if unearned_forfeit then
    coin_amount:=0;
    xp_amount:=0;
  end if;

  if coin_amount>0 then
    perform public.bf_credit_coins(p_user_id,
      'trophy-wars-coop:'||p_match_id::text||':'||p_user_id::text,'minigame',coin_amount,
      jsonb_build_object('game','trophy_wars','match_id',p_match_id,
        'outcome',case when p_won then 'south' else 'north' end,
        'knockouts',knockouts,'base_hits',base_hits,'forfeit',p_forfeited));
  end if;
  if xp_amount>0 then
    update public.profiles set total_xp=total_xp+xp_amount,
      level=public.level_for_xp(total_xp+xp_amount) where id=p_user_id;
  end if;

  gem_amount:=0;
  if not unearned_forfeit then
    gem_amount:=case when p_won then 20 else 5 end;
    for gem_index in 1..(knockouts+base_hits) loop
      gem_amount:=gem_amount+case when p_won then 5+floor(random()*6)::integer else 1+floor(random()*4)::integer end;
    end loop;
    insert into public.bf_trophy_wars_gem_events(user_id,event_key,amount,details)
      values(p_user_id,'match:'||p_match_id::text,gem_amount,
        jsonb_build_object('match_id',p_match_id,'outcome',case when p_won then 'south' else 'north' end,
          'knockouts',knockouts,'base_hits',base_hits))
      on conflict(user_id,event_key) do nothing;
    if found then
      insert into public.bf_trophy_wars_gems(user_id,balance,updated_at)
        values(p_user_id,gem_amount,clock_timestamp())
        on conflict(user_id) do update set balance=bf_trophy_wars_gems.balance+excluded.balance,
          updated_at=clock_timestamp();
    else
      select amount into gem_amount from public.bf_trophy_wars_gem_events
        where user_id=p_user_id and event_key='match:'||p_match_id::text;
    end if;
  end if;

  if not unearned_forfeit then
    insert into public.bf_trophy_wars_weekly_scores(week_start,user_id,wins,knockouts,base_hits,score,updated_at)
      values(week_value,p_user_id,case when p_won then 1 else 0 end,knockouts,base_hits,
        (case when p_won then 1000 else 0 end)+knockouts*100+base_hits*200,clock_timestamp())
      on conflict(week_start,user_id) do update set
        wins=bf_trophy_wars_weekly_scores.wins+excluded.wins,
        knockouts=bf_trophy_wars_weekly_scores.knockouts+excluded.knockouts,
        base_hits=bf_trophy_wars_weekly_scores.base_hits+excluded.base_hits,
        score=bf_trophy_wars_weekly_scores.score+excluded.score,
        updated_at=clock_timestamp();
  end if;

  return jsonb_build_object('winner',case when p_won then 'south' else 'north' end,
    'coins',coin_amount,'xp',xp_amount,'gems',gem_amount,'knockouts',knockouts,
    'base_hits',base_hits,'forfeited',p_forfeited);
end
$$;

create or replace function public.bf_trophy_wars_award_piece_xp()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare
  piece jsonb;
  owner_id uuid;
  match_owner uuid:=new.user_id;
  left_user uuid:=nullif(new.state->>'co_op_left_user_id','')::uuid;
  forfeiter_payout jsonb;
  won boolean;
  earned integer;
  piece_trophy_id uuid;
begin
  if old.status='completed' or new.status<>'completed' then return new; end if;
  for piece in select item from jsonb_array_elements(coalesce(new.state->'pieces','[]'::jsonb)) as items(item)
    where item->>'side'='south'
  loop
    piece_trophy_id:=nullif(piece->>'trophy_id','')::uuid;
    owner_id:=coalesce(nullif(piece->>'owner_user_id','')::uuid,match_owner);
    if piece_trophy_id is null then continue; end if;
    if new.forfeited and owner_id=coalesce(left_user,match_owner) then
      forfeiter_payout:=case
        when left_user is null then new.state->'payout'
        else new.state->'payouts'->owner_id::text
      end;
      if coalesce((forfeiter_payout->>'coins')::integer,0)=0 then continue; end if;
    end if;
    won:=(new.state->>'winner'='south' and (left_user is null or owner_id<>left_user));
    earned:=(case when won then 30 else 10 end)
      +5*greatest(0,coalesce((piece->>'knockouts')::integer,0))
      +10*greatest(0,coalesce((piece->>'base_hits')::integer,0));
    insert into public.bf_trophy_wars_trophy_progress(user_id,trophy_id,wins,xp_total)
      values(owner_id,piece_trophy_id,0,earned)
      on conflict(user_id,trophy_id) do update set
        xp_total=public.bf_trophy_wars_trophy_progress.xp_total+excluded.xp_total,
        updated_at=clock_timestamp();
  end loop;
  return new;
end
$$;

-- Every player turn receives one minute, including new, resumed, and bot
-- transitions. Rewrite the current routine definitions, not only old sources.
do $migration$
declare
  routine record;
  definition text;
  revised_definition text;
begin
  for routine in
    select p.oid
    from pg_proc p
    join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public'
      and p.prokind='f'
      and p.proname like 'bf_trophy_wars_%'
      and pg_get_functiondef(p.oid) like '%interval ''10 seconds''%'
  loop
    definition:=pg_get_functiondef(routine.oid);
    revised_definition:=replace(definition,'interval ''10 seconds''','interval ''1 minute''');
    execute revised_definition;
  end loop;

  if exists(
    select 1
    from pg_proc p
    join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public'
      and p.prokind='f'
      and p.proname like 'bf_trophy_wars_%'
      and pg_get_functiondef(p.oid) like '%interval ''10 seconds''%'
  ) then
    raise exception 'A Trophy Wars routine still has the old turn duration';
  end if;
end
$migration$;

-- Give currently active matches one full turn on their next action as well.
update public.bf_trophy_wars_matches
set state=state||jsonb_build_object('turn_expires_at',clock_timestamp()+interval '1 minute'),
    updated_at=clock_timestamp()
where status='active'
  and state ? 'turn_expires_at'
  and nullif(state->>'turn_expires_at','') is not null;

commit;
