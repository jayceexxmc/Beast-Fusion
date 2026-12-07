begin;
set local lock_timeout='5s';
set local bf.weekend_skip_xp='true';

-- Rebase exactly once from the former 200 + 20-per-level curve.
do $guard$
declare bigint_definition text;integer_definition text;
begin
  bigint_definition:=pg_get_functiondef('public.bf_care_xp_needed(bigint)'::regprocedure);
  integer_definition:=pg_get_functiondef('public.bf_care_xp_needed(integer)'::regprocedure);
  if strpos(bigint_definition,'select 200::bigint+(greatest(p_level,1::bigint)-1)*20;')=0
    or strpos(integer_definition,'select 200+(greatest(p_level,1)-1)*20;')=0 then
    raise exception 'Care Den XP curve changed; refusing to apply the level rebase twice';
  end if;
end
$guard$;

create or replace function public.bf_care_xp_needed(p_level bigint) returns bigint
language sql immutable strict parallel safe as $$
  select 800::bigint+(greatest(p_level,1::bigint)-1)*80;
$$;
revoke all on function public.bf_care_xp_needed(bigint) from public,anon;
grant execute on function public.bf_care_xp_needed(bigint) to authenticated;

create or replace function public.bf_care_xp_needed(p_level integer) returns integer
language sql immutable strict parallel safe as $$
  select 800+(greatest(p_level,1)-1)*80;
$$;

-- XP may remain banked across multiple ready levels; only negative XP is invalid.
alter table public.bf_companions drop constraint if exists bf_companions_check;
alter table public.bf_companions add constraint bf_companions_check check(xp>=0);

-- Preserve total earned Pet XP while converting each companion to the new curve.
-- The previous cumulative cost to reach level L was 10*(L-1)*(L+18).
create temporary table care_pet_xp_curve_rebase on commit drop as
with earned as (
  select user_id,card_id,level as old_level,xp as old_xp,
    10::numeric*(level::numeric-1)*(level::numeric+18)+xp::numeric as total_xp
  from public.bf_companions
), roots as (
  select *,
    greatest(0::numeric,floor((-19::numeric+sqrt(361::numeric+total_xp/10))/2)) as new_level_offset
  from earned
)
select user_id,card_id,old_level,old_xp,total_xp,
  (new_level_offset+1)::bigint as new_level,
  (total_xp-40::numeric*new_level_offset*(new_level_offset+19))::bigint as new_xp
from roots;

do $validate$
begin
  if exists(
    select 1 from care_pet_xp_curve_rebase r
    where r.new_xp<0 or r.new_xp>=public.bf_care_xp_needed(r.new_level)
      or r.total_xp<>(40::numeric*(r.new_level-1)*(r.new_level+18)+r.new_xp)
  ) then
    raise exception 'Care Den XP rebase failed to preserve earned XP';
  end if;
end
$validate$;

update public.bf_companions p
set level=r.new_level,xp=r.new_xp
from care_pet_xp_curve_rebase r
where p.user_id=r.user_id and p.card_id=r.card_id
  and (p.level<>r.new_level or p.xp<>r.new_xp);

-- Keep old Inbox messages, but remove future-level dedupe keys so a pet can
-- receive a fresh alert if it reaches that level again under the new curve.
delete from public.bf_care_level_notifications n
using care_pet_xp_curve_rebase r
where n.user_id=r.user_id and n.card_id=r.card_id and n.level>r.new_level;

-- The public leaderboard snapshot is cached; refresh it after the global rebase.
do $leaderboard$
begin
  update public.bf_care_pet_leaderboard_state
  set refreshed_at='epoch'::timestamptz
  where singleton=true;
  if not public.bf_care_pet_leaderboard_refresh() then
    raise exception 'Could not refresh the Care Den leaderboard after XP rebase';
  end if;
end
$leaderboard$;

do $summary$
declare pets integer;lowered integer;
begin
  select count(*),count(*) filter(where new_level<old_level)
    into pets,lowered from care_pet_xp_curve_rebase;
  raise notice 'Applied two successive doublings of Care Den XP requirements for % pets; % pet levels were lowered while preserving all earned Pet XP.',pets,lowered;
end
$summary$;

notify pgrst,'reload schema';
commit;
