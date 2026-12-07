begin;
set local lock_timeout = '5s';

do $patch_mythic_plus_fallback$
declare
  definition text := pg_get_functiondef(
    'public.bf_crate_config_before_dual_art_356(text)'::regprocedure
  );
  old_ready text := $old$ready :=
    (fusion_only or unowned >= c.guaranteed_new_cards)
    and capacity >= c.guaranteed_duplicate_cards
    and total_capacity >= c.card_count
    and not starter_only;$old$;
  new_ready text := $new$ready :=
    (fusion_only or unowned >= c.guaranteed_new_cards)
    and (p_key = 'mythic_plus' or capacity >= c.guaranteed_duplicate_cards)
    and total_capacity >= c.card_count
    and not starter_only;$new$;
  old_unavailable_reason text :=
    'when capacity < c.guaranteed_duplicate_cards then';
  new_unavailable_reason text :=
    'when p_key <> ''mythic_plus'' and capacity < c.guaranteed_duplicate_cards then';
begin
  if position(new_ready in definition) = 0 then
    if position(old_ready in definition) = 0 then
      raise exception 'Mythic+ crate readiness expression changed; review before patching';
    end if;
    definition := replace(definition, old_ready, new_ready);
  end if;

  if position(new_unavailable_reason in definition) = 0 then
    if position(old_unavailable_reason in definition) = 0 then
      raise exception 'Mythic+ crate availability message changed; review before patching';
    end if;
    definition := replace(definition, old_unavailable_reason, new_unavailable_reason);
  end if;

  execute definition;
end
$patch_mythic_plus_fallback$;

notify pgrst, 'reload schema';
commit;
