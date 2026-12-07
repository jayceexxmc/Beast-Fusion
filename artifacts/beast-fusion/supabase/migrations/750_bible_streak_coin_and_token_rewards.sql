begin;
set local lock_timeout='5s';

do $guard$
begin
  if to_regprocedure('public.bf_bible_streak_state(uuid)') is null
     or to_regprocedure('public.bf_bible_streak_claim(uuid,uuid)') is null then
    raise exception 'Expected Bible daily streak state and claim routines';
  end if;
  if to_regclass('public.bf_ranked_inventory') is null then
    raise exception 'Expected Variant Token inventory';
  end if;
end
$guard$;

create or replace function public.bf_bible_streak_state(p_user uuid) returns jsonb
language plpgsql security definer set search_path=public,pg_temp
set "TimeZone" to 'America/New_York' as $$
declare
  s public.bf_bible_progress;
  today date:=(clock_timestamp() at time zone 'America/New_York')::date;
  day integer;
  sec integer;
  claimed boolean;
begin
  select * into s from public.bf_bible_progress where user_id=p_user;
  claimed:=coalesce(s.streak_last_claim=today,false);
  day:=case when claimed then s.streak_day
    when s.streak_last_claim=today-1 and s.streak_day<7 then s.streak_day+1
    else 1 end;
  sec:=case when s.daily_date=today then floor(s.daily_seconds)::integer else 0 end;
  return jsonb_build_object(
    'date',today,
    'timezone','America/New_York',
    'seconds',sec,
    'required_seconds',60,
    'day',day,
    'completed_days',case when claimed then day else day-1 end,
    'coins',day*1000,
    'variant_tokens',1,
    'claimed_today',claimed,
    'eligible',not claimed and sec>=60,
    'last_claim_date',s.streak_last_claim
  );
end
$$;

create or replace function public.bf_bible_streak_claim(p_user uuid,p_request uuid) returns jsonb
language plpgsql security definer set search_path=public,pg_temp
set "TimeZone" to 'America/New_York' as $$
declare
  s public.bf_bible_progress;
  r jsonb;
  today date:=(clock_timestamp() at time zone 'America/New_York')::date;
  day integer;
  tokens integer;
begin
  if p_user is null or p_request is null then raise exception 'Sign in to claim'; end if;
  perform pg_advisory_xact_lock(hashtextextended('economy:'||p_user,0));
  select * into s from public.bf_bible_progress where user_id=p_user for update;
  select receipt into r from public.bf_bible_streak_claims
    where user_id=p_user and request_id=p_request;
  if r is not null then return r; end if;
  if s.streak_last_claim=today then raise exception 'Today''s Bible streak reward is already claimed'; end if;
  if s.user_id is null or s.daily_date<>today or s.daily_seconds<60 then
    raise exception 'Read for one eligible minute today before claiming';
  end if;

  day:=case when s.streak_last_claim=today-1 and s.streak_day<7
    then s.streak_day+1 else 1 end;
  tokens:=1;
  perform public.bf_credit_coins(
    p_user,
    'bible-streak:'||today,
    'bible',
    day*1000,
    jsonb_build_object('streak_day',day,'claim_date',today)
  );
  insert into public.bf_ranked_inventory(user_id,variant_tokens)
    values(p_user,tokens)
    on conflict(user_id) do update
      set variant_tokens=bf_ranked_inventory.variant_tokens+excluded.variant_tokens;
  update public.bf_bible_progress set streak_day=day,streak_last_claim=today where user_id=p_user;
  r:=jsonb_build_object(
    'day',day,
    'claim_date',today,
    'coins',day*1000,
    'variant_tokens',tokens,
    'request_id',p_request
  );
  insert into public.bf_bible_streak_claims values(p_user,today,p_request,r);
  return r;
end
$$;

revoke all on function public.bf_bible_streak_state(uuid),public.bf_bible_streak_claim(uuid,uuid)
  from public,anon,authenticated;
grant execute on function public.bf_bible_streak_claim(uuid,uuid) to service_role;
notify pgrst,'reload schema';
commit;
