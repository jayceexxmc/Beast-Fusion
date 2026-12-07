begin;
set local lock_timeout='5s';
set local statement_timeout='90s';

-- Replace a curator note with the current card name in the shared catalog and
-- in existing owned copies, without touching player-created names.
update public.bf_animal_catalog
set name='Bald-faced Yellowjacket',
    species='Bald-faced Yellowjacket'
where name='Bald-faced hornet (actually a yellowjacket)'
  and scientific_name='Dolichovespula maculata';

update public.cards c
set name='Bald-faced Yellowjacket',
    species=case when c.species='Bald-faced hornet (actually a yellowjacket)'
      then 'Bald-faced Yellowjacket' else c.species end
from public.bf_animal_catalog animal
where c.source_catalog_id=animal.id
  and animal.scientific_name='Dolichovespula maculata'
  and c.name='Bald-faced hornet (actually a yellowjacket)';

create or replace function public.bf_roguelite_random_bot_cosmetics(p_boss boolean)
returns jsonb
language plpgsql
volatile
security definer
set search_path=public,pg_temp
as $$
declare
  v_cosmetics jsonb:='{}'::jsonb;
  v_key text;
begin
  select key into v_key from public.bf_cosmetic_catalog
    where kind='border' order by random() limit 1;
  if v_key is null then return v_cosmetics; end if;
  v_cosmetics:=jsonb_build_object('border',v_key);

  if random()<(case when p_boss then 0.55 else 0.35 end) then
    select key into v_key from public.bf_cosmetic_catalog
      where kind='sticker' and key not like 'custom-sticker-%'
      order by random() limit 1;
    if v_key is not null then v_cosmetics:=v_cosmetics||jsonb_build_object('sticker',v_key); end if;
  end if;

  if random()<(case when p_boss then 0.4 else 0.2 end) then
    select key into v_key from public.bf_cosmetic_catalog
      where kind='name_color' order by random() limit 1;
    if v_key is not null then v_cosmetics:=v_cosmetics||jsonb_build_object('name_color',v_key); end if;
  end if;

  if p_boss and random()<0.2 then
    select key into v_key from public.bf_cosmetic_catalog
      where kind='name_outline' order by random() limit 1;
    if v_key is not null then v_cosmetics:=v_cosmetics||jsonb_build_object('name_outline',v_key); end if;
  end if;

  if p_boss and random()<0.2 then
    select key into v_key from public.bf_cosmetic_catalog
      where kind='footer_color' order by random() limit 1;
    if v_key is not null then v_cosmetics:=v_cosmetics||jsonb_build_object('footer_color',v_key); end if;
  end if;

  return v_cosmetics;
end
$$;

create or replace function public.bf_roguelite_customize_bot_deck(p_cards jsonb,p_boss boolean)
returns jsonb
language plpgsql
volatile
security definer
set search_path=public,pg_temp
as $$
declare
  v_total integer;
  v_customized integer;
  v_result jsonb;
begin
  if jsonb_typeof(p_cards)<>'array' then
    raise exception 'Roguelite opponent cards must be an array.';
  end if;

  v_total:=jsonb_array_length(p_cards);
  if v_total=0 then return p_cards; end if;
  v_customized:=case when p_boss then v_total else least(v_total,2+floor(random()*3)::integer) end;

  with ranked as (
    select card.value card,card.ordinality,
      row_number() over(order by random()) pick_order
    from jsonb_array_elements(p_cards) with ordinality card(value,ordinality)
  )
  select coalesce(jsonb_agg(
    case when pick_order<=v_customized then
      jsonb_set(
        card,
        '{cosmetics}',
        coalesce(card->'cosmetics','{}'::jsonb)||public.bf_roguelite_random_bot_cosmetics(p_boss),
        true
      )
    else card end
    order by ordinality
  ),'[]'::jsonb)
  into v_result
  from ranked;

  return v_result;
end
$$;

create or replace function public.bf_roguelite_prepare_bot_card_cosmetics()
returns trigger
language plpgsql
security definer
set search_path=public,pg_temp
as $$
begin
  if jsonb_typeof(new.opponent_deck->'cards')='array'
    and new.opponent_deck->>'bot_cosmetics_version' is null then
    new.opponent_deck:=jsonb_set(
      jsonb_set(
        new.opponent_deck,
        '{cards}',
        public.bf_roguelite_customize_bot_deck(new.opponent_deck->'cards',new.boss),
        true
      ),
      '{bot_cosmetics_version}',
      '1'::jsonb,
      true
    );
  end if;
  return new;
end
$$;

