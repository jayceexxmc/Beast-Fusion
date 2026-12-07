begin;
set local lock_timeout = '5s';
set local statement_timeout = '120s';

do $migration$
declare
  v_variant constant uuid := '060b3a23-2fe2-4938-aee7-19ba8a0186e2';
  v_room_template constant uuid := '519edf42-e338-4e24-9249-73c4b2b52f80';
begin
  if not exists (
    select 1 from public.bf_complex_ability_catalog
    where id = 'vampiric' and not fakimal_only
  ) then
    raise exception 'The regular Vampiric ability is unavailable';
  end if;

  if not exists (
    select 1 from public.bf_card_variants
    where id = v_variant
      and room_raid_template_id = v_room_template
      and parent_identity is null
      and label = 'Vampire'
  ) then
    raise exception 'The expected standalone Vampire raid variant was not found';
  end if;

  perform set_config('bf.room_raid_admin', v_room_template::text, true);
  update public.bf_card_variants
  set standalone_stats = jsonb_set(
    coalesce(standalone_stats, '{}'::jsonb),
    '{complex_ability_id}',
    to_jsonb('vampiric'::text),
    true
  )
  where id = v_variant
    and standalone_stats->>'complex_ability_id' is distinct from 'vampiric';

  perform public.bf_variant_sync_card_rows(v_variant);

  if not exists (
    select 1 from public.bf_card_variants
    where id = v_variant
      and standalone_stats->>'complex_ability_id' = 'vampiric'
  ) or exists (
    select 1 from public.cards
    where standalone_variant_id = v_variant
      and complex_ability_id is distinct from 'vampiric'
  ) then
    raise exception 'The Vampire variant ability did not sync to every card row';
  end if;
end
$migration$;

commit;
