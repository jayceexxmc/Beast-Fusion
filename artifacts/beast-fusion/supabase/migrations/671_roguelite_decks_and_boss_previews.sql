begin;
set local lock_timeout='5s';
set local statement_timeout='60s';

alter table public.bf_complex_roguelite_runs
  add column if not exists saved_decks jsonb not null default '[]'::jsonb,
  add column if not exists main_deck_id text,
  add column if not exists deck_copy_ids uuid[] not null default '{}';

update public.bf_complex_roguelite_runs
set saved_decks=jsonb_build_array(jsonb_build_object(
      'id','deck-1','name','Main Deck','card_ids',to_jsonb(deck_card_ids)
    )),
    main_deck_id='deck-1'
where jsonb_array_length(saved_decks)=0
  and cardinality(deck_card_ids)>0;

create table if not exists public.bf_complex_roguelite_card_copies (
  run_id uuid not null references public.bf_complex_roguelite_runs(id) on delete cascade,
  copy_id uuid not null default gen_random_uuid(),
  source_card_id uuid not null,
  copy_number integer not null check(copy_number>0),
  created_at timestamptz not null default clock_timestamp(),
  primary key(run_id,copy_id),
  unique(run_id,source_card_id,copy_number)
);
create index if not exists bf_complex_roguelite_card_copies_copy_idx
  on public.bf_complex_roguelite_card_copies(run_id,copy_id);
alter table public.bf_complex_roguelite_card_copies enable row level security;
revoke all on public.bf_complex_roguelite_card_copies from public,anon,authenticated;

create or replace function public.bf_roguelite_copy_ids_for_cards(p_run uuid,p_card_ids uuid[])
returns uuid[]
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare v_copy_ids uuid[];
begin
  select array_agg(copy.copy_id order by selected.ordinality) into v_copy_ids
  from (
    select card_id,ordinality,
      row_number() over(partition by card_id order by ordinality)::integer copy_number
    from unnest(coalesce(p_card_ids,'{}'::uuid[])) with ordinality as entries(card_id,ordinality)
  ) selected
  join public.bf_complex_roguelite_card_copies copy
    on copy.run_id=p_run and copy.source_card_id=selected.card_id and copy.copy_number=selected.copy_number;
  if cardinality(coalesce(v_copy_ids,'{}'::uuid[]))<>cardinality(coalesce(p_card_ids,'{}'::uuid[])) then
    raise exception 'The run does not contain enough individually tracked copies for this deck.';
  end if;
  return coalesce(v_copy_ids,'{}'::uuid[]);
end $$;
revoke all on function public.bf_roguelite_copy_ids_for_cards(uuid,uuid[]) from public,anon,authenticated;
grant execute on function public.bf_roguelite_copy_ids_for_cards(uuid,uuid[]) to service_role;

create or replace function public.bf_roguelite_sync_card_copies(p_run uuid)
returns void
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_run public.bf_complex_roguelite_runs;
  v_deck_copy_ids uuid[];
begin
  select * into v_run from public.bf_complex_roguelite_runs where id=p_run for update;
  if not found then raise exception 'The Roguelite run was not found.'; end if;
  insert into public.bf_complex_roguelite_card_copies(run_id,source_card_id,copy_number)
  select p_run,card_id,
    row_number() over(partition by card_id order by ordinality)::integer
  from unnest(coalesce(v_run.obtained_card_ids,'{}'::uuid[])) with ordinality as entries(card_id,ordinality)
  on conflict(run_id,source_card_id,copy_number) do nothing;

  if cardinality(coalesce(v_run.deck_copy_ids,'{}'::uuid[]))<>cardinality(coalesce(v_run.deck_card_ids,'{}'::uuid[])) then
    v_deck_copy_ids:=public.bf_roguelite_copy_ids_for_cards(p_run,v_run.deck_card_ids);
    update public.bf_complex_roguelite_runs
    set deck_copy_ids=v_deck_copy_ids,updated_at=clock_timestamp()
    where id=p_run;
  end if;
end $$;
revoke all on function public.bf_roguelite_sync_card_copies(uuid) from public,anon,authenticated;
grant execute on function public.bf_roguelite_sync_card_copies(uuid) to service_role;

do $backfill$
declare v_run uuid;
begin
  for v_run in select id from public.bf_complex_roguelite_runs loop
    perform public.bf_roguelite_sync_card_copies(v_run);
  end loop;
end $backfill$;

update public.bf_complex_roguelite_runs r
set saved_decks=coalesce((
  select jsonb_agg(
    case when preset ? 'copy_ids' then preset else preset||jsonb_build_object(
      'copy_ids',to_jsonb(public.bf_roguelite_copy_ids_for_cards(
        r.id,coalesce((
          select array_agg(value::uuid order by ordinal)
          from jsonb_array_elements_text(coalesce(preset->'card_ids','[]'::jsonb))
            with ordinality as cards(value,ordinal)
        ),'{}'::uuid[])
      ))
    ) end order by ordinal
  )
  from jsonb_array_elements(r.saved_decks) with ordinality as decks(preset,ordinal)
),'[]'::jsonb);