drop trigger if exists trg_bf_roguelite_bot_card_cosmetics on public.bf_complex_roguelite_battles;
create trigger trg_bf_roguelite_bot_card_cosmetics
before insert on public.bf_complex_roguelite_battles
for each row execute function public.bf_roguelite_prepare_bot_card_cosmetics();

-- Give already-prepared or ongoing opponents the same stable cosmetic snapshot.
update public.bf_complex_roguelite_battles battle
set opponent_deck=jsonb_set(
  jsonb_set(
    battle.opponent_deck,
    '{cards}',
    public.bf_roguelite_customize_bot_deck(battle.opponent_deck->'cards',battle.boss),
    true
  ),
  '{bot_cosmetics_version}',
  '1'::jsonb,
  true
)
where battle.status in ('prepared','playing','lost')
  and jsonb_typeof(battle.opponent_deck->'cards')='array'
  and battle.opponent_deck->>'bot_cosmetics_version' is null;

create or replace function public.bf_complex_match_roguelite_bot_appearances_before_encounters(
  p_user uuid,
  p_match uuid,
  p_card_ids uuid[]
) returns jsonb
language plpgsql
stable
security definer
set search_path=public,pg_temp
as $$
declare
  v_match public.bf_complex_matches;
  v_battle public.bf_complex_roguelite_battles;
  v_bot_card_ids uuid[]:='{}'::uuid[];
begin
  if p_user is null or p_card_ids is null or cardinality(p_card_ids)>32 then
    raise exception 'Invalid Roguelite bot artwork request.';
  end if;

  select * into v_match
  from public.bf_complex_matches m
  where m.id=p_match and m.host_user_id=p_user and m.guest_is_bot;
  if not found then raise exception 'Roguelite match not found.'; end if;
  if v_match.roguelite_run_id is null or v_match.state is null then return '[]'::jsonb; end if;

  select * into v_battle
  from public.bf_complex_roguelite_battles b
  where b.id=v_match.roguelite_battle_id;

  select coalesce(array_agg(distinct (card.value->>'cardId')::uuid),'{}'::uuid[])
  into v_bot_card_ids
  from jsonb_array_elements(coalesce(v_match.state->'players','[]'::jsonb)) player(value)
  cross join lateral jsonb_array_elements(coalesce(player.value->'deck','[]'::jsonb)) card(value)
  where player.value->>'userId'='00000000-0000-4000-8000-000000000001'
    and card.value->>'cardId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';

  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'card_id',a.id,
      'owner_id',p_user,
      'name',a.name,
      'category','Animal',
      'rarity',a.rarity,
      'element',a.element,
      'secondary_element',null,
      'tertiary_element',null,
      'power',a.power,
      'crop_x',50,
      'crop_y',50,
      'crop_zoom',1,
      'is_golden',false,
      'is_monochrome',false,
      'is_custom_card',false,
      'species',a.species,
      'scientific_name',a.scientific_name,
      'art_seed',a.art_seed,
      'variant_id',null,
      'variant_label',null,
      'cosmetics',coalesce((
        select bot_card.value->'cosmetics'
        from jsonb_array_elements(coalesce(v_battle.opponent_deck->'cards','[]'::jsonb)) bot_card(value)
        where bot_card.value->>'cardId'=a.id::text
        limit 1
      ),'{}'::jsonb),
      'art_path','shared:'||sd.image_path,
      'fallback_art_path',null
    ) order by a.id),'[]'::jsonb)
    from public.bf_active_animal_catalog a
    join public.bf_animal_catalog catalog on catalog.id=a.id
    join public.bf_shared_defaults sd on sd.identity='animal:'||a.id::text
    join storage.objects art on art.bucket_id='catalog-art' and art.name=sd.image_path
    where a.id=any(p_card_ids)
      and a.id=any(v_bot_card_ids)
      and catalog.complex_ability_id is not null
      and not coalesce(sd.exclusive,false)
      and nullif(btrim(sd.image_path),'') is not null
  );
end
$$;

revoke all on function public.bf_roguelite_random_bot_cosmetics(boolean) from public,anon,authenticated;
revoke all on function public.bf_roguelite_customize_bot_deck(jsonb,boolean) from public,anon,authenticated;
revoke all on function public.bf_roguelite_prepare_bot_card_cosmetics() from public,anon,authenticated;
revoke all on function public.bf_complex_match_roguelite_bot_appearances_before_encounters(uuid,uuid,uuid[]) from public,anon,authenticated;
grant execute on function public.bf_complex_match_roguelite_bot_appearances_before_encounters(uuid,uuid,uuid[]) to service_role;

notify pgrst,'reload schema';
commit;
