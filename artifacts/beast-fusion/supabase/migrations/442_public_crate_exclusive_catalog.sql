begin;
set local lock_timeout = '5s';

create or replace function public.bf_crate_exclusive_catalog()
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $function$
  select coalesce(jsonb_agg(
    jsonb_build_object(
      'key', crate.key,
      'name', crate.name,
      'cards', cards.items
    ) order by crate.name, crate.key
  ), '[]'::jsonb)
  from public.bf_crate_types crate
  cross join lateral (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', option.id,
      'name', option.name,
      'type', 'card',
      'element', option.element,
      'rarity', option.rarity,
      'power', option.power
    ) order by option.name, option.id), '[]'::jsonb) as items
    from public.bf_crate_exclusive_card_options option
    where crate.key <> 'fusion'
      and not crate.fusion_only
      and option.id = any(coalesce(crate.exclusive_card_ids, '{}'::uuid[]))
      and option.exclusive
      and option.eligible
      and (crate.element is null or option.element = crate.element)
      and (
        crate.rarity_weights is null
        or coalesce(crate.rarity_weights[
          array_position(array['common','uncommon','rare','epic','mythical','legendary'], option.rarity)
        ], 0) > 0
      )
      and (
        not option.is_public_custom
        or auth.uid() is null
        or not exists (
          select 1 from public.bf_custom_reward_preferences preference
          where preference.user_id = auth.uid()
            and preference.exclude_public_custom_cards
        )
      )
  ) cards
  where crate.enabled
    and crate.key <> 'fusion'
    and not crate.fusion_only
    and cardinality(coalesce(crate.exclusive_card_ids, '{}'::uuid[])) > 0
$function$;

revoke all on function public.bf_crate_exclusive_catalog() from public, anon, authenticated;
grant execute on function public.bf_crate_exclusive_catalog() to authenticated;

notify pgrst, 'reload schema';
commit;
