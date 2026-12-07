begin;
set local lock_timeout='5s';
set local statement_timeout='60s';

create or replace function public.bf_roguelite_validate_deck(
  p_run uuid,
  p_deck_ids uuid[]
) returns void
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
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
  select * into v_run
  from public.bf_complex_roguelite_runs
  where id=p_run and user_id=auth.uid();
  if not found then
    select * into v_run from public.bf_complex_roguelite_runs where id=p_run;
  end if;
  if not found then raise exception 'The Roguelite run was not found.'; end if;

  if coalesce(cardinality(p_deck_ids),0)<>16 then
    raise exception 'Choose exactly 16 cards for this run deck.';
  end if;
  if (select count(distinct card_id) from unnest(p_deck_ids) selected(card_id))<>16 then
    raise exception 'A Complex Mode deck cannot contain duplicate cards.';
  end if;
  if exists(
    select 1 from unnest(p_deck_ids) selected(card_id)
    where not selected.card_id=any(coalesce(v_run.obtained_card_ids,'{}'::uuid[]))
  ) then
    raise exception 'Run decks can only use cards collected during this run.';
  end if;
  if exists(
    select 1 from unnest(p_deck_ids) selected(card_id)
    left join public.cards c on c.id=selected.card_id and c.owner_id=v_run.user_id
    where c.id is null
  ) then
    raise exception 'One or more run cards are no longer available in your collection.';
  end if;

  v_rarity_limit:=case
    when v_run.battles_won<10 then 5
    when v_run.battles_won<20 then 4
    else 3
  end;

  for v_card in
    select c.id,c.name,c.category,c.rarity,c.is_golden,c.is_monochrome,
      coalesce(
        nullif(v_run.card_modifiers->(c.id::text)->>'rarity',''),
        c.rarity
      ) as effective_rarity,
      coalesce(
        nullif(v_run.card_modifiers->(c.id::text)->>'ability_id',''),
        c.complex_ability_id,
        animal.complex_ability_id,
        fakimal.complex_ability_id
      ) as effective_ability,
      array(
        select distinct element
        from unnest(
          array_remove(array[c.element,c.secondary_element,c.tertiary_element],null)
          || array(
            select jsonb_array_elements_text(
              coalesce(v_run.card_modifiers->(c.id::text)->'elements','[]'::jsonb)
            )
          )
        ) element
        where element is not null
        order by element
      ) as effective_elements
    from unnest(p_deck_ids) selected(card_id)
    join public.cards c on c.id=selected.card_id and c.owner_id=v_run.user_id
    left join public.bf_animal_catalog animal on animal.id=c.source_catalog_id
    left join public.bf_fakimal_catalog fakimal on fakimal.id=c.fakimal_catalog_id
  loop
    if v_card.category not in ('Animal','Fusion','Fakimal') then
      raise exception '% is not an eligible Complex Mode card.',v_card.name;
    end if;
    if v_card.effective_rarity is null or (
      v_card.effective_rarity not in ('common','uncommon','rare','epic','legendary','mythical')
      and not (v_card.category='Fakimal' and v_card.effective_rarity='one_of_one')) then
      raise exception '% has a rarity that Complex Mode does not support.',v_card.name;
    end if;
    if cardinality(v_card.effective_elements)<1 or cardinality(v_card.effective_elements)>3
      or exists(select 1 from unnest(v_card.effective_elements) element where element not in ('Air','Water','Earth')) then
      raise exception '% must have one to three valid elements.',v_card.name;
    end if;
    if v_card.effective_ability is null then
      raise exception '% has no Complex Mode ability.',v_card.name;
    end if;
    select * into v_ability
    from public.bf_complex_ability_catalog
    where id=v_card.effective_ability;
    if not found then raise exception '% has an unavailable Complex Mode ability.',v_card.name; end if;
    if v_ability.fakimal_only and v_card.category<>'Fakimal' then
      raise exception '% is reserved for Fakimals.',v_ability.name;
    end if;
    v_count:=coalesce((v_ability_counts->>v_card.effective_ability)::integer,0)+1;
    v_ability_counts:=jsonb_set(v_ability_counts,array[v_card.effective_ability],to_jsonb(v_count),true);

    if v_card.effective_rarity in ('common','uncommon','rare','epic','legendary','mythical') then
      v_count:=coalesce((v_rarity_counts->>v_card.effective_rarity)::integer,0)+1;
      v_rarity_counts:=jsonb_set(v_rarity_counts,array[v_card.effective_rarity],to_jsonb(v_count),true);
    end if;
    if v_card.effective_rarity='mythical'
      and coalesce((v_rarity_counts->>'mythical')::integer,0)>4 then
      raise exception 'A Roguelite deck may contain at most 4 Mythical cards; the fourth must use its one-rarity bonus.';
    end if;

    if v_card.is_golden and v_card.is_monochrome then
      raise exception '% cannot be both Golden and Monochrome.',v_card.name;
    end if;
    if v_card.is_golden then v_golden_count:=v_golden_count+1; end if;
    if v_card.is_monochrome then v_monochrome_count:=v_monochrome_count+1; end if;

    if v_card.category='Fusion' and cardinality(v_card.effective_elements)=3
      and v_card.effective_rarity<>'one_of_one' then
      v_count:=coalesce((v_triple_counts->>v_card.effective_rarity)::integer,0)+1;
      if v_count>1 then
        raise exception 'Only one triple-element Fusion is allowed in the % rarity tier.',v_card.effective_rarity;
      end if;
      v_triple_counts:=jsonb_set(v_triple_counts,array[v_card.effective_rarity],to_jsonb(v_count),true);
    end if;
  end loop;

  if exists(
    select 1 from jsonb_each_text(v_rarity_counts) tier
    where tier.value::integer>
      case when tier.key='mythical' then 4 else v_rarity_limit+1 end
  ) then
    raise exception 'This run allows up to % cards in one rarity and % in every other rarity; Mythical cards allow 3, or 4 when Mythical uses the bonus.',
      v_rarity_limit+1,v_rarity_limit;
  end if;
  select count(*) into v_bonus_tiers
  from jsonb_each_text(v_rarity_counts) tier
  where tier.value::integer>
    case when tier.key='mythical' then 3 else v_rarity_limit end;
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
end
$function$;

revoke all on function public.bf_roguelite_validate_deck(uuid,uuid[]) from public,anon,authenticated;
grant execute on function public.bf_roguelite_validate_deck(uuid,uuid[]) to service_role;

notify pgrst, 'reload schema';
commit;
