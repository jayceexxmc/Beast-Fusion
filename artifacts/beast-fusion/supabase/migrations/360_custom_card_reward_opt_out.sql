begin;

create table public.bf_custom_reward_preferences (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  exclude_public_custom_cards boolean not null default false,
  updated_at timestamptz not null default clock_timestamp()
);
alter table public.bf_custom_reward_preferences enable row level security;
revoke all on public.bf_custom_reward_preferences from public, anon, authenticated;

create or replace function public.bf_custom_card_reward_preference()
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare uid uuid := auth.uid(); preference boolean;
begin
  if uid is null then raise exception 'Sign in to load your reward setting'; end if;
  select exclude_public_custom_cards into preference
  from public.bf_custom_reward_preferences where user_id = uid;
  return coalesce(preference, false);
end
$function$;

create or replace function public.bf_set_custom_card_reward_preference(p_excluded boolean)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Sign in to update your reward setting'; end if;
  if p_excluded is null then raise exception 'Choose whether to include public custom cards in rewards'; end if;
  insert into public.bf_custom_reward_preferences(user_id, exclude_public_custom_cards)
  values(uid, p_excluded)
  on conflict(user_id) do update set
    exclude_public_custom_cards = excluded.exclude_public_custom_cards,
    updated_at = clock_timestamp();
  return p_excluded;
end
$function$;

revoke all on function public.bf_custom_card_reward_preference(),
  public.bf_set_custom_card_reward_preference(boolean) from public, anon;
grant execute on function public.bf_custom_card_reward_preference(),
  public.bf_set_custom_card_reward_preference(boolean) to authenticated;

create or replace view public.bf_crate_animal_pool as
select a.id, a.name, a.element, a.power, a.rarity, a.species, a.art_seed, a.scientific_name, a.source_url
from public.bf_active_animal_catalog a
where not coalesce((select d.exclusive from public.bf_shared_defaults d where d.identity = 'animal:' || a.id::text), false)
  and (
    not (select p.art_only from public.bf_catalog_presentation p where p.singleton)
    or exists (
      select 1 from public.bf_shared_defaults d
      where d.identity = 'animal:' || a.id::text and nullif(trim(d.image_path), '') is not null
    )
  )
union all
select a.id, a.name, a.element, a.power, a.rarity, a.species, a.art_seed, a.scientific_name, a.source_url
from public.bf_animal_catalog a
join public.bf_custom_public_card_details custom on custom.catalog_id = a.id
join public.bf_shared_defaults d on d.identity = 'animal:' || a.id::text
where not coalesce(d.retired, false)
  and not coalesce(d.exclusive, false)
  and (
    not (select p.art_only from public.bf_catalog_presentation p where p.singleton)
    or nullif(trim(d.image_path), '') is not null
  )
  and not coalesce((
    select preference.exclude_public_custom_cards
    from public.bf_custom_reward_preferences preference
    where preference.user_id = coalesce(
      auth.uid(),
      nullif(current_setting('bf.reward_user_id', true), '')::uuid
    )
  ), false);
revoke all on public.bf_crate_animal_pool from public, anon, authenticated;

create or replace function public.bf_random_reward_animal_pool(p_user uuid)
returns setof public.bf_crate_animal_pool
language sql
stable
security definer
set search_path = public, pg_temp
as $function$
  select pool.*
  from public.bf_crate_animal_pool pool
  where p_user is null
    or not exists (
      select 1
      from public.bf_custom_reward_preferences preference
      join public.bf_custom_public_card_details custom
        on custom.catalog_id = pool.id
      where preference.user_id = p_user
        and preference.exclude_public_custom_cards
    )
$function$;
revoke all on function public.bf_random_reward_animal_pool(uuid) from public, anon, authenticated;

do $migration$
declare
  signature text;
  procedure_oid oid;
  body text;
  anchor text;
  replacement text;
  occurrences integer;
  expected integer;
begin
  for signature, expected in
    select * from (values
      ('public.bf_crate_candidates(uuid,text,boolean)', 3),
      ('public.bf_illustrated_reward_pool(uuid)', 1),
      ('public.bf_level_card_pool(uuid,text)', 1),
      ('public.bf_youknow_mythic_pool(uuid)', 1)
    ) as targets(signature, expected)
  loop
    procedure_oid := to_regprocedure(signature)::oid;
    if procedure_oid is null then raise exception 'Missing reward pool function %', signature; end if;
    body := pg_get_functiondef(procedure_oid);
    anchor := 'public.bf_crate_animal_pool a';
    replacement := 'public.bf_random_reward_animal_pool(p_user) a';
    occurrences := (length(body) - length(replace(body, anchor, ''))) / length(anchor);
    if occurrences <> expected then
      raise exception 'Unexpected custom-card pool references in %: %', signature, occurrences;
    end if;
    execute replace(body, anchor, replacement);
  end loop;

  for signature in
    select unnest(array[
      'public.bf_blessed_mythic_card(uuid)',
      'public.bf_minigame_league_claim_gift(uuid,uuid,text,text)',
      'public.bf_minigame_weekly_unowned_card_grant(uuid,uuid)',
      'public.bf_minigame_win_card_deliver(uuid,text,uuid)',
      'public.bf_paid_spinner_award_card(uuid,text)'
    ])
  loop
    procedure_oid := to_regprocedure(signature)::oid;
    if procedure_oid is null then raise exception 'Missing reward delivery function %', signature; end if;
    body := pg_get_functiondef(procedure_oid);
    anchor := chr(10) || 'begin' || chr(10);
    occurrences := (length(body) - length(replace(body, anchor, ''))) / length(anchor);
    if occurrences <> 1 then
      raise exception 'Unexpected block structure in %: %', signature, occurrences;
    end if;
    replacement := anchor ||
      '  if p_user is not null then perform set_config(''bf.reward_user_id'', p_user::text, true); end if;' || chr(10);
    execute replace(body, anchor, replacement);
  end loop;
end
$migration$;

notify pgrst, 'reload schema';
commit;
