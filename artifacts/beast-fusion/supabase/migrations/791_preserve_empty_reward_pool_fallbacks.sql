begin;
-- PERFORM changes FOUND even when a void function does nothing. Do not call
-- the rejection helper for an intentionally empty cached pool.
do $$
declare name text;definition text;updated text;
begin
 foreach name in array array[
  'bf_crate_variant_drop()','bf_crate_bonus_item_drops()','bf_ranked_variant(uuid,boolean)',
  'bf_care_level_reward_roll(uuid)','bf_care_level_loot_before_preloads(uuid,uuid)',
  'bf_level_rewards_collect(boolean)','bf_minigame_win_card_deliver(uuid,text,uuid)'
 ] loop
  definition:=pg_get_functiondef(('public.'||name)::regprocedure);
  updated:=replace(definition,
   'if not found then perform public.bf_catalog_oracle_missing(choice);end if;',
   'if not found and choice is not null then perform public.bf_catalog_oracle_missing(choice);end if;');
  if definition<>updated then execute updated;end if;
 end loop;
end $$;
commit;