update public.bf_complex_roguelite_runs r
set card_modifiers=coalesce((
  select jsonb_object_agg(copy.copy_id::text,r.card_modifiers->copy.source_card_id::text)
  from public.bf_complex_roguelite_card_copies copy
  where copy.run_id=r.id and r.card_modifiers ? copy.source_card_id::text
),'{}'::jsonb)
where r.card_modifiers<>'{}'::jsonb;

create or replace function public.bf_roguelite_validate_copy_deck(
  p_run uuid,
  p_copy_ids uuid[]
) returns void
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_run public.bf_complex_roguelite_runs;
  v_card record;
  v_ability public.bf_complex_ability_catalog;
  v_rarity_counts jsonb:='{}'::jsonb;
  v_ability_counts jsonb:='{}'::jsonb;
  v_triple_counts jsonb:='{}'::jsonb;
  v_rarity_limit integer;
  v_count integer;
  v_bonus_tiers integer;
  v_golden_count integer:=0;
  v_monochrome_count integer:=0;
begin
  select * into v_run from public.bf_complex_roguelite_runs where id=p_run and user_id=auth.uid();
  if not found then select * into v_run from public.bf_complex_roguelite_runs where id=p_run; end if;
  if not found then raise exception 'The Roguelite run was not found.'; end if;
  if coalesce(cardinality(p_copy_ids),0)<>16 then raise exception 'Choose exactly 16 cards for this run deck.'; end if;
  if (select count(distinct copy_id) from unnest(p_copy_ids) selected(copy_id))<>16 then
    raise exception 'A deck cannot use the same physical card copy more than once.';
  end if;
  if exists(
    select 1 from unnest(p_copy_ids) selected(copy_id)
    left join public.bf_complex_roguelite_card_copies copy
      on copy.run_id=p_run and copy.copy_id=selected.copy_id
    where copy.copy_id is null
  ) then raise exception 'Run decks can only use separately collected copies from this run.'; end if;

  v_rarity_limit:=case when v_run.battles_won<10 then 5 when v_run.battles_won<20 then 4 else 3 end;
  for v_card in
    select copy.copy_id,c.id,c.name,c.category,c.rarity,c.is_golden,c.is_monochrome,
      coalesce(nullif(v_run.card_modifiers->copy.copy_id::text->>'rarity',''),c.rarity) effective_rarity,
      coalesce(nullif(v_run.card_modifiers->copy.copy_id::text->>'ability_id',''),
        c.complex_ability_id,animal.complex_ability_id,fakimal.complex_ability_id) effective_ability,
      array(
        select distinct element
        from unnest(array_remove(array[c.element,c.secondary_element,c.tertiary_element],null)
          || array(select jsonb_array_elements_text(
            coalesce(v_run.card_modifiers->copy.copy_id::text->'elements','[]'::jsonb)
          ))) element
        where element is not null order by element
      ) effective_elements
    from unnest(p_copy_ids) selected(copy_id)
    join public.bf_complex_roguelite_card_copies copy
      on copy.run_id=p_run and copy.copy_id=selected.copy_id
    join public.cards c on c.id=copy.source_card_id and c.owner_id=v_run.user_id
    left join public.bf_animal_catalog animal on animal.id=c.source_catalog_id
    left join public.bf_fakimal_catalog fakimal on fakimal.id=c.fakimal_catalog_id
  loop
    if v_card.category not in ('Animal','Fusion','Fakimal') then raise exception '% is not an eligible Complex Mode card.',v_card.name; end if;
    if v_card.effective_rarity is null or (
      v_card.effective_rarity not in ('common','uncommon','rare','epic','legendary','mythical')
      and not (v_card.category='Fakimal' and v_card.effective_rarity='one_of_one')
    ) then raise exception '% has a rarity that Complex Mode does not support.',v_card.name; end if;
    if cardinality(v_card.effective_elements)<1 or cardinality(v_card.effective_elements)>3
      or exists(select 1 from unnest(v_card.effective_elements) element where element not in ('Air','Water','Earth')) then
      raise exception '% must have one to three valid elements.',v_card.name;
    end if;
    if v_card.effective_ability is null then raise exception '% has no Complex Mode ability.',v_card.name; end if;
    select * into v_ability from public.bf_complex_ability_catalog where id=v_card.effective_ability;
    if not found then raise exception '% has an unavailable Complex Mode ability.',v_card.name; end if;
    if v_ability.fakimal_only and v_card.category<>'Fakimal' then raise exception '% is reserved for Fakimals.',v_ability.name; end if;
    v_count:=coalesce((v_ability_counts->>v_card.effective_ability)::integer,0)+1;
    v_ability_counts:=jsonb_set(v_ability_counts,array[v_card.effective_ability],to_jsonb(v_count),true);
    if v_card.effective_rarity in ('common','uncommon','rare','epic','legendary','mythical') then
      v_count:=coalesce((v_rarity_counts->>v_card.effective_rarity)::integer,0)+1;
      v_rarity_counts:=jsonb_set(v_rarity_counts,array[v_card.effective_rarity],to_jsonb(v_count),true);
    end if;
    if v_card.effective_rarity='mythical' and coalesce((v_rarity_counts->>'mythical')::integer,0)>4 then
      raise exception 'A Roguelite deck may contain at most 4 Mythical cards; the fourth must use its one-rarity bonus.';
    end if;
    if v_card.is_golden and v_card.is_monochrome then raise exception '% cannot be both Golden and Monochrome.',v_card.name; end if;
    if v_card.is_golden then v_golden_count:=v_golden_count+1; end if;
    if v_card.is_monochrome then v_monochrome_count:=v_monochrome_count+1; end if;
    if v_card.category='Fusion' and cardinality(v_card.effective_elements)=3
      and v_card.effective_rarity<>'one_of_one' then
      v_count:=coalesce((v_triple_counts->>v_card.effective_rarity)::integer,0)+1;
      if v_count>1 then raise exception 'Only one triple-element Fusion is allowed in the % rarity tier.',v_card.effective_rarity; end if;
      v_triple_counts:=jsonb_set(v_triple_counts,array[v_card.effective_rarity],to_jsonb(v_count),true);
    end if;
  end loop;
  if exists(select 1 from jsonb_each_text(v_rarity_counts) tier
    where tier.value::integer>case when tier.key='mythical' then 4 else v_rarity_limit+1 end) then
    raise exception 'This run allows up to % cards in one rarity and % in every other rarity; Mythical cards allow 3, or 4 when Mythical uses the bonus.',
      v_rarity_limit+1,v_rarity_limit;
  end if;
  select count(*) into v_bonus_tiers from jsonb_each_text(v_rarity_counts) tier
  where tier.value::integer>case when tier.key='mythical' then 3 else v_rarity_limit end;
  if v_bonus_tiers>1 then
    raise exception 'Only one rarity may use the extra deck slot; this run allows % per rarity, and Mythical cards allow 3 or 4 with the bonus.',v_rarity_limit;
  end if;
  if v_golden_count>1 then raise exception 'A Complex Mode deck may contain at most one Golden card.'; end if;
  if v_monochrome_count>1 then raise exception 'A Complex Mode deck may contain at most one Monochrome card.'; end if;
  for v_card in
    select ability.name,ability.deck_limit,counts.value::integer as count
    from jsonb_each_text(v_ability_counts) counts
    join public.bf_complex_ability_catalog ability on ability.id=counts.key
    where ability.deck_limit is not null and counts.value::integer>ability.deck_limit
  loop
    raise exception '% is limited to % per deck.',v_card.name,v_card.deck_limit;
  end loop;
