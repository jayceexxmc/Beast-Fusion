begin;
set local lock_timeout='5s';
set local statement_timeout='120s';

alter table public.bf_complex_roguelite_leaderboard
  add column if not exists highest_floor integer not null default 0;

do $leaderboard_constraint$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid='public.bf_complex_roguelite_leaderboard'::regclass
      and conname='bf_complex_roguelite_leaderboard_highest_floor_nonnegative'
  ) then
    alter table public.bf_complex_roguelite_leaderboard
      add constraint bf_complex_roguelite_leaderboard_highest_floor_nonnegative
      check (highest_floor>=0);
  end if;
end
$leaderboard_constraint$;

with run_stats as (
  select user_id,
    max(level)::integer as highest_floor,
    max(streak)::integer as highest_streak,
    max(bosses_defeated)::integer as bosses_defeated,
    max(battles_won)::integer as battles_won
  from public.bf_complex_roguelite_runs
  group by user_id
)
insert into public.bf_complex_roguelite_leaderboard(
  user_id,username,highest_streak,bosses_defeated,battles_won,highest_floor
)
select stats.user_id,
  coalesce(nullif(trim(profile.username),''),'Explorer'),
  stats.highest_streak,stats.bosses_defeated,stats.battles_won,stats.highest_floor
from run_stats stats
join public.profiles profile on profile.id=stats.user_id
on conflict(user_id) do update set
  highest_floor=greatest(public.bf_complex_roguelite_leaderboard.highest_floor,excluded.highest_floor),
  highest_streak=greatest(public.bf_complex_roguelite_leaderboard.highest_streak,excluded.highest_streak),
  bosses_defeated=greatest(public.bf_complex_roguelite_leaderboard.bosses_defeated,excluded.bosses_defeated),
  battles_won=greatest(public.bf_complex_roguelite_leaderboard.battles_won,excluded.battles_won),
  username=excluded.username,
  updated_at=clock_timestamp();

update public.bf_complex_roguelite_leaderboard
set highest_floor=1
where highest_floor=0 and highest_streak>0;

create or replace function public.bf_roguelite_save_streak(p_run uuid)
returns void
language plpgsql
security definer
set search_path=public,pg_temp
as $function$
declare
  v_run record;
begin
  select r.user_id,r.level,r.streak,r.bosses_defeated,r.battles_won,
    coalesce(nullif(trim(p.username),''),'Explorer') as username
  into v_run
  from public.bf_complex_roguelite_runs r
  join public.profiles p on p.id=r.user_id
  where r.id=p_run;

  if not found then return; end if;

  insert into public.bf_complex_roguelite_leaderboard(
    user_id,username,highest_streak,bosses_defeated,battles_won,highest_floor
  ) values (
    v_run.user_id,v_run.username,v_run.streak,v_run.bosses_defeated,v_run.battles_won,
    greatest(v_run.level,1)
  )
  on conflict(user_id) do update set
    highest_streak=greatest(public.bf_complex_roguelite_leaderboard.highest_streak,excluded.highest_streak),
    bosses_defeated=greatest(public.bf_complex_roguelite_leaderboard.bosses_defeated,excluded.bosses_defeated),
    battles_won=greatest(public.bf_complex_roguelite_leaderboard.battles_won,excluded.battles_won),
    highest_floor=greatest(public.bf_complex_roguelite_leaderboard.highest_floor,excluded.highest_floor),
    username=excluded.username,
    updated_at=clock_timestamp();
end
$function$;

revoke all on function public.bf_roguelite_save_streak(uuid) from public,anon,authenticated;

create or replace function public.bf_roguelite_state()
returns jsonb
language plpgsql
security definer
set search_path=public,pg_temp
as $function$
declare uid uuid:=auth.uid(); result jsonb; board jsonb;
begin
  if uid is null then raise exception 'Sign in to open Complex Roguelite.'; end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'position',ranked.position,'username',ranked.username,'highest_floor',ranked.highest_floor,
    'highest_streak',ranked.highest_streak,'bosses_defeated',ranked.bosses_defeated,
    'battles_won',ranked.battles_won
  ) order by ranked.highest_floor desc,ranked.highest_streak desc,
    ranked.bosses_defeated desc,ranked.battles_won desc,ranked.updated_at,ranked.user_id),
    '[]'::jsonb)
  into board
  from (
    select row_number() over(order by l.highest_floor desc,l.highest_streak desc,
      l.bosses_defeated desc,l.battles_won desc,l.updated_at,l.user_id)::integer position,
      l.username,l.highest_floor,l.highest_streak,l.bosses_defeated,l.battles_won,
      l.updated_at,l.user_id
    from public.bf_complex_roguelite_leaderboard l
    where l.highest_floor>0
    order by l.highest_floor desc,l.highest_streak desc,l.bosses_defeated desc,
      l.battles_won desc,l.updated_at,l.user_id
    limit 100
  ) ranked;
  select public.bf_roguelite_run_json(r.id) into result
  from public.bf_complex_roguelite_runs r
  where r.user_id=uid
  order by (r.status in ('active','awaiting_life')) desc,r.created_at desc limit 1;
  return jsonb_build_object('run',result,'leaderboard',board);
