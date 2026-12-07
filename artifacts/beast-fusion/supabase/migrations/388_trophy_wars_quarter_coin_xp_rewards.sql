begin;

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

  coins_amount:=((case when won then 1000 else 300 end)+knockouts*100+base_hits*200)/4;
  xp_base:=case when won then 600 else 200 end;
  xp_amount:=(xp_base+knockouts*100+base_hits*200)/4;
  if p_forfeited and (knockouts<2 or base_hits<1) then xp_amount:=0; end if;

  perform public.bf_credit_coins(uid,'trophy-wars:'||p_match_id::text,'minigame',coins_amount,
    jsonb_build_object('game','trophy_wars','match_id',p_match_id,'outcome',p_winner,
      'knockouts',knockouts,'base_hits',base_hits,'forfeit',p_forfeited));
  if xp_amount>0 then
    update public.profiles
      set total_xp=total_xp+xp_amount,level=public.level_for_xp(total_xp+xp_amount)
      where id=uid;
  end if;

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

  insert into public.bf_trophy_wars_weekly_scores(week_start,user_id,wins,knockouts,base_hits,score,updated_at)
    values(week_value,uid,case when won then 1 else 0 end,knockouts,base_hits,
      (case when won then 1000 else 0 end)+knockouts*100+base_hits*200,clock_timestamp())
    on conflict(week_start,user_id) do update set
      wins=bf_trophy_wars_weekly_scores.wins+excluded.wins,
      knockouts=bf_trophy_wars_weekly_scores.knockouts+excluded.knockouts,
      base_hits=bf_trophy_wars_weekly_scores.base_hits+excluded.base_hits,
      score=bf_trophy_wars_weekly_scores.score+excluded.score,
      updated_at=clock_timestamp();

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
  coin_amount integer;
  xp_amount integer;
  gem_amount integer;
  gem_index integer;
  week_value date:=date_trunc('week',clock_timestamp() at time zone 'America/New_York')::date;
begin
  coin_amount:=((case when p_won then 1000 else 300 end)+knockouts*100+base_hits*200)/4;
  xp_amount:=((case when p_won then 600 else 200 end)+knockouts*100+base_hits*200)/4;
  if p_forfeited and knockouts<2 and base_hits<1 then xp_amount:=0; end if;

  perform public.bf_credit_coins(p_user_id,
    'trophy-wars-coop:'||p_match_id::text||':'||p_user_id::text,'minigame',coin_amount,
    jsonb_build_object('game','trophy_wars','match_id',p_match_id,
      'outcome',case when p_won then 'south' else 'north' end,
      'knockouts',knockouts,'base_hits',base_hits,'forfeit',p_forfeited));
  if xp_amount>0 then
    update public.profiles set total_xp=total_xp+xp_amount,
      level=public.level_for_xp(total_xp+xp_amount) where id=p_user_id;
  end if;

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

  insert into public.bf_trophy_wars_weekly_scores(week_start,user_id,wins,knockouts,base_hits,score,updated_at)
    values(week_value,p_user_id,case when p_won then 1 else 0 end,knockouts,base_hits,
      (case when p_won then 1000 else 0 end)+knockouts*100+base_hits*200,clock_timestamp())
    on conflict(week_start,user_id) do update set
      wins=bf_trophy_wars_weekly_scores.wins+excluded.wins,
      knockouts=bf_trophy_wars_weekly_scores.knockouts+excluded.knockouts,
      base_hits=bf_trophy_wars_weekly_scores.base_hits+excluded.base_hits,
      score=bf_trophy_wars_weekly_scores.score+excluded.score,
      updated_at=clock_timestamp();

  return jsonb_build_object('winner',case when p_won then 'south' else 'north' end,
    'coins',coin_amount,'xp',xp_amount,'gems',gem_amount,'knockouts',knockouts,
    'base_hits',base_hits,'forfeited',p_forfeited);
end
$$;

commit;
