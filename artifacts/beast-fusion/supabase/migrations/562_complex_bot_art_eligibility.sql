begin;
set local lock_timeout = '5s';

create or replace function public.bf_complex_match_bot_cards(p_user uuid, p_seed uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_card record;
  v_cards jsonb := '[]'::jsonb;
  v_rarity_counts jsonb := '{}'::jsonb;
  v_ability_counts jsonb := '{}'::jsonb;
  v_rarity text;
  v_ability text;
  v_rarity_count integer;
  v_ability_count integer;
  v_count integer := 0;
begin
  for v_card in
    select c.id, c.name, c.rarity, c.element, c.secondary_element,
      c.tertiary_element, c.complex_ability_id
    from public.cards c
    left join public.bf_shared_defaults shared_art
      on shared_art.identity = c.discovery_identity
    where c.owner_id = p_user
      and c.copies > 0
      and c.complex_ability_id is not null
      and (
        nullif(btrim(c.image_path), '') is not null
        or nullif(btrim(c.shared_image_path), '') is not null
        or nullif(btrim(shared_art.image_path), '') is not null
        or exists (
          select 1
          from public.bf_variant_equips equipped
          join public.bf_card_variants variant on variant.id = equipped.variant_id
          where equipped.card_id = c.id
            and equipped.user_id = p_user
            and nullif(btrim(variant.image_path), '') is not null
        )
      )
      and (
        not coalesce((select art_only from public.bf_catalog_presentation where singleton), false)
        or nullif(btrim(c.shared_image_path), '') is not null
        or nullif(btrim(shared_art.image_path), '') is not null
        or exists (
          select 1
          from public.bf_variant_equips equipped
          join public.bf_card_variants variant on variant.id = equipped.variant_id
          where equipped.card_id = c.id
            and equipped.user_id = p_user
            and nullif(btrim(variant.image_path), '') is not null
        )
      )
    order by md5(c.id::text || coalesce(p_seed::text, ''))
  loop
    v_rarity := lower(v_card.rarity);
    v_ability := v_card.complex_ability_id;
    v_rarity_count := coalesce((v_rarity_counts->>v_rarity)::integer, 0);
    v_ability_count := coalesce((v_ability_counts->>v_ability)::integer, 0);
    if v_rarity_count >= 4 then continue; end if;
    if v_rarity_count = 3 and exists (
      select 1 from jsonb_each_text(v_rarity_counts) counts
      where counts.value::integer >= 4
    ) then continue; end if;
    if v_ability in ('mimicry', 'zombificate', 'eco_builder', 'geyser')
      and v_ability_count >= 1 then continue; end if;

    v_cards := v_cards || jsonb_build_array(jsonb_build_object(
      'cardId', v_card.id::text,
      'name', v_card.name,
      'rarity', v_rarity,
      'elements', to_jsonb(array_remove(array[
        initcap(lower(v_card.element)),
        initcap(lower(v_card.secondary_element)),
        initcap(lower(v_card.tertiary_element))
      ], null)),
      'abilityId', v_ability
    ));
    v_rarity_counts := jsonb_set(v_rarity_counts, array[v_rarity], to_jsonb(v_rarity_count + 1), true);
    v_ability_counts := jsonb_set(v_ability_counts, array[v_ability], to_jsonb(v_ability_count + 1), true);
    v_count := v_count + 1;
    exit when v_count = 16;
  end loop;
  if v_count <> 16 then
    raise exception 'Your collection needs 16 cards with available artwork and Complex Mode abilities for a legal bot deck.';
  end if;
  return v_cards;
end;
$$;

create or replace function public.bf_complex_match_create_bot(p_user uuid, p_deck uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_code text;
  v_match public.bf_complex_matches;
begin
  if p_user is null or p_deck is null then raise exception 'Choose a saved Complex Mode deck.'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_user::text, 0));
  if not exists (
    select 1 from public.bf_complex_decks d
    where d.id = p_deck and d.owner_id = p_user and cardinality(d.card_ids) = 16
  ) then raise exception 'Save a valid 16-card deck before creating a match.'; end if;
  if exists (
    select 1 from public.bf_complex_matches m
    where (m.host_user_id = p_user or m.guest_user_id = p_user)
      and m.status not in ('complete', 'forfeited')
  ) then raise exception 'Finish or leave your current Complex Mode match first.'; end if;

  -- Fail before creating a room if the collection cannot supply an illustrated,
  -- legal bot deck. This uses the same art-only catalog setting as public pools.
  perform public.bf_complex_match_bot_cards(p_user, gen_random_uuid());

  loop
    v_code := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));
    exit when not exists (select 1 from public.bf_complex_matches m where m.room_code = v_code);
  end loop;

  insert into public.bf_complex_matches (
    room_code, host_user_id, host_deck_id, guest_is_bot, status
  ) values (v_code, p_user, p_deck, true, 'setup_pending')
  returning * into v_match;

  return jsonb_build_object(
    'id', v_match.id, 'code', v_match.room_code, 'status', v_match.status,
    'host_user_id', v_match.host_user_id, 'guest_user_id', v_match.guest_user_id,
    'guest_is_bot', v_match.guest_is_bot, 'version', v_match.version
  );
end;
$$;

do $migration$
declare
  definition text;
  art_object_anchor text;
  art_object_replacement text;
  variant_join_anchor text;
begin
  definition := pg_get_functiondef(
    'public.bf_complex_match_visible_appearances(uuid,uuid,uuid[])'::regprocedure
  );
  if position('fallback_art_path' in definition) = 0 then
    art_object_anchor := '        else null' || chr(10)
      || '      end' || chr(10)
      || '    ) order by c.id), ''[]''::jsonb)';
    art_object_replacement := '        else null' || chr(10)
      || '      end,' || chr(10)
      || '      ''fallback_art_path'', case' || chr(10)
      || '        when nullif(trim(shared_art.image_path), '''') is not null' || chr(10)
      || '          then ''shared:'' || shared_art.image_path' || chr(10)
      || '        else null' || chr(10)
      || '      end' || chr(10)
      || '    ) order by c.id), ''[]''::jsonb)';
    variant_join_anchor := '  left join public.bf_card_variants variant on variant.id = equipped.variant_id';
    if position(art_object_anchor in definition) = 0
      or position(variant_join_anchor in definition) = 0 then
      raise exception 'Could not safely add catalog-art fallback to Complex Mode card appearances';
    end if;
    definition := replace(definition, art_object_anchor, art_object_replacement);
    definition := replace(definition, variant_join_anchor,
      variant_join_anchor || chr(10)
      || '  left join public.bf_shared_defaults shared_art on shared_art.identity = c.discovery_identity');
    execute definition;
  end if;
end
$migration$;

notify pgrst, 'reload schema';
commit;
