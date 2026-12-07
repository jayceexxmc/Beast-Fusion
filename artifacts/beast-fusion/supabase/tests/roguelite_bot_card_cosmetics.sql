begin;

do $$
declare
  v_cards jsonb:='[]'::jsonb;
  v_regular jsonb;
  v_boss jsonb;
  v_sample jsonb;
  v_avatar jsonb;
  v_seen_kinds text[]:='{}'::text[];
  v_seen_avatar_types text[]:='{}'::text[];
  v_count integer;
  v_index integer;
  v_kind text;
begin
  for v_index in 1..16 loop
    v_cards:=v_cards||jsonb_build_array(jsonb_build_object(
      'cardId',gen_random_uuid()::text,
      'name','Bot Card '||v_index,
      'rarity','rare',
      'elements',jsonb_build_array('Air'),
      'abilityId','none',
      'category','Animal'
    ));
  end loop;

  v_regular:=public.bf_roguelite_customize_bot_deck(v_cards,false);
  v_boss:=public.bf_roguelite_customize_bot_deck(v_cards,true);

  assert jsonb_array_length(v_regular)=16;
  select count(*) into v_count from jsonb_array_elements(v_regular) card(value)
    where card.value->'cosmetics'->>'border' is not null;
  if v_count<2 or v_count>4 then
    raise exception 'Regular bots should customize two to four cards, got %.',v_count;
  end if;

  assert jsonb_array_length(v_boss)=16;
  select count(*) into v_count from jsonb_array_elements(v_boss) card(value)
    where card.value->'cosmetics'->>'border' is not null;
  if v_count<>16 then
    raise exception 'Every Boss card should receive a random border, got %.',v_count;
  end if;
  assert not exists(
    select 1
    from jsonb_array_elements(v_boss) card(value)
    cross join lateral jsonb_each_text(card.value->'cosmetics') cosmetic(key,value)
    where not exists(
      select 1 from public.bf_cosmetic_catalog catalog
      where catalog.key=cosmetic.value
        and catalog.kind=case cosmetic.key
          when 'border' then 'border'
          when 'sticker' then 'sticker'
          when 'name_color' then 'name_color'
          when 'name_outline' then 'name_outline'
          when 'footer_color' then 'footer_color'
          when 'particle' then 'particle'
          else null
        end
        and not coalesce(catalog.exclusive,false)
        and (
          nullif(btrim(catalog.image_path),'') is null
          or (
            catalog.kind='sticker'
            and catalog.key not like 'custom-sticker-%'
            and exists (
              select 1 from storage.objects object
              where object.bucket_id='card-stickers' and object.name=catalog.image_path
            )
          )
          or (
            catalog.kind='particle'
            and catalog.image_path ~ '^card-particle-effects/[a-f0-9-]{36}/[a-f0-9-]{36}[.]apng$'
            and exists (
              select 1 from storage.objects object
              where object.bucket_id='card-particle-effects' and object.name=catalog.image_path
            )
          )
        )
    )
  );

  for v_index in 1..500 loop
    v_sample:=public.bf_roguelite_random_bot_cosmetics(false);
    if exists (
      select 1
      from jsonb_each_text(v_sample) cosmetic(key,value)
      where not exists (
        select 1
        from public.bf_cosmetic_catalog catalog
        where catalog.kind=cosmetic.key
          and catalog.key=cosmetic.value
          and not coalesce(catalog.exclusive,false)
          and (
            nullif(btrim(catalog.image_path),'') is null
            or (
              catalog.kind='sticker'
              and catalog.key not like 'custom-sticker-%'
              and exists (
                select 1 from storage.objects object
                where object.bucket_id='card-stickers' and object.name=catalog.image_path
              )
            )
            or (
              catalog.kind='particle'
              and catalog.image_path ~ '^card-particle-effects/[a-f0-9-]{36}/[a-f0-9-]{36}[.]apng$'
              and exists (
                select 1 from storage.objects object
                where object.bucket_id='card-particle-effects' and object.name=catalog.image_path
              )
            )
          )
      )
    ) then
      raise exception 'A regular bot received an exclusive, unavailable, or unsupported card cosmetic.';
    end if;

    select coalesce(array_agg(distinct seen.kind),'{}'::text[]) into v_seen_kinds
    from (
      select unnest(v_seen_kinds) as kind
      union
      select jsonb_object_keys(v_sample) as kind
    ) seen;
  end loop;

  for v_kind in
    select distinct catalog.kind
    from public.bf_cosmetic_catalog catalog
    where catalog.kind in ('border','sticker','name_color','name_outline','footer_color','particle')
      and not coalesce(catalog.exclusive,false)
      and (
        nullif(btrim(catalog.image_path),'') is null
        or (
          catalog.kind='sticker'
          and catalog.key not like 'custom-sticker-%'
          and exists (
            select 1 from storage.objects object
            where object.bucket_id='card-stickers' and object.name=catalog.image_path
          )
        )
        or (
          catalog.kind='particle'
          and catalog.image_path ~ '^card-particle-effects/[a-f0-9-]{36}/[a-f0-9-]{36}[.]apng$'
          and exists (
            select 1 from storage.objects object
            where object.bucket_id='card-particle-effects' and object.name=catalog.image_path
          )
        )
      )
  loop
    if not v_kind=any(v_seen_kinds) then
      raise exception 'Eligible % cosmetics were never selected for a regular bot.',v_kind;
    end if;
  end loop;

  for v_index in 1..200 loop
    v_avatar:=public.bf_roguelite_random_bot_avatar_cosmetics();
    if exists (
      select 1
      from jsonb_each_text(v_avatar) avatar(key,value)
      where not exists (
        select 1
        from public.bf_avatar_cosmetic_catalog catalog
        where catalog.cosmetic_key=avatar.value
          and catalog.cosmetic_type=case avatar.key
            when 'avatar_border' then 'border'
            when 'avatar_hat' then 'hat'
            else null
          end
          and not coalesce(catalog.is_exclusive,false)
          and (
            (
              catalog.cosmetic_type='border'
              and catalog.image_path is null
            )
            or (
              catalog.cosmetic_type='hat'
              and (
                (
                  catalog.image_path is null
                  and catalog.cosmetic_key in (
                    'top-hat','fedora','halo','horns','snapback','turtle','nest-egg',
                    'crown','flower-crown','wizard','party-hat','beanie','pirate','cowboy',
                    'deer-antlers','headphones','rain-cloud','butterfly','chef','jester',
                    'propeller','shell','sprout','starry-veil','birthday-party-hat'
                  )
                )
                or (
                  catalog.image_path ~ '^admin/[0-9a-f-]{36}/[a-f0-9-]{36}[.](png|jpg|webp)$'
                  and exists (
                    select 1 from storage.objects object
                    where object.bucket_id='avatar-hats' and object.name=catalog.image_path
                  )
                )
              )
            )
          )
      )
    ) then
      raise exception 'A bot received an exclusive, unavailable, or unsupported avatar cosmetic.';
    end if;

    select coalesce(array_agg(distinct seen.cosmetic_type),'{}'::text[])
      into v_seen_avatar_types
    from (
      select unnest(v_seen_avatar_types) as cosmetic_type
      union
      select case avatar.key
        when 'avatar_border' then 'border'
        when 'avatar_hat' then 'hat'
      end
      from jsonb_each_text(v_avatar) avatar(key,value)
    ) seen;
  end loop;

  for v_kind in
    select distinct catalog.cosmetic_type
    from public.bf_avatar_cosmetic_catalog catalog
    where catalog.cosmetic_type in ('border','hat')
      and not coalesce(catalog.is_exclusive,false)
      and (
        (
          catalog.cosmetic_type='border'
          and catalog.image_path is null
        )
        or (
          catalog.cosmetic_type='hat'
          and (
            (
              catalog.image_path is null
              and catalog.cosmetic_key in (
                'top-hat','fedora','halo','horns','snapback','turtle','nest-egg',
                'crown','flower-crown','wizard','party-hat','beanie','pirate','cowboy',
                'deer-antlers','headphones','rain-cloud','butterfly','chef','jester',
                'propeller','shell','sprout','starry-veil','birthday-party-hat'
              )
            )
            or (
              catalog.image_path ~ '^admin/[0-9a-f-]{36}/[a-f0-9-]{36}[.](png|jpg|webp)$'
              and exists (
                select 1 from storage.objects object
                where object.bucket_id='avatar-hats' and object.name=catalog.image_path
              )
            )
          )
        )
      )
  loop
    if not v_kind=any(v_seen_avatar_types) then
      raise exception 'Eligible avatar % cosmetics were never selected for a bot.',v_kind;
    end if;
  end loop;

  assert position('bf_roguelite_random_bot_avatar_cosmetics' in
    pg_get_functiondef('public.bf_roguelite_prepare_bot_card_cosmetics()'::regprocedure))>0;
  assert position('opponent_avatar_border' in
    pg_get_functiondef('public.bf_roguelite_battle_setup(uuid,uuid)'::regprocedure))>0;
  assert position('opponent_avatar_hat' in
    pg_get_functiondef('public.bf_roguelite_battle_setup(uuid,uuid)'::regprocedure))>0;
  assert exists(
    select 1 from pg_trigger
    where tgrelid='public.bf_complex_roguelite_battles'::regclass
      and tgname='trg_bf_roguelite_bot_card_cosmetics'
      and not tgisinternal
      and tgtype & 2 = 2
  );
  assert not exists(
    select 1 from public.bf_animal_catalog animal
    where animal.name='Bald-faced hornet (actually a yellowjacket)'
      and animal.scientific_name='Dolichovespula maculata'
  );
end
$$;

rollback;

select 'Focused Rogue Run bot customization test passed.' as result;