end $$;
revoke all on function public.bf_roguelite_validate_copy_deck(uuid,uuid[]) from public,anon,authenticated;
grant execute on function public.bf_roguelite_validate_copy_deck(uuid,uuid[]) to service_role;

create table if not exists public.bf_complex_roguelite_boss_previews (
  run_id uuid not null references public.bf_complex_roguelite_runs(id) on delete cascade,
  level integer not null check(level>0),
  optional boolean not null default false,
  boss_number integer not null check(boss_number between 1 and 20),
  cursed_relics jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default clock_timestamp(),
  primary key(run_id,level,optional)
);
alter table public.bf_complex_roguelite_boss_previews enable row level security;
revoke all on public.bf_complex_roguelite_boss_previews from public,anon,authenticated;

create or replace function public.bf_roguelite_boss_preview(
  p_run uuid,
  p_level integer,
  p_optional boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare
  v_run public.bf_complex_roguelite_runs;
  v_preview public.bf_complex_roguelite_boss_previews;
  v_boss public.bf_complex_roguelite_boss_catalog;
  v_avatar_path text;
  v_boss_number integer;
  v_relics jsonb;
begin
  if auth.uid() is null then raise exception 'Sign in to view the Boss preview.'; end if;
  select * into v_run from public.bf_complex_roguelite_runs
    where id=p_run and user_id=auth.uid() and status='active';
  if not found or p_level is distinct from v_run.level then
    raise exception 'This Boss preview is no longer available for the current floor.';
  end if;
  if p_optional then
    if coalesce(v_run.event->>'id','')<>'optional_boss'
      and coalesce((v_run.pending_battle->>'optional')::boolean,false) is not true then
      raise exception 'There is no optional Boss encounter to preview.';
    end if;
  elsif p_level%10<>0 then
    raise exception 'This floor does not have a mandatory Boss.';
  end if;

  select * into v_preview from public.bf_complex_roguelite_boss_previews
    where run_id=p_run and level=p_level and optional=p_optional;
  if not found then
    v_boss_number:=case when p_optional
      then 1+floor(random()*20)::integer
      else ((p_level/10-1)%20)+1 end;
    select coalesce(jsonb_agg(jsonb_build_object(
      'id',curse.id,'name',curse.name,'description',curse.description
    ) order by curse.id),'[]'::jsonb)
    into v_relics
    from (
      select id,name,description from public.bf_complex_roguelite_relics
      where cursed
      order by gen_random_uuid()
      limit greatest(1,least(50,p_level/10))
    ) curse;
    insert into public.bf_complex_roguelite_boss_previews(
      run_id,level,optional,boss_number,cursed_relics
    ) values(p_run,p_level,p_optional,v_boss_number,coalesce(v_relics,'[]'::jsonb))
    on conflict(run_id,level,optional) do nothing;
    select * into v_preview from public.bf_complex_roguelite_boss_previews
      where run_id=p_run and level=p_level and optional=p_optional;
  end if;

  select * into v_boss from public.bf_complex_roguelite_boss_catalog
    where boss_number=v_preview.boss_number;
  select image_path into v_avatar_path from public.bf_complex_roguelite_avatar_catalog
    where avatar_role='boss' and avatar_index=v_preview.boss_number;
  if v_boss.boss_number is null or v_avatar_path is null then
    raise exception 'The Boss preview is missing its catalog entry or avatar.';
  end if;
  return jsonb_build_object(
    'run_id',p_run,'level',p_level,'optional',p_optional,
    'boss_number',v_boss.boss_number,'name',v_boss.name,
    'archetype',v_boss.archetype,'personality',v_boss.personality,
    'avatar_path',v_avatar_path,'cursed_relics',v_preview.cursed_relics
  );
end
$$;
revoke all on function public.bf_roguelite_boss_preview(uuid,integer,boolean) from public,anon;
grant execute on function public.bf_roguelite_boss_preview(uuid,integer,boolean) to authenticated;

do $patch$
declare
  v_definition text;
  v_old text;
  v_new text;
  v_count integer;
begin
  v_definition:=pg_get_functiondef('public.bf_roguelite_prepare_battle(uuid)'::regprocedure);
  v_old:=$old$cursed_relics jsonb; is_boss boolean; v_boss_number integer; boss_config public.bf_complex_roguelite_boss_catalog;$old$;
  v_new:=$new$cursed_relics jsonb; is_boss boolean; v_boss_number integer; boss_config public.bf_complex_roguelite_boss_catalog;
  boss_preview jsonb;$new$;
  v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
  if v_count<>1 then raise exception 'Could not safely add Roguelite Boss preview state to battle preparation.'; end if;
  v_definition:=replace(v_definition,v_old,v_new);

  v_old:=$old$select coalesce(jsonb_agg(jsonb_build_object('id',curse.id,'name',curse.name,'description',curse.description)
        order by curse.id),'[]'::jsonb) into cursed_relics
      from (select * from public.bf_complex_roguelite_relics where cursed
        order by gen_random_uuid() limit greatest(1,least(50,r.level/10))) curse;$old$;
  v_new:=$new$boss_preview:=public.bf_roguelite_boss_preview(r.id,r.level,false);
      cursed_relics:=coalesce(boss_preview->'cursed_relics','[]'::jsonb);$new$;
  v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
  if v_count<>1 then raise exception 'Could not safely connect the mandatory Boss preview to its battle.'; end if;
  v_definition:=replace(v_definition,v_old,v_new);

  v_old:=$old$if cardinality(r.deck_card_ids)<>16 then raise exception 'Choose a full 16-card run deck first.'; end if;$old$;
  v_new:=$new$if cardinality(r.deck_copy_ids)<>16 or cardinality(r.deck_card_ids)<>16 then
    raise exception 'Choose a full 16-card run deck first.';
  end if;$new$;
  v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
  if v_count<>1 then raise exception 'Could not safely validate the active copy-based deck before battle.'; end if;
  v_definition:=replace(v_definition,v_old,v_new);

  v_old:=$old$perform public.bf_roguelite_validate_deck(r.id,r.deck_card_ids);$old$;
  v_new:=$new$perform public.bf_roguelite_validate_copy_deck(r.id,r.deck_copy_ids);$new$;
  v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
  if v_count<>1 then raise exception 'Could not safely connect battle preparation to copy-aware deck validation.'; end if;
  v_definition:=replace(v_definition,v_old,v_new);

  execute v_definition;

  v_definition:=pg_get_functiondef('public.bf_roguelite_action(uuid,text,jsonb)'::regprocedure);
  v_old:=$old$boss_relics jsonb; boss_deck jsonb; boss_id uuid;$old$;
  v_new:=$new$boss_relics jsonb; boss_deck jsonb; boss_id uuid;
  boss_preview jsonb; deck_preset_id text; deck_name text; deck_presets jsonb;
  copy_ids uuid[]; source_ids uuid[]; copy_uuid uuid;$new$;
  v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
  if v_count<>1 then raise exception 'Could not safely add Roguelite deck and preview action state.'; end if;
  v_definition:=replace(v_definition,v_old,v_new);

  v_old:=$old$p_action not in ('buy_shop_item','save_relic','upgrade_card','edit_deck','choose_event','skip_boss','forfeit_run')$old$;
  v_new:=$new$p_action not in ('buy_shop_item','save_relic','upgrade_card','edit_deck','create_deck','set_main_deck','choose_event','skip_boss','forfeit_run')$new$;
  v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
  if v_count<>1 then raise exception 'Could not safely register the new Roguelite deck actions.'; end if;
  v_definition:=replace(v_definition,v_old,v_new);

  v_old:=$old$if p_action='edit_deck' then
    select array_agg(value::uuid order by ordinality) into deck_ids
    from jsonb_array_elements_text(coalesce(p_payload->'card_ids','[]'::jsonb)) with ordinality;
    if coalesce(cardinality(deck_ids),0)<>16 then raise exception 'Choose exactly 16 cards for this run deck.'; end if;
    if exists(select 1 from unnest(deck_ids) deck_item(card_id)
      where not deck_item.card_id=any(r.obtained_card_ids)) then
      raise exception 'Run decks can only use cards collected during this run.';
    end if;
    if exists(select deck_item.card_id from unnest(deck_ids) deck_item(card_id)
      group by deck_item.card_id
      having count(*)>(select count(*) from unnest(r.obtained_card_ids) pool(card_id)
        where pool.card_id=deck_item.card_id)) then
      raise exception 'Your deck cannot use more copies than this run has collected.';
    end if;
    perform public.bf_roguelite_validate_deck(r.id,deck_ids);
    update public.bf_complex_roguelite_runs set deck_card_ids=deck_ids,deck_rules_version=1,
      updated_at=clock_timestamp() where id=r.id;$old$;
  v_new:=$new$if p_action='edit_deck' then
    deck_preset_id:=coalesce(nullif(p_payload->>'deck_id',''),r.main_deck_id,'deck-1');
    if jsonb_typeof(p_payload->'copy_ids')='array' then
      select array_agg(value::uuid order by ordinality) into copy_ids
      from jsonb_array_elements_text(p_payload->'copy_ids') with ordinality;
    else
      select array_agg(value::uuid order by ordinality) into source_ids
      from jsonb_array_elements_text(coalesce(p_payload->'card_ids','[]'::jsonb)) with ordinality;
      copy_ids:=public.bf_roguelite_copy_ids_for_cards(r.id,source_ids);
    end if;
    if coalesce(cardinality(copy_ids),0)<>16 then raise exception 'Choose exactly 16 cards for this run deck.'; end if;
    select array_agg(copy.source_card_id order by deck_entry.ordinality) into source_ids
    from unnest(copy_ids) with ordinality deck_entry(copy_id,ordinality)
    join public.bf_complex_roguelite_card_copies copy
      on copy.run_id=r.id and copy.copy_id=deck_entry.copy_id;
    if coalesce(cardinality(source_ids),0)<>cardinality(copy_ids) then
      raise exception 'Run decks can only use separately collected copies from this run.';
    end if;
    perform public.bf_roguelite_validate_copy_deck(r.id,copy_ids);
    deck_presets:=coalesce(r.saved_decks,'[]'::jsonb);
    if jsonb_array_length(deck_presets)=0 then
      deck_presets:=jsonb_build_array(jsonb_build_object(
        'id',deck_preset_id,'name',case when deck_preset_id='deck-1' then 'Main Deck' else 'Deck 1' end,
        'card_ids',to_jsonb(source_ids),'copy_ids',to_jsonb(copy_ids)
      ));
    else
      if not exists(select 1 from jsonb_array_elements(deck_presets) as presets(preset) where preset->>'id'=deck_preset_id) then
        raise exception 'Choose one of your saved run decks to edit.';
      end if;
      select jsonb_agg(
        case when preset->>'id'=deck_preset_id
          then jsonb_set(jsonb_set(preset,'{card_ids}',to_jsonb(source_ids),true),
            '{copy_ids}',to_jsonb(copy_ids),true)
          else preset end
        order by ordinal
      ) into deck_presets
      from jsonb_array_elements(deck_presets) with ordinality as presets(preset,ordinal);
    end if;
    update public.bf_complex_roguelite_runs set
      deck_card_ids=case when deck_preset_id=coalesce(r.main_deck_id,'deck-1') then source_ids else deck_card_ids end,
      deck_copy_ids=case when deck_preset_id=coalesce(r.main_deck_id,'deck-1') then copy_ids else deck_copy_ids end,
      saved_decks=deck_presets,main_deck_id=coalesce(r.main_deck_id,deck_preset_id),
      deck_rules_version=1,updated_at=clock_timestamp() where id=r.id;$new$;
  v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
  if v_count<>1 then raise exception 'Could not safely replace the single-deck save operation.'; end if;
  v_definition:=replace(v_definition,v_old,v_new);

  v_old:=$old$  elsif p_action='save_relic' then$old$;
  v_new:=$new$  elsif p_action='create_deck' then
    deck_presets:=coalesce(r.saved_decks,'[]'::jsonb);
    if jsonb_array_length(deck_presets)>=3 then raise exception 'A run can save up to three decks.'; end if;
    if cardinality(r.deck_card_ids)<>16 then raise exception 'Save a full main deck before creating another deck.'; end if;
    deck_preset_id:='deck-'||(jsonb_array_length(deck_presets)+1)::text;
    deck_name:=left(coalesce(nullif(btrim(p_payload->>'name'),''),'Deck '||(jsonb_array_length(deck_presets)+1)::text),40);
    update public.bf_complex_roguelite_runs set saved_decks=deck_presets||jsonb_build_array(
      jsonb_build_object('id',deck_preset_id,'name',deck_name,'card_ids',to_jsonb(r.deck_card_ids),
        'copy_ids',to_jsonb(r.deck_copy_ids))
    ),updated_at=clock_timestamp() where id=r.id;

  elsif p_action='set_main_deck' then
    deck_preset_id:=p_payload->>'deck_id';
    select preset into item from jsonb_array_elements(coalesce(r.saved_decks,'[]'::jsonb)) as presets(preset)
      where preset->>'id'=deck_preset_id;
    if item is null then raise exception 'Choose one of your saved run decks.'; end if;
    select array_agg(value::uuid order by ordinal) into copy_ids
      from jsonb_array_elements_text(item->'copy_ids') with ordinality as cards(value,ordinal);
    if copy_ids is null then
      select array_agg(value::uuid order by ordinal) into deck_ids
      from jsonb_array_elements_text(item->'card_ids') with ordinality as cards(value,ordinal);
      copy_ids:=public.bf_roguelite_copy_ids_for_cards(r.id,deck_ids);
    end if;
    select array_agg(copy.source_card_id order by deck_entry.ordinality) into deck_ids
    from unnest(copy_ids) with ordinality deck_entry(copy_id,ordinality)
    join public.bf_complex_roguelite_card_copies copy
      on copy.run_id=r.id and copy.copy_id=deck_entry.copy_id;
    if coalesce(cardinality(copy_ids),0)<>16 or cardinality(coalesce(deck_ids,'{}'::uuid[]))<>16 then
      raise exception 'The selected deck does not have sixteen cards.';
    end if;
    perform public.bf_roguelite_validate_copy_deck(r.id,copy_ids);
    update public.bf_complex_roguelite_runs set deck_card_ids=deck_ids,deck_copy_ids=copy_ids,main_deck_id=deck_preset_id,
      deck_rules_version=1,updated_at=clock_timestamp() where id=r.id;

  elsif p_action='save_relic' then$new$;
  v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
  if v_count<>1 then raise exception 'Could not safely add Roguelite saved deck actions.'; end if;
  v_definition:=replace(v_definition,v_old,v_new);

  v_old:=$old$select * into boss_config from public.bf_complex_roguelite_boss_catalog order by gen_random_uuid() limit 1;
      select coalesce(jsonb_agg(jsonb_build_object('id',curse.id,'name',curse.name,'description',curse.description)),'[]'::jsonb)
        into boss_relics from (select * from public.bf_complex_roguelite_relics
          where cursed order by gen_random_uuid() limit greatest(1,least(50,r.level/10))) curse;$old$;
  v_new:=$new$boss_preview:=public.bf_roguelite_boss_preview(r.id,r.level,true);
      select * into boss_config from public.bf_complex_roguelite_boss_catalog
        where boss_number=(boss_preview->>'boss_number')::integer;
      boss_relics:=coalesce(boss_preview->'cursed_relics','[]'::jsonb);$new$;
  v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
  if v_count<>1 then raise exception 'Could not safely connect the optional Boss preview to its encounter.'; end if;
  v_definition:=replace(v_definition,v_old,v_new);

  v_old:=$old$card_uuid:=(p_payload->>'card_id')::uuid;
    if not card_uuid=any(r.deck_card_ids) then raise exception 'Upgrades can only be applied to cards in your run deck.'; end if;
    select coalesce(r.card_modifiers->card_uuid::text,'{}'::jsonb) into modifier;$old$;
  v_new:=$new$copy_uuid:=coalesce(nullif(p_payload->>'copy_id','')::uuid,nullif(p_payload->>'card_id','')::uuid);
    if not copy_uuid=any(r.deck_copy_ids) then raise exception 'Upgrades can only be applied to a specific copy in your main deck.'; end if;
    select source_card_id into card_uuid from public.bf_complex_roguelite_card_copies
      where run_id=r.id and copy_id=copy_uuid;
    if card_uuid is null then raise exception 'That card copy is no longer available in this run.'; end if;
    select coalesce(r.card_modifiers->copy_uuid::text,'{}'::jsonb) into modifier;$new$;
  v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
  if v_count<>1 then raise exception 'Could not safely attach Roguelite upgrades to an individual copy.'; end if;
  v_definition:=replace(v_definition,v_old,v_new);

  v_old:=$old$card_modifiers=jsonb_set(card_modifiers,array[card_uuid::text],modifier,true),updated_at=clock_timestamp() where id=r.id;$old$;
  v_new:=$new$card_modifiers=jsonb_set(card_modifiers,array[copy_uuid::text],modifier,true),updated_at=clock_timestamp() where id=r.id;$new$;
  v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
  if v_count<>1 then raise exception 'Could not safely save an individual Roguelite card-copy upgrade.'; end if;
  v_definition:=replace(v_definition,v_old,v_new);

  v_old:=$old$perform public.bf_roguelite_validate_deck(r.id,r.deck_card_ids);$old$;
  v_new:=$new$perform public.bf_roguelite_validate_copy_deck(r.id,r.deck_copy_ids);$new$;
  v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
  if v_count<1 then raise exception 'Could not connect Roguelite upgrades to copy-aware deck validation.'; end if;
  v_definition:=replace(v_definition,v_old,v_new);
  execute v_definition;

  v_definition:=pg_get_functiondef('public.bf_roguelite_battle_setup(uuid,uuid)'::regprocedure);
  v_old:=$old$'player_deck_ids',to_jsonb(r.deck_card_ids),$old$;
  v_new:=$new$'player_deck_ids',to_jsonb(r.deck_card_ids),
    'player_deck_copy_ids',to_jsonb(r.deck_copy_ids),$new$;
  v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
  if v_count<>1 then raise exception 'Could not safely expose per-copy upgrade IDs to battle setup.'; end if;
  execute replace(v_definition,v_old,v_new);

end
$patch$;

create or replace function public.bf_complex_match_deck_cards(p_user uuid, p_deck uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_card_ids uuid[];
  v_cards jsonb;
  v_unavailable text[];
  v_is_roguelite boolean;
begin
  select d.card_ids into v_card_ids
  from public.bf_complex_decks d
  where d.id = p_deck and d.owner_id = p_user;

  if not found then
    raise exception 'Choose a saved Complex Mode deck before starting a match.';
  end if;

  if cardinality(v_card_ids) <> 16 then
    raise exception 'A Complex Mode deck must contain exactly 16 cards; this deck has %.',
      coalesce(cardinality(v_card_ids), 0);
  end if;

  select exists (
    select 1 from public.bf_complex_decks d
    where d.id=p_deck and d.owner_id=p_user and d.name like 'Roguelite Floor %'
  ) or exists (
    select 1
    from public.bf_complex_roguelite_battles b
    join public.bf_complex_roguelite_runs r on r.id = b.run_id
    where b.player_deck_id = p_deck and r.user_id = p_user
  ) into v_is_roguelite;

  if not v_is_roguelite
    and (select count(distinct card_id) from unnest(v_card_ids) selected(card_id)) <> 16 then
    raise exception 'This saved deck contains duplicate cards. Remove the duplicate card before playing.';
  end if;

  if not v_is_roguelite then
    if (
      select count(*)
      from unnest(v_card_ids) selected(card_id)
      join public.cards c on c.id = selected.card_id and c.owner_id = p_user and c.copies > 0
      where lower(c.rarity) = 'mythical'
    ) > 2 then
      raise exception 'This deck has more than two Mythical cards. Remove a Mythical card before playing.';
    end if;

    if (
      select count(*)
      from unnest(v_card_ids) selected(card_id)
      join public.cards c on c.id = selected.card_id and c.owner_id = p_user and c.copies > 0
      where coalesce(c.is_golden, false)
    ) > 1 then
      raise exception 'This deck has more than one Golden card. Remove a Golden card before playing.';
    end if;

    if (
      select count(*)
      from unnest(v_card_ids) selected(card_id)
      join public.cards c on c.id = selected.card_id and c.owner_id = p_user and c.copies > 0
      where coalesce(c.is_monochrome, false)
    ) > 1 then
      raise exception 'This deck has more than one Monochrome card. Remove a Monochrome card before playing.';
    end if;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'cardId', c.id::text,
    'name', c.name,
    'rarity', lower(c.rarity),
    'category', c.category,
    'elements', to_jsonb(array_remove(array[
      initcap(lower(c.element)),
      initcap(lower(c.secondary_element)),
      initcap(lower(c.tertiary_element))
    ], null)),
    'abilityId', c.complex_ability_id,
    'isGolden', coalesce(c.is_golden, false),
    'isMonochrome', coalesce(c.is_monochrome, false)
  ) order by selected.ordinality), '[]'::jsonb)
  into v_cards
  from unnest(v_card_ids) with ordinality as selected(card_id, ordinality)
  join public.cards c on c.id = selected.card_id
    and c.owner_id = p_user
    and (v_is_roguelite or c.copies > 0);

  if jsonb_array_length(v_cards) <> 16 then
    select coalesce(array_agg(
      coalesce(c.name, 'Card no longer in collection')
      || case
        when c.id is null then ''
        when c.copies <= 0 and not v_is_roguelite then ' (no copies available)'
        else ''
      end
      order by selected.ordinality
    ), '{}'::text[])
    into v_unavailable
    from unnest(v_card_ids) with ordinality as selected(card_id, ordinality)
    left join public.cards c on c.id = selected.card_id and c.owner_id = p_user
    where c.id is null or (not v_is_roguelite and c.copies <= 0);

    if v_is_roguelite then
      raise exception 'Only % of 16 run-deck cards are available in your collection. Edit the run deck to replace unavailable cards.',
        jsonb_array_length(v_cards);
    end if;

    raise exception 'Only % of 16 saved-deck cards are owned and available: %. Rebuild the deck to replace them.',
      jsonb_array_length(v_cards), array_to_string(v_unavailable, ', ');
  end if;

  if not v_is_roguelite and exists (
    select 1
    from unnest(v_card_ids) selected(card_id)
    join public.cards c on c.id = selected.card_id and c.owner_id = p_user and c.copies > 0
    where c.category = 'Fusion'
      and (
        select count(distinct lower(component.element))
        from unnest(array[c.element, c.secondary_element, c.tertiary_element]) component(element)
        where component.element is not null
      ) = 3
    group by lower(c.rarity)
    having count(*) > 1
  ) then
    raise exception 'This deck has more than one triple-element Fusion in a rarity tier. Remove one of those Fusions before playing.';
  end if;

  return v_cards;
