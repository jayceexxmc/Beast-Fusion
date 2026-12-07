begin;

create function public.bf_reject_variant_fusion_ingredients() returns trigger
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
  ) then
    raise exception 'Variants cannot be used as fusion ingredients'
      using errcode='23514';
  end if;
  return new;
end $$;
revoke all on function public.bf_reject_variant_fusion_ingredients() from public,anon,authenticated;

create trigger bf_reject_variant_fusion_ingredients_insert
  before insert on public.cards
  for each row execute function public.bf_reject_variant_fusion_ingredients();
create trigger bf_reject_variant_fusion_ingredients_update
  before update of recipe,category on public.cards
  for each row execute function public.bf_reject_variant_fusion_ingredients();

commit;
