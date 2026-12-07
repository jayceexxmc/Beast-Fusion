begin;
set local lock_timeout = '5s';

create table public.bf_minigame_daily_first_win_bonus(
  user_id uuid not null references public.profiles(id) on delete cascade,
  game text not null check(game in(
    'youknow','blackjack','chess','checkers','beastdoku','connect_four','trophy_wars','animalquiz'
  )),
  eastern_day date not null,
  match_id uuid not null,
  coins integer not null default 100 check(coins=100),
  account_xp integer not null default 100 check(account_xp=100),
  awarded_at timestamptz not null default clock_timestamp(),
  primary key(user_id,game,eastern_day),
  unique(user_id,game,match_id)
);

alter table public.bf_minigame_daily_first_win_bonus enable row level security;
revoke all on public.bf_minigame_daily_first_win_bonus from public,anon,authenticated;

create function public.bf_award_minigame_daily_first_win(
  p_user uuid,p_game text,p_match_id uuid,p_completed_at timestamptz
) returns boolean
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  game_day date;
  event_key text;
  inserted integer;
  prior_xp_skip text;
  changed integer;
begin
  if p_user is null or p_game is null or p_match_id is null
    or p_game not in('youknow','blackjack','chess','checkers','beastdoku','connect_four','trophy_wars','animalquiz')
    or p_completed_at is null then
    return false;
  end if;

  game_day:=(p_completed_at at time zone 'America/New_York')::date;
  insert into public.bf_minigame_daily_first_win_bonus(user_id,game,eastern_day,match_id)
  values(p_user,p_game,game_day,p_match_id)
  on conflict do nothing;
  get diagnostics inserted=row_count;
  if inserted<>1 then return false; end if;

  event_key:=case
    when p_game in('youknow','blackjack','connect_four')
      then 'mini-result:'||p_match_id::text||':daily-first-win'
    else 'minigame-daily-first-win:'||p_game||':'||game_day::text
  end;
  perform public.bf_credit_coins(
    p_user,
    event_key,
    'minigame',
    100,
    jsonb_build_object(
      'game',p_game,
      'outcome','win',
      'daily_first_win_bonus',true,
      'fixed_coin_reward',true,
      'account_xp',100,
      'match_id',p_match_id,
      'eastern_day',game_day
    )
  );

  prior_xp_skip:=coalesce(current_setting('bf.weekend_skip_xp',true),'false');
  perform set_config('bf.weekend_skip_xp','true',true);
  update public.profiles
  set total_xp=total_xp+100,level=public.level_for_xp(total_xp+100)
  where id=p_user;
  get diagnostics changed=row_count;
  perform set_config('bf.weekend_skip_xp',prior_xp_skip,true);
  if changed<>1 then raise exception 'Daily minigame bonus profile is unavailable'; end if;

  return true;
end
$$;

create function public.bf_minigame_daily_first_win_record() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if new.outcome='win' then
    perform public.bf_award_minigame_daily_first_win(new.user_id,new.game,new.match_id,new.completed_at);
  end if;
  return new;
end
$$;

drop trigger if exists bf_minigame_daily_first_win_record on public.bf_minigame_records;
create trigger bf_minigame_daily_first_win_record
after insert on public.bf_minigame_records
for each row when(new.outcome='win')
execute function public.bf_minigame_daily_first_win_record();

create function public.bf_animal_quiz_daily_first_win() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if old.status<>'ended' and new.status='ended' and new.score>0 then
    perform public.bf_award_minigame_daily_first_win(
      new.user_id,'animalquiz',new.id,new.ended_at
    );
  end if;
  return new;
end
$$;

drop trigger if exists bf_animal_quiz_daily_first_win on public.bf_animal_quiz_runs;
create trigger bf_animal_quiz_daily_first_win
after update of status on public.bf_animal_quiz_runs
for each row
when(old.status<>'ended' and new.status='ended' and new.score>0)
execute function public.bf_animal_quiz_daily_first_win();

revoke all on function public.bf_award_minigame_daily_first_win(uuid,text,uuid,timestamptz)
  from public,anon,authenticated;
revoke all on function public.bf_minigame_daily_first_win_record()
  from public,anon,authenticated;
revoke all on function public.bf_animal_quiz_daily_first_win()
  from public,anon,authenticated;

notify pgrst,'reload schema';
commit;