end;
$$;

do $copy_rewards$
declare
  v_definition text;
  v_old text;
  v_new text;
  v_count integer;
begin
  v_definition:=pg_get_functiondef('public.bf_roguelite_roll_quiet_return(uuid,uuid,double precision)'::regprocedure);
  v_old:=$old$select c.id,c.name,coalesce((r.card_modifiers->c.id::text->>'power')::integer,0)
      into card_uuid,card_name,card_power
    from unnest(r.deck_card_ids) deck(card_id)
    join public.cards c on c.id=deck.card_id and c.owner_id=r.user_id
    where coalesce((r.card_modifiers->c.id::text->>'power')::integer,0)<6
    order by gen_random_uuid()
    limit 1;$old$;
  v_new:=$new$select copy.copy_id,c.name,coalesce((r.card_modifiers->copy.copy_id::text->>'power')::integer,0)
      into card_uuid,card_name,card_power
    from unnest(r.deck_copy_ids) deck(copy_id)
    join public.bf_complex_roguelite_card_copies copy
      on copy.run_id=r.id and copy.copy_id=deck.copy_id
    join public.cards c on c.id=copy.source_card_id and c.owner_id=r.user_id
    where coalesce((r.card_modifiers->copy.copy_id::text->>'power')::integer,0)<6
    order by gen_random_uuid()
    limit 1;$new$;
  v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
  if v_count<>1 then raise exception 'Could not safely update the quiet-return upgrade to choose a specific card copy.'; end if;
  execute replace(v_definition,v_old,v_new);
