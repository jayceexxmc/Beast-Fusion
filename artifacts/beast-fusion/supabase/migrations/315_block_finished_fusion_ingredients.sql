begin;

create or replace function public.bf_reject_variant_fusion_ingredients() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if new.category<>'Fusion' or new.recipe is null
    or jsonb_typeof(new.recipe->'parents') is distinct from 'array' then
    return new;
  end if;

  if exists(
    select 1
    from jsonb_array_elements_text(new.recipe->'parents') as ingredient(parent_id)
    join public.cards parent_card on parent_card.id::text=ingredient.parent_id
    where parent_card.standalone_variant_id is not null
      or parent_card.is_golden is true
      or parent_card.is_monochrome is true
  ) then
    raise exception 'Variants, Golden cards, and Monochrome cards cannot be used as fusion ingredients'
      using errcode='23514';
  end if;
  return new;
end $$;

revoke all on function public.bf_reject_variant_fusion_ingredients() from public,anon,authenticated;

notify pgrst, 'reload schema';
commit;
