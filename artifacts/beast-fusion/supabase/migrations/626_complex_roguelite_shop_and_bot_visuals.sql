begin;

create table if not exists public.bf_complex_roguelite_avatar_catalog (
  avatar_role text not null check (avatar_role in ('bot','boss')),
  avatar_index integer not null,
  animal_id uuid not null references public.bf_animal_catalog(id),
  image_path text not null,
  primary key (avatar_role, avatar_index),
  unique (animal_id),
  check (
    (avatar_role='bot' and avatar_index between 1 and 100)
    or (avatar_role='boss' and avatar_index between 1 and 20)
  )
);

alter table public.bf_complex_roguelite_avatar_catalog enable row level security;
revoke all on public.bf_complex_roguelite_avatar_catalog from public, anon, authenticated;

with available as (
  select a.id, sd.image_path,
    row_number() over (order by md5('roguelite-bot-avatar-v1:'||a.id::text))::integer avatar_index
  from public.bf_active_animal_catalog a
  join public.bf_shared_defaults sd on sd.identity='animal:'||a.id::text
  where a.rarity<>'mythical'
    and not coalesce(sd.exclusive,false)
    and nullif(sd.image_path,'') is not null
    and not exists (
      select 1 from public.bf_complex_roguelite_avatar_catalog mapped
      where mapped.animal_id=a.id
    )
)
insert into public.bf_complex_roguelite_avatar_catalog(avatar_role,avatar_index,animal_id,image_path)
select 'bot',avatar_index,id,image_path
from available
where avatar_index<=100
on conflict do nothing;

with available as (
  select a.id, sd.image_path,
    row_number() over (order by md5('roguelite-boss-avatar-v1:'||a.id::text))::integer avatar_index
  from public.bf_active_animal_catalog a
  join public.bf_shared_defaults sd on sd.identity='animal:'||a.id::text
  where a.rarity='mythical'
    and not coalesce(sd.exclusive,false)
    and nullif(sd.image_path,'') is not null
    and not exists (
      select 1 from public.bf_complex_roguelite_avatar_catalog mapped
      where mapped.animal_id=a.id
    )
)
insert into public.bf_complex_roguelite_avatar_catalog(avatar_role,avatar_index,animal_id,image_path)
select 'boss',avatar_index,id,image_path
from available
where avatar_index<=20
on conflict do nothing;

do $$
begin
  if (select count(*) from public.bf_complex_roguelite_avatar_catalog where avatar_role='bot')<>100 then
    raise exception 'Roguelite needs 100 unique animal-catalog portraits for its bot accounts.';
  end if;
  if (select count(*) from public.bf_complex_roguelite_avatar_catalog where avatar_role='boss')<>20 then
    raise exception 'Roguelite needs 20 Mythical animal-catalog portraits for its Bosses.';
  end if;
  if exists (
    select 1
    from public.bf_complex_roguelite_avatar_catalog mapped
    join public.bf_animal_catalog animal on animal.id=mapped.animal_id
    where mapped.avatar_role='boss' and animal.rarity<>'mythical'
  ) then
    raise exception 'Every Roguelite Boss portrait must remain Mythical.';
  end if;
end $$;

create or replace function public.bf_roguelite_battle_setup(p_user uuid,p_match uuid)
returns jsonb
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare
  b public.bf_complex_roguelite_battles;
  r public.bf_complex_roguelite_runs;
  avatar_role text;
  avatar_index integer;
  avatar_path text;
begin
  select * into b from public.bf_complex_roguelite_battles where match_id=p_match;
  if not found then raise exception 'Roguelite battle was not found.'; end if;
  select * into r from public.bf_complex_roguelite_runs where id=b.run_id and user_id=p_user;
  if not found then raise exception 'Roguelite run does not belong to this player.'; end if;

  if b.boss then
    avatar_role:='boss';
    select boss_number into avatar_index
    from public.bf_complex_roguelite_boss_catalog
    where name=b.opponent_name;
    if avatar_index is null then raise exception 'No Mythical animal portrait is assigned to this Boss.'; end if;
  else
    avatar_role:='bot';
    avatar_index:=((b.level-1)%100)+1;
  end if;

  select mapped.image_path into avatar_path
  from public.bf_complex_roguelite_avatar_catalog mapped
  where mapped.avatar_role=avatar_role and mapped.avatar_index=avatar_index;
  if avatar_path is null then raise exception 'No animal-catalog portrait is assigned to this opponent.'; end if;

  return jsonb_build_object(
    'run_id',r.id,'battle_id',b.id,'boss',b.boss,'level',b.level,
    'opponent_name',b.opponent_name,'opponent_avatar_path',avatar_path,
    'opponent_deck',b.opponent_deck->'cards',
    'boss_power_bonus',coalesce((b.opponent_deck->>'boss_power_bonus')::integer,0),
    'opponent_power_ceiling',coalesce((b.opponent_deck->>'power_ceiling')::integer,1),
    'boss_archetype',b.opponent_deck->>'boss_archetype',
    'cursed_relics',coalesce(b.opponent_deck->'cursed_relics','[]'::jsonb),'relics',r.relics,
    'card_modifiers',r.card_modifiers,'upgrades',r.upgrades,
    'player_deck_ids',to_jsonb(r.deck_card_ids),
    'restricted_card_ids',case when not b.boss then coalesce((select jsonb_agg(key::uuid)
      from jsonb_each_text(r.card_restrictions) where value::integer>0),'[]'::jsonb) else '[]'::jsonb end
  );
end $$;

revoke all on function public.bf_roguelite_battle_setup(uuid,uuid) from public,anon,authenticated;
grant execute on function public.bf_roguelite_battle_setup(uuid,uuid) to service_role;

commit;