end
$copy_rewards$;

create or replace function public.bf_roguelite_run_json(p_run uuid)
returns jsonb
language plpgsql volatile security definer set search_path=public,pg_temp as $$
declare
  r public.bf_complex_roguelite_runs;
  cards jsonb;
  deck jsonb;
  wallet_balance bigint;
begin
  perform public.bf_roguelite_sync_card_copies(p_run);
  select * into r from public.bf_complex_roguelite_runs where id=p_run;
  if not found then return null; end if;
  select coalesce(w.balance,0) into wallet_balance from public.bf_wallets w where w.user_id=r.user_id;

  select coalesce(jsonb_agg(
    public.bf_roguelite_card_json(c,coalesce(r.card_modifiers->copy.copy_id::text,'{}'::jsonb),1)
      || jsonb_build_object('id',copy.copy_id,'source_card_id',copy.source_card_id,
        'copy_number',copy.copy_number,'copy_count',(
          select count(*) from public.bf_complex_roguelite_card_copies duplicate
          where duplicate.run_id=r.id and duplicate.source_card_id=copy.source_card_id
        ),'run_copies',1)
    order by c.name,copy.copy_number
  ),'[]'::jsonb)
  into cards
  from public.bf_complex_roguelite_card_copies copy
  join public.cards c on c.id=copy.source_card_id and c.owner_id=r.user_id
  where copy.run_id=r.id;

  select coalesce(jsonb_agg(
    public.bf_roguelite_card_json(c,coalesce(r.card_modifiers->copy.copy_id::text,'{}'::jsonb),1)
      || jsonb_build_object('id',copy.copy_id,'source_card_id',copy.source_card_id,
        'copy_number',copy.copy_number,'copy_count',(
          select count(*) from public.bf_complex_roguelite_card_copies duplicate
          where duplicate.run_id=r.id and duplicate.source_card_id=copy.source_card_id
        ),'run_copies',1)
    order by selected.ordinality
  ),'[]'::jsonb)
  into deck
  from unnest(coalesce(r.deck_copy_ids,'{}'::uuid[])) with ordinality selected(copy_id,ordinality)
  join public.bf_complex_roguelite_card_copies copy
    on copy.run_id=r.id and copy.copy_id=selected.copy_id
  join public.cards c on c.id=copy.source_card_id and c.owner_id=r.user_id;

  return jsonb_build_object(
    'id',r.id,'status',r.status,'level',r.level,'streak',r.streak,'rogue_points',r.rogue_points,
    'bonus_lives',r.bonus_lives,'phoenix_retry_pending',r.phoenix_retry_pending,
    'wallet_coins',coalesce(wallet_balance,0),'deck',deck,'obtained_cards',cards,
    'saved_decks',r.saved_decks,'main_deck_id',r.main_deck_id,
    'relics',r.relics,'shop',r.shop,'event',r.event,'pending_battle',r.pending_battle,
    'card_modifiers',r.card_modifiers,'upgrades',r.upgrades,
    'recent_outcomes',to_jsonb(r.recent_outcomes),'bosses_defeated',r.bosses_defeated,
    'battles_won',r.battles_won,'cards_played',r.cards_played,'lanes_won',r.lanes_won,
    'coins_earned',r.coins_earned,'restricted_card_id',r.restricted_card_id,
    'restriction_battles_remaining',r.restriction_battles_remaining,'card_restrictions',r.card_restrictions,
    'last_result',r.last_result,'updated_at',r.updated_at
  );
end $$;
revoke all on function public.bf_roguelite_run_json(uuid) from public,anon,authenticated;

notify pgrst,'reload schema';
commit;