end
$function$;

do $patch_settlement$
declare
  v_definition text;
  v_old text;
  v_new text;
  v_count integer;
begin
  v_definition:=pg_get_functiondef('public.bf_roguelite_settle_match(uuid)'::regprocedure);

  v_old:=$old$if won or (not won and next_status='complete') then$old$;
  v_new:=$new$if won or next_status in ('awaiting_life','complete') then$new$;
  v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
  if v_count<>1 then raise exception 'Could not safely update Rogue Run floor standings.'; end if;
  v_definition:=replace(v_definition,v_old,v_new);

  v_old:=$old$insert into public.bf_complex_roguelite_leaderboard(user_id,username,highest_streak,bosses_defeated,battles_won)
      select r.user_id,coalesce(nullif(trim(p.username),''),'Explorer'),
        case when won then r.streak+1 else r.streak end,
        r.bosses_defeated+case when won and b.boss then 1 else 0 end,
        r.battles_won+case when won then 1 else 0 end$old$;
  v_new:=$new$insert into public.bf_complex_roguelite_leaderboard(
      user_id,username,highest_streak,bosses_defeated,battles_won,highest_floor
    )
      select r.user_id,coalesce(nullif(trim(p.username),''),'Explorer'),
        case when won then r.streak+1 else r.streak end,
        r.bosses_defeated+case when won and b.boss then 1 else 0 end,
        r.battles_won+case when won then 1 else 0 end,
        case when won then r.level+1 else r.level end$new$;
  v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
  if v_count<>1 then raise exception 'Could not safely add Rogue Run floor values to standings.'; end if;
  v_definition:=replace(v_definition,v_old,v_new);

  v_old:=$old$battles_won=greatest(public.bf_complex_roguelite_leaderboard.battles_won,excluded.battles_won),
      username=excluded.username,updated_at=clock_timestamp();$old$;
  v_new:=$new$battles_won=greatest(public.bf_complex_roguelite_leaderboard.battles_won,excluded.battles_won),
      highest_floor=greatest(public.bf_complex_roguelite_leaderboard.highest_floor,excluded.highest_floor),
      username=excluded.username,updated_at=clock_timestamp();$new$;
  v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
  if v_count<>1 then raise exception 'Could not safely preserve each Rogue Run high floor.'; end if;
  execute replace(v_definition,v_old,v_new);
end
$patch_settlement$;

do $patch_action$
declare
  v_definition text;
  v_old text;
  v_new text;
  v_count integer;
begin
  v_definition:=pg_get_functiondef('public.bf_roguelite_action(uuid,text,jsonb)'::regprocedure);
  v_old:=$old$  select jsonb_build_object('run',public.bf_roguelite_run_json(r.id),'leaderboard',public.bf_roguelite_state()->'leaderboard')$old$;
  if position('perform public.bf_roguelite_abandon_run(uid,r.id);' in v_definition)>0 then
    v_new:=$new$  if p_action='skip_boss' then
    perform public.bf_roguelite_save_streak(r.id);
  end if;
  select jsonb_build_object('run',public.bf_roguelite_run_json(r.id),'leaderboard',public.bf_roguelite_state()->'leaderboard')$new$;
  else
    v_new:=$new$  if p_action in ('skip_boss','forfeit_run') then
    perform public.bf_roguelite_save_streak(r.id);
  end if;
  select jsonb_build_object('run',public.bf_roguelite_run_json(r.id),'leaderboard',public.bf_roguelite_state()->'leaderboard')$new$;
  end if;
  v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
  if v_count<>1 then raise exception 'Could not safely save Rogue Run floors after skip or forfeit.'; end if;
  execute replace(v_definition,v_old,v_new);
end
$patch_action$;

notify pgrst,'reload schema';
commit;
