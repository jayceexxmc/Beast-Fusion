begin;
set local lock_timeout='5s';
set local statement_timeout='90s';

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
  select c.key into v_key
  from public.bf_cosmetic_catalog c
  where c.kind='border'
    and not coalesce(c.exclusive,false)
  order by random()
  limit 1;
  if v_key is not null then
    v_cosmetics:=v_cosmetics||jsonb_build_object('border',v_key);
  end if;

  if random()<(case when p_boss then 0.55 else 0.35 end) then
    select c.key into v_key
    from public.bf_cosmetic_catalog c
    where c.kind='sticker'
      and c.key not like 'custom-sticker-%'
      and not coalesce(c.exclusive,false)
      and (
        nullif(btrim(c.image_path),'') is null
        or exists (
          select 1 from storage.objects o
          where o.bucket_id='card-stickers' and o.name=c.image_path
        )
      )
    order by random()
    limit 1;
    if v_key is not null then v_cosmetics:=v_cosmetics||jsonb_build_object('sticker',v_key); end if;
  end if;

  if random()<(case when p_boss then 0.4 else 0.2 end) then
    select c.key into v_key
    from public.bf_cosmetic_catalog c
    where c.kind='name_color'
      and not coalesce(c.exclusive,false)
    order by random()
    limit 1;
    if v_key is not null then v_cosmetics:=v_cosmetics||jsonb_build_object('name_color',v_key); end if;
  end if;

  if random()<(case when p_boss then 0.3 else 0.12 end) then
    select c.key into v_key
    from public.bf_cosmetic_catalog c
    where c.kind='name_outline'
      and not coalesce(c.exclusive,false)
    order by random()
    limit 1;
    if v_key is not null then v_cosmetics:=v_cosmetics||jsonb_build_object('name_outline',v_key); end if;
  end if;

  if random()<(case when p_boss then 0.35 else 0.16 end) then
    select c.key into v_key
    from public.bf_cosmetic_catalog c
    where c.kind='footer_color'
      and not coalesce(c.exclusive,false)
    order by random()
    limit 1;
    if v_key is not null then v_cosmetics:=v_cosmetics||jsonb_build_object('footer_color',v_key); end if;
  end if;

  if random()<(case when p_boss then 0.22 else 0.1 end) then
    select c.key into v_key
    from public.bf_cosmetic_catalog c
    where c.kind='particle'
      and not coalesce(c.exclusive,false)
      and (
        nullif(btrim(c.image_path),'') is null
        or (
          c.image_path ~ '^card-particle-effects/[a-f0-9-]{36}/[a-f0-9-]{36}[.]apng$'
          and exists (
            select 1 from storage.objects o
            where o.bucket_id='card-particle-effects' and o.name=c.image_path
          )
        )
      )
    order by random()
    limit 1;
    if v_key is not null then v_cosmetics:=v_cosmetics||jsonb_build_object('particle',v_key); end if;
  end if;

  return v_cosmetics;
end
$$;

create or replace function public.bf_roguelite_random_bot_avatar_cosmetics()
returns jsonb
language plpgsql
volatile
security definer
set search_path=public,pg_temp
as $$
declare
  v_border text;
  v_hat text;
begin
  select c.cosmetic_key into v_border
  from public.bf_avatar_cosmetic_catalog c
  where c.cosmetic_type='border'
    and not coalesce(c.is_exclusive,false)
  order by random()
  limit 1;

  if random()<0.6 then
    select c.cosmetic_key into v_hat
    from public.bf_avatar_cosmetic_catalog c
    where c.cosmetic_type='hat'
      and not coalesce(c.is_exclusive,false)
      and (
        (
          c.image_path is null
          and c.cosmetic_key in (
            'top-hat','fedora','halo','horns','snapback','turtle','nest-egg',
            'crown','flower-crown','wizard','party-hat','beanie','pirate','cowboy',
            'deer-antlers','headphones','rain-cloud','butterfly','chef','jester',
            'propeller','shell','sprout','starry-veil','birthday-party-hat'
          )
        )
        or (
          c.image_path ~ ('^admin/[0-9a-f-]{36}/[a-f0-9-]{36}[.](png|jpg|webp)$')
          and exists (
            select 1 from storage.objects o
            where o.bucket_id='avatar-hats' and o.name=c.image_path
          )
        )
      )
    order by random()
    limit 1;
  end if;

  return jsonb_strip_nulls(jsonb_build_object(
    'avatar_border',v_border,
    'avatar_hat',v_hat
  ));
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
    and new.opponent_deck->>'bot_cosmetics_version' is distinct from '2' then
    new.opponent_deck:=jsonb_set(
      jsonb_set(
        jsonb_set(
          new.opponent_deck,
          '{cards}',
          public.bf_roguelite_customize_bot_deck(new.opponent_deck->'cards',new.boss),
          true
        ),
        '{avatar_cosmetics}',
        public.bf_roguelite_random_bot_avatar_cosmetics(),
        true
      ),
      '{bot_cosmetics_version}',
      '2'::jsonb,
      true
    );
  end if;
  return new;
end
$$;

do $patch$
declare
  v_definition text;
  v_old text;
  v_new text;
begin
  v_definition:=pg_get_functiondef('public.bf_roguelite_battle_setup(uuid,uuid)'::regprocedure);
  v_old:='''opponent_avatar_path'',coalesce(b.opponent_deck#>>''{encounter,avatar_path}'',v_avatar_path),';
  if strpos(v_definition,v_old)=0 then
    raise exception 'Roguelite battle avatar fields changed; cannot safely add bot cosmetics.';
  end if;
  v_new:='''opponent_avatar_path'',coalesce(b.opponent_deck#>>''{encounter,avatar_path}'',v_avatar_path),'
    ||'''opponent_avatar_border'',b.opponent_deck#>>''{avatar_cosmetics,avatar_border}'','
    ||'''opponent_avatar_hat'',b.opponent_deck#>>''{avatar_cosmetics,avatar_hat}'',';
  execute replace(v_definition,v_old,v_new);
end
$patch$;

revoke all on function public.bf_roguelite_random_bot_cosmetics(boolean) from public,anon,authenticated;
revoke all on function public.bf_roguelite_random_bot_avatar_cosmetics() from public,anon,authenticated;
revoke all on function public.bf_roguelite_customize_bot_deck(jsonb,boolean) from public,anon,authenticated;
revoke all on function public.bf_roguelite_prepare_bot_card_cosmetics() from public,anon,authenticated;

notify pgrst,'reload schema';
commit;
