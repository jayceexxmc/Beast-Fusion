begin;

-- Care Den rankings are public among game players; expose only the existing
-- top-three pet data and never widen access to unrelated profile fields.
create or replace function public.bf_profile_care_showcase(p_profile uuid) returns jsonb
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare result jsonb;
begin
 if p_profile is null then raise exception 'Profile is unavailable';end if;

 select coalesce(jsonb_agg(
  jsonb_build_object('level',ranked.level,'xp',ranked.xp,'card',ranked.card,'art',ranked.art)
  order by ranked.level desc,ranked.xp desc,ranked.power desc,ranked.display_name,ranked.card_id
 ),'[]'::jsonb)
 into result
 from (
  select cp.level,cp.xp,c.power,
   coalesce(nullif(c.shared_name,''),c.name) display_name,
   c.id card_id,
   jsonb_build_object(
    'id',c.id,
    'name',coalesce(nullif(c.shared_name,''),c.name),
    'nickname',case when c.shared_name is not null and c.shared_name<>c.name then c.name else null end,
    'pet_nickname',cp.nickname,
    'element',c.element,
    'secondary_element',c.secondary_element,
    'tertiary_element',c.tertiary_element,
    'power',c.power,
    'category',c.category,
    'rarity',c.rarity,
    'crop_x',c.crop_x,
    'crop_y',c.crop_y,
    'cosmetics',public.bf_card_cosmetics(c.id)
   ) card,
   jsonb_build_object(
    'image_path',c.image_path,
    'shared_image_path',c.shared_image_path
   ) art
  from public.bf_companions cp
  join public.cards c on c.id=cp.card_id and c.owner_id=p_profile and c.copies>0
  where cp.user_id=p_profile
  order by cp.level desc,cp.xp desc,c.power desc,coalesce(nullif(c.shared_name,''),c.name),c.id
  limit 3
 ) ranked;
 return result;
end $$;

revoke all on function public.bf_profile_care_showcase(uuid) from public,anon;
grant execute on function public.bf_profile_care_showcase(uuid) to anon,authenticated,service_role;

create table public.bf_care_pet_leaderboard_state (
 singleton boolean primary key default true check(singleton),
 refreshed_at timestamptz
);
insert into public.bf_care_pet_leaderboard_state(singleton) values(true)
on conflict(singleton) do nothing;

create table public.bf_care_pet_leaderboard_snapshot (
 rank smallint primary key check(rank between 1 and 100),
 user_id uuid not null references auth.users(id) on delete cascade,
 card_id uuid not null references public.cards(id) on delete cascade,
 username text not null,
 pet_name text not null,
 species_name text not null,
 level integer not null,
 xp integer not null,
 power integer not null,
 rarity text,
 element text not null
);
alter table public.bf_care_pet_leaderboard_state enable row level security;
alter table public.bf_care_pet_leaderboard_snapshot enable row level security;
revoke all on table public.bf_care_pet_leaderboard_state from public,anon,authenticated;
revoke all on table public.bf_care_pet_leaderboard_snapshot from public,anon,authenticated;
grant all on table public.bf_care_pet_leaderboard_state to service_role;
grant all on table public.bf_care_pet_leaderboard_snapshot to service_role;

create or replace function public.bf_care_pet_leaderboard_refresh() returns boolean
language plpgsql security definer set search_path=public,pg_temp as $$
declare
 now_at timestamptz:=clock_timestamp();
 last_refresh timestamptz;
begin
 perform pg_advisory_xact_lock(hashtextextended('bf_care_pet_leaderboard_refresh',0));
 select refreshed_at into last_refresh
 from public.bf_care_pet_leaderboard_state
 where singleton=true
 for update;
 if last_refresh is not null and last_refresh>now_at-interval '24 hours' then
  return false;
 end if;

 delete from public.bf_care_pet_leaderboard_snapshot;
 with ranked as (
  select row_number() over(
    order by cp.level desc,cp.xp desc,c.power desc,
     lower(coalesce(p.username,'')),
     coalesce(nullif(cp.nickname,''),nullif(c.shared_name,''),c.name),
     c.id
   )::smallint as rank,
   cp.user_id,c.id as card_id,
   coalesce(nullif(p.username,''),'Player') as username,
   coalesce(nullif(cp.nickname,''),nullif(c.shared_name,''),c.name) as pet_name,
   coalesce(nullif(c.shared_name,''),c.name) as species_name,
   cp.level,cp.xp,c.power,c.rarity::text as rarity,c.element::text as element
  from public.bf_companions cp
  join public.cards c on c.id=cp.card_id and c.owner_id=cp.user_id and c.copies>0
  join public.profiles p on p.id=cp.user_id
  where cp.level>1 or cp.xp>0
 )
 insert into public.bf_care_pet_leaderboard_snapshot(
  rank,user_id,card_id,username,pet_name,species_name,level,xp,power,rarity,element
 )
 select rank,user_id,card_id,username,pet_name,species_name,level,xp,power,rarity,element
 from ranked
 where rank<=100;

 update public.bf_care_pet_leaderboard_state
 set refreshed_at=now_at
 where singleton=true;
 return true;
end $$;

create or replace function public.bf_care_pet_leaderboard_get() returns jsonb
language plpgsql volatile security definer set search_path=public,pg_temp as $$
declare
 result jsonb;
begin
 -- Refresh on demand, at most once per rolling 24 hours, so an idle site does
 -- not spend compute refreshing a leaderboard nobody is viewing.
 perform public.bf_care_pet_leaderboard_refresh();
 select jsonb_build_object(
  'refreshed_at',s.refreshed_at,
  'entries',coalesce((
   select jsonb_agg(jsonb_build_object(
    'rank',e.rank,
    'profile_id',e.user_id,
    'username',e.username,
    'pet_name',e.pet_name,
    'species_name',e.species_name,
    'level',e.level,
    'xp',e.xp,
    'power',e.power,
    'rarity',e.rarity,
    'element',e.element
   ) order by e.rank)
   from public.bf_care_pet_leaderboard_snapshot e
  ),'[]'::jsonb)
 ) into result
 from public.bf_care_pet_leaderboard_state s
 where s.singleton=true;
 return result;
end $$;

revoke all on function public.bf_care_pet_leaderboard_refresh() from public,anon,authenticated;
grant execute on function public.bf_care_pet_leaderboard_refresh() to service_role;
revoke all on function public.bf_care_pet_leaderboard_get() from public,anon,authenticated;
grant execute on function public.bf_care_pet_leaderboard_get() to anon,authenticated,service_role;

-- The first snapshot is available immediately after applying the migration.
select public.bf_care_pet_leaderboard_refresh();

notify pgrst,'reload schema';
commit;
