begin;
set local lock_timeout = '5s';
set local statement_timeout = '120s';

-- Each Fusion created after this migration receives its own stored D6 bonus.
-- Existing Fusion rows are intentionally left unchanged.
alter table public.cards
  add column if not exists fusion_bonus smallint;

do $constraint$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.cards'::regclass
      and conname = 'cards_fusion_bonus_range_check'
  ) then
    alter table public.cards
      add constraint cards_fusion_bonus_range_check
      check (fusion_bonus is null or (category = 'Fusion' and fusion_bonus between 1 and 6));
  end if;
end;
$constraint$;

do $fusion_create$
declare
  v_definition text;
begin
  select pg_get_functiondef(
    'public.bf_fusion_create(text,text,text,integer,uuid[],text,boolean)'::regprocedure
  ) into v_definition;

  v_definition := replace(
    v_definition,
    $old$fusion_duplicate_confirmed,crop_x,crop_y)$old$,
    $new$fusion_duplicate_confirmed,crop_x,crop_y,fusion_bonus)$new$
  );
  v_definition := replace(
    v_definition,
    $old$recipe,p_confirmed_duplicate,50,50)$old$,
    $new$recipe,p_confirmed_duplicate,50,50,public.bf_random_int(6)+1)$new$
  );

  if position('fusion_bonus' in v_definition) = 0
    or position('public.bf_random_int(6)+1' in v_definition) = 0 then
    raise exception 'Could not safely add the stored Fusion Bonus to fusion creation';
  end if;
  execute v_definition;
end;
$fusion_create$;

do $ranked_fusion$
declare
  v_definition text;
begin
  select pg_get_functiondef(
    'public.bf_ranked_special_fusion(uuid,text,text)'::regprocedure
  ) into v_definition;

  v_definition := replace(
    v_definition,
    $old$power,category,rarity,description,recipe,discovery_identity)$old$,
    $new$power,category,rarity,description,recipe,discovery_identity,fusion_bonus)$new$
  );
  v_definition := replace(
    v_definition,
    $old$'ranked-unique:'||gen_random_uuid()) returning * into c;$old$,
    $new$'ranked-unique:'||gen_random_uuid(),public.bf_random_int(6)+1) returning * into c;$new$
  );

  if position('fusion_bonus' in v_definition) = 0
    or position('public.bf_random_int(6)+1' in v_definition) = 0 then
    raise exception 'Could not safely add the stored Fusion Bonus to ranked Fusion rewards';
  end if;
  execute v_definition;
end;
$ranked_fusion$;

do $trade_fusion_bonus$
declare
  v_definition text;
begin
  select pg_get_functiondef(
    'public.bf_trade_settle(uuid,uuid,boolean,uuid)'::regprocedure
  ) into v_definition;

  v_definition := replace(
    v_definition,
    $old$fusion_duplicate_confirmed,tertiary_element,is_golden,is_monochrome)$old$,
    $new$fusion_duplicate_confirmed,tertiary_element,is_golden,is_monochrome,fusion_bonus)$new$
  );
  v_definition := replace(
    v_definition,
    $old$coalesce((snap->>'is_monochrome')::boolean,false)) returning * into newcard;$old$,
    $new$coalesce((snap->>'is_monochrome')::boolean,false),nullif(snap->>'fusion_bonus','')::smallint) returning * into newcard;$new$
  );
  v_definition := replace(
    v_definition,
    $old$source_card.is_golden,source_card.is_monochrome) returning id into target_card;$old$,
    $new$source_card.is_golden,source_card.is_monochrome,source_card.fusion_bonus) returning id into target_card;$new$
  );
  v_definition := replace(
    v_definition,
    $old$   else
    if snap->>'source_catalog_id' is not null then$old$,
    $new$   else
    existing := null;
    if snap->>'source_catalog_id' is not null and snap->>'category' <> 'Fusion' then$new$
  );
  v_definition := replace(
    v_definition,
    $old$elsif snap->>'discovery_identity' is not null then$old$,
    $new$elsif snap->>'discovery_identity' is not null and snap->>'category' <> 'Fusion' then$new$
  );
  v_definition := replace(
    v_definition,
    $old$if source_card.source_catalog_id is not null then$old$,
    $new$if source_card.source_catalog_id is not null and source_card.category <> 'Fusion' then$new$
  );
  v_definition := replace(
    v_definition,
    $old$elsif source_card.discovery_identity is not null then$old$,
    $new$elsif source_card.discovery_identity is not null and source_card.category <> 'Fusion' then$new$
  );

  if position('fusion_duplicate_confirmed,tertiary_element,is_golden,is_monochrome,fusion_bonus' in v_definition) = 0
    or position('nullif(snap->>''fusion_bonus'','''')::smallint' in v_definition) = 0
    or position('source_card.fusion_bonus' in v_definition) = 0
    or position('snap->>''source_catalog_id'' is not null and snap->>''category'' <> ''Fusion''' in v_definition) = 0
    or position('snap->>''discovery_identity'' is not null and snap->>''category'' <> ''Fusion''' in v_definition) = 0
    or position('source_card.source_catalog_id is not null and source_card.category <> ''Fusion''' in v_definition) = 0
    or position('source_card.discovery_identity is not null and source_card.category <> ''Fusion''' in v_definition) = 0 then
    raise exception 'Could not safely preserve Fusion Bonuses when cards are transferred';
  end if;
  execute v_definition;
end;
$trade_fusion_bonus$;

do $deck_fusion_bonus$
declare
  v_definition text;
begin
  select pg_get_functiondef(
    'public.bf_complex_match_deck_cards(uuid,uuid)'::regprocedure
  ) into v_definition;
  v_definition := replace(
    v_definition,
    $old$'isMonochrome', coalesce(c.is_monochrome, false)$old$,
    $new$'isMonochrome', coalesce(c.is_monochrome, false),
    'fusionBonus', c.fusion_bonus$new$
  );
  if position('''fusionBonus'', c.fusion_bonus' in v_definition) = 0 then
    raise exception 'Could not safely expose Fusion Bonuses in Complex Mode decks';
  end if;
  execute v_definition;
end;
$deck_fusion_bonus$;

do $bot_deck_fusion_bonus$
declare
  v_definition text;
begin
  select pg_get_functiondef(
    'public.bf_complex_match_bot_cards(uuid,uuid)'::regprocedure
  ) into v_definition;
  v_definition := replace(
    v_definition,
    $old$c.is_golden, c.is_monochrome$old$,
    $new$c.is_golden, c.is_monochrome, c.fusion_bonus$new$
  );
  v_definition := replace(
    v_definition,
    $old$'isMonochrome', coalesce(v_card.is_monochrome, false)$old$,
    $new$'isMonochrome', coalesce(v_card.is_monochrome, false),
      'fusionBonus', v_card.fusion_bonus$new$
  );
  if position('c.is_monochrome, c.fusion_bonus' in v_definition) = 0
    or position('''fusionBonus'', v_card.fusion_bonus' in v_definition) = 0 then
    raise exception 'Could not safely expose Fusion Bonuses in bot decks';
  end if;
  execute v_definition;
end;
$bot_deck_fusion_bonus$;

notify pgrst, 'reload schema';
commit;
