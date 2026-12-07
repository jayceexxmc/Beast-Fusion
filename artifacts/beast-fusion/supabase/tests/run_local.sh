#!/usr/bin/env bash
# Disposable PostgreSQL only. This never uses Supabase/Replit database credentials.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TMP="$(mktemp -d /tmp/beast-fusion-test.XXXXXX)"
USER_NAME="$(id -un)"
cleanup() {
  pg_ctl -D "$TMP/data" -m immediate stop >/dev/null 2>&1 || true
  rm -rf "$TMP"
}
trap cleanup EXIT
initdb -D "$TMP/data" -U "$USER_NAME" --auth=trust --no-locale >"$TMP/init.log" 2>&1
pg_ctl -D "$TMP/data" -l "$TMP/server.log" -o "-h '' -k '$TMP' -p 55439 -c wal_level=logical" -w start >/dev/null
createdb -h "$TMP" -p 55439 -U "$USER_NAME" beast_fusion_test
ARGS=(-X -h "$TMP" -p 55439 -U "$USER_NAME" -d beast_fusion_test -v ON_ERROR_STOP=1)
FOCUSED_MIGRATION_TARGET=""
if [[ "${BEAST_ONLY_FAKIMAL_STILL_ANIMATED_ART_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=701
elif [[ "${BEAST_ONLY_FAKIMAL_PROFILE_SHOWCASE_TEST:-0}" == "1" ]]; then
  # Apply the new profile migration immediately after its predecessor.
  FOCUSED_MIGRATION_TARGET=849
elif [[ "${BEAST_ONLY_ANIMATED_CARD_ART_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=691
elif [[ "${BEAST_ONLY_COMMUNITY_GOAL_SCHEDULE_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=471
elif [[ "${BEAST_ONLY_GENERATED_DEVOTIONAL_SUBMISSION_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=474
elif [[ "${BEAST_ONLY_GRADED_CARD_REWARD_EXCLUSION_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=475
elif [[ "${BEAST_ONLY_ANIMAL_QUIZ_BATCH_RECOVERY_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=826
elif [[ "${BEAST_ONLY_ANIMAL_QUIZ_50_PREFETCH_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=841
elif [[ "${BEAST_ONLY_CARD_SHOWCASE_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=848
elif [[ "${BEAST_ONLY_CARD_SHOWCASE_ART_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=853
elif [[ "${BEAST_ONLY_GUEST_FUSION_ART_INGREDIENTS_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=855
elif [[ "${BEAST_ONLY_DAILY_SPINNER_CARD_STATUS_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=849
elif [[ "${BEAST_ONLY_CARE_FAKIMAL_PETS_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=620
elif [[ "${BEAST_ONLY_ROGUELITE_BOT_COSMETIC_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=827
elif [[ "${BEAST_ONLY_CARE_PLAYPEN_SPAR_BONUS_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=827
elif [[ "${BEAST_ONLY_CARE_LEVEL_MILESTONE_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=827
elif [[ "${BEAST_ONLY_QUEST_TIMEOUT_RESILIENCE_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=840
elif [[ "${BEAST_ONLY_CARD_ART_REPORT_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=835
elif [[ "${BEAST_ONLY_ROGUELITE_TREASURE_BONUS_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=838
elif [[ "${BEAST_ONLY_TREASURE_ONE_OF_ONE_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=838
elif [[ "${BEAST_ONLY_CARD_STICKER_PLACEMENT_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=837
elif [[ "${BEAST_ONLY_SHOP_PACK_VARIANT_BONUS_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=605
elif [[ "${BEAST_ONLY_GRADED_PACK_RECOVERY_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=605
elif [[ "${BEAST_ONLY_GRADED_PACK_UNSELECTED_REWARD_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=605
elif [[ "${BEAST_ONLY_COSMETIC_FOOD_CRATE_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=476
elif [[ "${BEAST_ONLY_DAILY_SPINNER_COSMETIC_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=477
elif [[ "${BEAST_ONLY_CRATE_PRELOAD_ESCROW_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=528
elif [[ "${BEAST_ONLY_CRATE_PRELOAD_TIMEOUT_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=541
elif [[ "${BEAST_ONLY_MYTHIC_PLUS_FALLBACK_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=530
elif [[ "${BEAST_ONLY_FRIDAY_DOUBLE_WEEKEND_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=531
elif [[ "${BEAST_ONLY_ADMIN_CATALOG_SORT_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=478
elif [[ "${BEAST_ONLY_BIBLE_TRIVIA_TRUE_FALSE_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=479
elif [[ "${BEAST_ONLY_BIBLE_TRIVIA_STREAK_CARRY_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=480
elif [[ "${BEAST_ONLY_BIBLE_TRIVIA_TIER_REWARD_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=877
elif [[ "${BEAST_ONLY_FAKIMAL_CARD_CATEGORY_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=481
elif [[ "${BEAST_ONLY_TROPHY_WARS_JUNGLE_LANES_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=512
elif [[ "${BEAST_ONLY_TROPHY_WARS_MAP_PLAYABILITY_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=618
elif [[ "${BEAST_ONLY_TROPHY_WARS_COOP_LINEUP_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=513
elif [[ "${BEAST_ONLY_TRIPLE_FUSION_RARITY_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=565
elif [[ "${BEAST_ONLY_COMPLEX_UNIQUE_CARD_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=566
elif [[ "${BEAST_ONLY_ADMIN_ANIMAL_ABILITY_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=567
elif [[ "${BEAST_ONLY_COMPLEX_WIN_CARD_REWARD_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=568
elif [[ "${BEAST_ONLY_CARE_LEVEL_REWARD_PRELOAD_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=570
elif [[ "${BEAST_ONLY_CARE_LEVEL_CRATE_CLAIM_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=858
elif [[ "${BEAST_ONLY_CARE_TAP_BATCH_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=859
elif [[ "${BEAST_ONLY_CARE_QUICK_FEED_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=859
elif [[ "${BEAST_ONLY_WEEKLY_RAID_DAMAGE_POOL_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=575
elif [[ "${BEAST_ONLY_GLADIATOR_AUTO_SETTLEMENT_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=584
elif [[ "${BEAST_ONLY_FUSION_FOUNDER_ART_PATH_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=585
elif [[ "${BEAST_ONLY_BEAST_PEGGLE_STARTING_BALLS_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=586
elif [[ "${BEAST_ONLY_BEAST_PEGGLE_WEEKLY_REWARDS_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=587
elif [[ "${BEAST_ONLY_CRATE_FINISH_RECEIPT_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=588
elif [[ "${BEAST_ONLY_BEAST_PEGGLE_STREAK_TARGETS_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=589
elif [[ "${BEAST_ONLY_BEASTDOKU_VARIANT_MILESTONES_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=590
elif [[ "${BEAST_ONLY_FAKIMAL_COMPLEX_FREEZE_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=620
elif [[ "${BEAST_ONLY_WEEKLY_RAID_UNLOCK_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=621
elif [[ "${BEAST_ONLY_COMPLEX_BOT_PENDING_UPLOAD_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=622
elif [[ "${BEAST_ONLY_WORD_RUSH_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=624
elif [[ "${BEAST_ONLY_WORD_RUSH_FULL_BOARD_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=675
elif [[ "${BEAST_ONLY_WORD_RUSH_REWARDS_REFRESH_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=695
elif [[ "${BEAST_ONLY_YOUKNOW_DOUBLE_COINS_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=696
elif [[ "${BEAST_ONLY_COIN_SHIELD_UNITS_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=697
elif [[ "${BEAST_ONLY_ROGUELITE_RP_ACCURACY_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=642
elif [[ "${BEAST_ONLY_ROGUELITE_DRAFT_PACK_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=625
elif [[ "${BEAST_ONLY_ROGUELITE_VISUALS_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=626
elif [[ "${BEAST_ONLY_ROGUELITE_RESTART_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=627
elif [[ "${BEAST_ONLY_ROGUELITE_ART_ELIGIBILITY_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=628
elif [[ "${BEAST_ONLY_ROGUELITE_SHOP_START_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=629
elif [[ "${BEAST_ONLY_ROGUELITE_DRAFT_REVEAL_RECOVERY_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=631
elif [[ "${BEAST_ONLY_ROGUELITE_BATTLE_RETRY_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=632
elif [[ "${BEAST_ONLY_ROGUELITE_BOT_ART_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=633
elif [[ "${BEAST_ONLY_ROGUELITE_RP_SUMMARY_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=634
elif [[ "${BEAST_ONLY_COMPLEX_ABILITY_POWER_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=664
elif [[ "${BEAST_ONLY_ROGUELITE_DECK_RULES_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=639
elif [[ "${BEAST_ONLY_ROGUELITE_MYTHICAL_CAP_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=649
elif [[ "${BEAST_ONLY_ROGUELITE_RANDOM_PACK_SHOP_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=662
elif [[ "${BEAST_ONLY_ROGUELITE_QUIET_RETURN_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=663
elif [[ "${BEAST_ONLY_ROGUELITE_FLOOR_DRAFT_PACK_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=651
elif [[ "${BEAST_ONLY_ROGUELITE_BOSS_CADENCE_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=652
elif [[ "${BEAST_ONLY_ROGUELITE_BOSS_REWARD_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=665
elif [[ "${BEAST_ONLY_ROGUELITE_LUCKY_PURSE_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=668
elif [[ "${BEAST_ONLY_ROGUELITE_RELIC_REWORKS_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=669
elif [[ "${BEAST_ONLY_ROGUELITE_PHOENIX_CLEANUP_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=670
elif [[ "${BEAST_ONLY_ROGUELITE_DECKS_AND_BOSS_PREVIEW_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=744
elif [[ "${BEAST_ONLY_ROGUELITE_DECK_NAMING_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=744
elif [[ "${BEAST_ONLY_ROGUELITE_FAKIMAL_COLLECTION_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=745
elif [[ "${BEAST_ONLY_ROGUELITE_SHOP_PACKS_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=747
elif [[ "${BEAST_ONLY_ROGUELITE_BONUS_LIFE_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=748
elif [[ "${BEAST_ONLY_ROGUELITE_BOT_COSMETICS_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=749
elif [[ "${BEAST_ONLY_BIBLE_STREAK_REWARD_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=750
elif [[ "${BEAST_ONLY_BIBLE_READING_REWARD_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=804
elif [[ "${BEAST_ONLY_FAKIMAL_PACK_PRICES_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=751
elif [[ "${BEAST_ONLY_CARE_DECATHLON_UNIQUE_RACERS_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=752
elif [[ "${BEAST_ONLY_ROGUELITE_BOSS_RELIC_COUNT_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=676
elif [[ "${BEAST_ONLY_ROGUELITE_SPYGLASS_ORDER_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=677
elif [[ "${BEAST_ONLY_ROGUELITE_REWARD_ART_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=678
elif [[ "${BEAST_ONLY_ROGUELITE_FLOOR_TEN_BOSS_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=681
elif [[ "${BEAST_ONLY_ANIMATED_VARIANT_MP4_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=682
elif [[ "${BEAST_ONLY_ROGUELITE_ABILITY_PACKS_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=679
elif [[ "${BEAST_ONLY_MARKET_CARD_RARITY_PRICING_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=672
elif [[ "${BEAST_ONLY_MARKET_VARIANT_OWNERSHIP_PRICES_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=673
elif [[ "${BEAST_ONLY_ROGUELITE_SHOP_DRAFT_RARITY_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=656
elif [[ "${BEAST_ONLY_COMPLEX_POWER_REROLLS_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=659
elif [[ "${BEAST_ONLY_COMPLEX_FINISH_IMMUNITY_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=630
elif [[ "${BEAST_ONLY_ROGUELITE_SETTLEMENT_JSON_PATH_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=688
elif [[ "${BEAST_ONLY_ROGUELITE_REWARD_SHOP_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=689
elif [[ "${BEAST_ONLY_COMPLEX_HEAVY_LANE_LIMIT_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=690
elif [[ "${BEAST_ONLY_ROGUELITE_FORFEIT_LEADERBOARD_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=692
elif [[ "${BEAST_ONLY_CUSTOM_CARD_GRADING_RARITY_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=699
elif [[ "${BEAST_ONLY_VARIANT_REWARDS_ONLY_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=700
elif [[ "${BEAST_ONLY_FAKIMAL_UNIQUE_ABILITIES_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=702
elif [[ "${BEAST_ONLY_BEAST_PEGGLE_RAINBOW_BRICK_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=703
elif [[ "${BEAST_ONLY_ROGUELITE_ENCOUNTERS_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=705
elif [[ "${BEAST_ONLY_ROGUELITE_REWARD_EXCLUSIVITY_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=722
elif [[ "${BEAST_ONLY_ROGUELITE_PACK_WITH_RP_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=725
elif [[ "${BEAST_ONLY_ROGUELITE_PACK_VARIETY_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=726
elif [[ "${BEAST_ONLY_ROGUELITE_PACK_EVENT_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=727
elif [[ "${BEAST_ONLY_ROGUELITE_CARD_REWARD_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=728
elif [[ "${BEAST_ONLY_ROGUELITE_ELITE_CARD_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=729
elif [[ "${BEAST_ONLY_ROGUELITE_MODIFIED_CARD_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=731
elif [[ "${BEAST_ONLY_ROGUELITE_WILD_CARD_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=732
elif [[ "${BEAST_ONLY_COMPLEX_TURN_LOCK_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=706
elif [[ "${BEAST_ONLY_FAKIMAL_PACK_SHOP_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=704
elif [[ "${BEAST_ONLY_FAKIMAL_COMET_STRIKE_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=707
elif [[ "${BEAST_ONLY_HUMAN_MATCH_REWARD_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=715
elif [[ "${BEAST_ONLY_HUMAN_MULTIPLAYER_REWARD_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=716
elif [[ "${BEAST_ONLY_RETIRED_TROPHY_MACHINE_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=717
elif [[ "${BEAST_ONLY_CUSTOM_CARD_VISIBILITY_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=719
elif [[ "${BEAST_ONLY_CUSTOM_CARD_ABILITY_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=721
elif [[ "${BEAST_ONLY_LOWEST_WINS_EMPTY_LANE_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=733
elif [[ "${BEAST_ONLY_FAKIMAL_MULTI_ELEMENT_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=735
elif [[ "${BEAST_ONLY_CARD_RARITY_BORDER_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=756
elif [[ "${BEAST_ONLY_SUPPORTER_DAILY_DOUBLE_BONUS_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=757
elif [[ "${BEAST_ONLY_SUPPORTER_MISSED_CLAIMS_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=758
elif [[ "${BEAST_ONLY_ROGUELITE_UPGRADE_PRICING_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=805
elif [[ "${BEAST_ONLY_ROGUELITE_MYTHIC_PACK_PRICE_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=806
elif [[ "${BEAST_ONLY_ROGUELITE_BOT_COIN_BONUS_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=807
elif [[ "${BEAST_ONLY_ROGUELITE_RELIC_PRICE_PLUS_20_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=808
elif [[ "${BEAST_ONLY_ROGUELITE_RELIC_PRICE_CONFIRMATION_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=809
elif [[ "${BEAST_ONLY_ROGUELITE_HIGHEST_FLOOR_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=810
elif [[ "${BEAST_ONLY_ROGUELITE_FAKIMAL_500_RP_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=811
elif [[ "${BEAST_ONLY_ROGUELITE_PACK_FIND_REVEAL_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=812
elif [[ "${BEAST_ONLY_ROGUELITE_UNIQUE_SOURCES_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=813
elif [[ "${BEAST_ONLY_ROGUELITE_DOUBLE_WEEKEND_REWARDS_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=814
elif [[ "${BEAST_ONLY_BESTIARY_FAKIMAL_FILTER_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=815
elif [[ "${BEAST_ONLY_PUBLIC_MINIGAME_MATCHING_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=816
elif [[ "${BEAST_ONLY_YOUKNOW_TEAM_REMATCH_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=816
elif [[ "${BEAST_ONLY_FAKIMAL_FINISH_RECEIPT_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=817
elif [[ "${BEAST_ONLY_FUSION_INGREDIENT_EXCLUSION_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=819
elif [[ "${BEAST_ONLY_FUSION_MAKING_MILESTONES_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=820
elif [[ "${BEAST_ONLY_FAKIMAL_WEIGHTED_REWARDS_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=821
elif [[ "${BEAST_ONLY_FAKIMAL_UNOWNED_PACK_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=845
elif [[ "${BEAST_ONLY_TROPHY_NEW_PRIZE_RATES_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=846
elif [[ "${BEAST_ONLY_BEAST_PEGGLE_LIFETIME_MILESTONES_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=822
elif [[ "${BEAST_ONLY_COMPLEX_ROGUE_LIFETIME_MILESTONES_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=823
elif [[ "${BEAST_ONLY_CARE_PLAYPEN_TRAINING_GAIN_RATE_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=824
elif [[ "${BEAST_ONLY_SOLO_RAID_HALVED_REWARDS_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=825
elif [[ "${BEAST_ONLY_MEDALS_GEMS_SHOP_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=830
elif [[ "${BEAST_ONLY_CARE_TREASURE_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=834
elif [[ "${BEAST_ONLY_MINIGAME_TREASURE_DROPS_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=839
elif [[ "${BEAST_ONLY_CARE_PLAYPEN_TREASURE_REWARDS_TEST:-0}" == "1" ]]; then
  FOCUSED_MIGRATION_TARGET=856
fi
if [[ -n "$FOCUSED_MIGRATION_TARGET" ]]; then
  if [[ "$FOCUSED_MIGRATION_TARGET" == "652" ]]; then
    psql "${ARGS[@]}" -q <<'SQL'
create function public.bf_roguelite_prepare_battle(p_request uuid)
returns jsonb language plpgsql as $function$
declare r record; is_boss boolean; v_boss_number integer;
begin
  is_boss:=r.level%50=0;
  v_boss_number:=((r.level/50-1)%20)+1;
  perform 1 from (select 1) source limit greatest(1,least(50,r.level/50));
  return '{}'::jsonb;
end
$function$;
create function public.bf_roguelite_action(p_request uuid,p_action text,p_payload jsonb default '{}')
returns jsonb language plpgsql as $function$
declare r record;
begin
  perform 1 from (select 1) source limit greatest(1,least(50,r.level/50));
  return '{}'::jsonb;
end
$function$;
SQL
    psql "${ARGS[@]}" -q -f "$ROOT/migrations/652_roguelite_boss_every_10_levels.sql"
    psql "${ARGS[@]}" -q -f "$ROOT/tests/roguelite_boss_cadence.sql"
    echo "Focused Roguelite 10-level Boss cadence migration test passed."
    exit 0
  fi
  # Build the disposable schema without running unrelated fixtures. This
  # isolates the schedule regression from older test suites with stale schema
  # assumptions while still applying the real migration chain.
  psql "${ARGS[@]}" -q -f "$ROOT/tests/local_bootstrap.sql" \
    -f "$ROOT/migrations/001_beast_fusion.sql" -f "$ROOT/migrations/002_online_multiplayer.sql" \
    -f "$ROOT/migrations/003_active_match_guard.sql" -f "$ROOT/migrations/004_shared_server_bots.sql" \
    -f "$ROOT/migrations/005_card_traits.sql" -f "$ROOT/migrations/006_currency_and_catalog.sql" \
    -f "$ROOT/migrations/007_draw_hands.sql" -f "$ROOT/migrations/008_discoveries.sql" \
    -f "$ROOT/migrations/009_admin_catalog.sql" -f "$ROOT/migrations/010_minigames.sql"
  psql "${ARGS[@]}" -q -v animals="$(node "$ROOT/../scripts/seed-catalog.mjs" --curated --json)" <<'SQL'
select public.bf_seed_animal_catalog(:'animals'::jsonb);
SQL
  for file in "$ROOT"/migrations/*.sql; do
    prefix="$(basename "$file" | cut -d_ -f1)"
    if ((10#$prefix <= 10)); then continue; fi
    if [[ ("$FOCUSED_MIGRATION_TARGET" == "819" || "$FOCUSED_MIGRATION_TARGET" == "820") ]] \
      && ((10#$prefix > 543 && 10#$prefix < FOCUSED_MIGRATION_TARGET)); then
      # Fusion eligibility depends on the card-grading and Complex Fusion schema,
      # not later gameplay/catalog migrations with unrelated data fixtures.
      continue
    fi
    if [[ "$FOCUSED_MIGRATION_TARGET" == "856" || "$FOCUSED_MIGRATION_TARGET" == "858" || "$FOCUSED_MIGRATION_TARGET" == "859" ]] \
      && ((10#$prefix > 844 && 10#$prefix < FOCUSED_MIGRATION_TARGET)); then
      # The Playpen reward path depends on the shared treasure receipt and
      # one-of-one award guard, not later unrelated catalog and profile work.
      continue
    fi
    if [[ "$FOCUSED_MIGRATION_TARGET" == "813" ]] && ((10#$prefix > 671 && 10#$prefix < 813)); then
      # The unique-source check only depends on the per-copy deck schema from
      # 671; keep its fixture stable instead of loading unrelated later catalog data.
      continue
    fi
    if [[ "$FOCUSED_MIGRATION_TARGET" == "816" ]] \
      && (((10#$prefix > 494 && 10#$prefix < 532) || (10#$prefix > 532 && 10#$prefix < 816))); then
      # Public minigame matching uses the multiplayer schema from 494 and the
      # Blackjack guard patch at 532; intervening catalogue migrations are unrelated.
      continue
    fi
    if [[ ("$FOCUSED_MIGRATION_TARGET" == "817" || "$FOCUSED_MIGRATION_TARGET" == "821" || "$FOCUSED_MIGRATION_TARGET" == "822" || "$FOCUSED_MIGRATION_TARGET" == "823" || "$FOCUSED_MIGRATION_TARGET" == "824" || "$FOCUSED_MIGRATION_TARGET" == "825" || "$FOCUSED_MIGRATION_TARGET" == "827") ]] \
      && ((10#$prefix >= 774 && 10#$prefix < 817)); then
      case "$prefix" in
        774|775|779|799|800|801|802|803|804|805|806|807|808|809|810|812|813|814|815|816)
          continue
          ;;
      esac
    fi
    if [[ "$FOCUSED_MIGRATION_TARGET" == "858" || "$FOCUSED_MIGRATION_TARGET" == "859" ]] \
      && ((10#$prefix >= 774 && 10#$prefix < 817)); then
      case "$prefix" in
        774|775|779|780|799|800|801|802|803|804|805|806|807|808|809|810|812|813|814|815|816)
          continue
          ;;
      esac
    fi
    if [[ "$FOCUSED_MIGRATION_TARGET" == "845" || "$FOCUSED_MIGRATION_TARGET" == "846" ]] \
      && ((10#$prefix >= 774 && 10#$prefix < 817)); then
      case "$prefix" in
        774|775|779|799|800|801|802|803|804|805|806|807|808|809|810|812|813|814|815|816)
          continue
          ;;
      esac
    fi
    if [[ ("$FOCUSED_MIGRATION_TARGET" == "830" || "$FOCUSED_MIGRATION_TARGET" == "831" || "$FOCUSED_MIGRATION_TARGET" == "832" || "$FOCUSED_MIGRATION_TARGET" == "833" || "$FOCUSED_MIGRATION_TARGET" == "834" || "$FOCUSED_MIGRATION_TARGET" == "835" || "$FOCUSED_MIGRATION_TARGET" == "836" || "$FOCUSED_MIGRATION_TARGET" == "837" || "$FOCUSED_MIGRATION_TARGET" == "838" || "$FOCUSED_MIGRATION_TARGET" == "839" || "$FOCUSED_MIGRATION_TARGET" == "840" || "$FOCUSED_MIGRATION_TARGET" == "841" || "$FOCUSED_MIGRATION_TARGET" == "856") ]] \
      && ((10#$prefix >= 774 && 10#$prefix < 817)); then
      case "$prefix" in
        774|775|779|799|800|801|802|803|804|805|806|807|808|809|810|812|813|814|815|816)
          continue
          ;;
      esac
    fi
    if [[ ("$FOCUSED_MIGRATION_TARGET" == "830" || "$FOCUSED_MIGRATION_TARGET" == "831" || "$FOCUSED_MIGRATION_TARGET" == "832" || "$FOCUSED_MIGRATION_TARGET" == "833" || "$FOCUSED_MIGRATION_TARGET" == "834" || "$FOCUSED_MIGRATION_TARGET" == "835" || "$FOCUSED_MIGRATION_TARGET" == "836" || "$FOCUSED_MIGRATION_TARGET" == "837" || "$FOCUSED_MIGRATION_TARGET" == "838" || "$FOCUSED_MIGRATION_TARGET" == "839" || "$FOCUSED_MIGRATION_TARGET" == "840" || "$FOCUSED_MIGRATION_TARGET" == "841" || "$FOCUSED_MIGRATION_TARGET" == "842" || "$FOCUSED_MIGRATION_TARGET" == "849" || "$FOCUSED_MIGRATION_TARGET" == "852" || "$FOCUSED_MIGRATION_TARGET" == "856" || "$FOCUSED_MIGRATION_TARGET" == "858" || "$FOCUSED_MIGRATION_TARGET" == "859") && "$prefix" == "519" ]]; then
      # Random rarity-review seed data is unrelated to the cosmetic-shop schema.
      continue
    fi
    if [[ ("$FOCUSED_MIGRATION_TARGET" == "830" || "$FOCUSED_MIGRATION_TARGET" == "831" || "$FOCUSED_MIGRATION_TARGET" == "832" || "$FOCUSED_MIGRATION_TARGET" == "833" || "$FOCUSED_MIGRATION_TARGET" == "834" || "$FOCUSED_MIGRATION_TARGET" == "835" || "$FOCUSED_MIGRATION_TARGET" == "836" || "$FOCUSED_MIGRATION_TARGET" == "837" || "$FOCUSED_MIGRATION_TARGET" == "838" || "$FOCUSED_MIGRATION_TARGET" == "839" || "$FOCUSED_MIGRATION_TARGET" == "840" || "$FOCUSED_MIGRATION_TARGET" == "852" || "$FOCUSED_MIGRATION_TARGET" == "856" || "$FOCUSED_MIGRATION_TARGET" == "858" || "$FOCUSED_MIGRATION_TARGET" == "859") && "$prefix" == "702" ]]; then
      psql "${ARGS[@]}" -q -f "$ROOT/tests/local_fakimal_ability_migration_fixture.sql"
      psql "${ARGS[@]}" -q -f "$ROOT/tests/local_fakimal_caos_fixture.sql"
    fi
    if [[ ("$FOCUSED_MIGRATION_TARGET" == "825" || "$FOCUSED_MIGRATION_TARGET" == "826") ]] \
      && ((10#$prefix > 583 && 10#$prefix < FOCUSED_MIGRATION_TARGET)); then
      # These focused checks only depend on schema present by migration 583;
      # later migrations are unrelated and carry separate fixture requirements.
      continue
    fi
    if [[ "$FOCUSED_MIGRATION_TARGET" == "841" ]] \
      && { ((10#$prefix > 583 && 10#$prefix < 826)) || ((10#$prefix > 826 && 10#$prefix < 841)); }; then
      # Keep the existing Animal Art Quiz batch-recovery migration and skip unrelated later history.
      continue
    fi
    if [[ "$FOCUSED_MIGRATION_TARGET" == "842" || "$FOCUSED_MIGRATION_TARGET" == "848" || "$FOCUSED_MIGRATION_TARGET" == "853" ]] \
      && ((10#$prefix > 583 && 10#$prefix < 842)); then
      # The card showcase uses account, card, cosmetic, and currency primitives
      # already established by migration 583; later features are unrelated.
      continue
    fi
    if [[ "$FOCUSED_MIGRATION_TARGET" == "848" ]] \
      && ((10#$prefix > 842 && 10#$prefix < 848)); then
      # The showcase artwork fix depends on the original showcase migration,
      # but not on unrelated migrations added afterward.
      continue
    fi
    if [[ "$FOCUSED_MIGRATION_TARGET" == "853" ]] \
      && ((10#$prefix > 842 && 10#$prefix < 853)); then
      # The owner-art fix only depends on the original card showcase schema.
      continue
    fi
    if [[ "$FOCUSED_MIGRATION_TARGET" == "849" ]] \
      && ((10#$prefix > 583 && 10#$prefix < 849)); then
      # Spinner rewards and their eligibility pool are established by migration 583;
      # later migrations contain unrelated reward logic and fragile one-off fixtures.
      continue
    fi
    if [[ "$FOCUSED_MIGRATION_TARGET" == "804" ]] && ((10#$prefix > 50 && 10#$prefix < 804)); then
      # The Bible reward claim depends on the base economy and Bible schema;
      # skip unrelated later migrations that can fail on their own fixtures.
      continue
    fi
    if [[ "$FOCUSED_MIGRATION_TARGET" == "804" && "$prefix" == "804" ]]; then
      psql "${ARGS[@]}" -q <<'SQL'
create function public.bf_user_reward_bonus_active(p_uid uuid,p_at timestamptz)
returns boolean language sql stable set search_path=pg_catalog,pg_temp
as $$ select coalesce(current_setting('test.double_reward',true)='true',false) $$;
SQL
    fi
    if [[ ("$FOCUSED_MIGRATION_TARGET" == "659" || "$FOCUSED_MIGRATION_TARGET" == "660" || "$FOCUSED_MIGRATION_TARGET" == "661" || "$FOCUSED_MIGRATION_TARGET" == "664" || "$FOCUSED_MIGRATION_TARGET" == "665") && "$prefix" == "519" ]]; then
      # The reroll test does not need the randomized rarity-review fixtures.
      continue
    fi
    if [[ "$FOCUSED_MIGRATION_TARGET" == "652" && "$prefix" == "519" ]]; then
      # The cadence test only needs the Roguelite function definitions.
      continue
    fi
    if [[ "$FOCUSED_MIGRATION_TARGET" == "605" && "$prefix" == "519" ]]; then
      # Crate variant receipt tests do not depend on randomized rarity-review data.
      continue
    fi
    if [[ "$FOCUSED_MIGRATION_TARGET" == "692" && "$prefix" == "519" ]]; then
      # The forfeiture test does not need the randomized rarity-review fixtures.
      continue
    fi
    if [[ "$FOCUSED_MIGRATION_TARGET" == "663" && "$prefix" == "519" ]]; then
      # The quiet-return test does not need randomized catalog-review fixtures.
      continue
    fi
    if [[ "$FOCUSED_MIGRATION_TARGET" == "697" && "$prefix" == "519" ]]; then
      # The shield-unit and Complex reward tests do not depend on rarity review.
      continue
    fi
    if [[ ("$FOCUSED_MIGRATION_TARGET" == "733" || "$FOCUSED_MIGRATION_TARGET" == "735") && "$prefix" == "519" ]]; then
      # The Lowest Wins sweep test does not depend on rarity-review fixtures.
      continue
    fi
    if [[ ("$FOCUSED_MIGRATION_TARGET" == "756" || "$FOCUSED_MIGRATION_TARGET" == "757" || "$FOCUSED_MIGRATION_TARGET" == "758") && "$prefix" == "519" ]]; then
      # The card frame preference test does not depend on randomized rarity-review fixtures.
      continue
    fi
    if [[ ("$FOCUSED_MIGRATION_TARGET" == "805" || "$FOCUSED_MIGRATION_TARGET" == "806" || "$FOCUSED_MIGRATION_TARGET" == "807" || "$FOCUSED_MIGRATION_TARGET" == "808" || "$FOCUSED_MIGRATION_TARGET" == "809" || "$FOCUSED_MIGRATION_TARGET" == "810" || "$FOCUSED_MIGRATION_TARGET" == "811" || "$FOCUSED_MIGRATION_TARGET" == "812" || "$FOCUSED_MIGRATION_TARGET" == "813" || "$FOCUSED_MIGRATION_TARGET" == "814" || "$FOCUSED_MIGRATION_TARGET" == "815" || "$FOCUSED_MIGRATION_TARGET" == "817" || "$FOCUSED_MIGRATION_TARGET" == "819" || "$FOCUSED_MIGRATION_TARGET" == "820" || "$FOCUSED_MIGRATION_TARGET" == "821" || "$FOCUSED_MIGRATION_TARGET" == "822" || "$FOCUSED_MIGRATION_TARGET" == "823" || "$FOCUSED_MIGRATION_TARGET" == "824" || "$FOCUSED_MIGRATION_TARGET" == "825" || "$FOCUSED_MIGRATION_TARGET" == "827") && "$prefix" == "519" ]]; then
      # Rogue Run pricing and pack-reveal checks do not depend on rarity-review fixtures.
      continue
    fi
    if [[ ("$FOCUSED_MIGRATION_TARGET" == "845" || "$FOCUSED_MIGRATION_TARGET" == "846") && "$prefix" == "519" ]]; then
      # The unowned Fakimal pack test does not depend on randomized rarity-review fixtures.
      continue
    fi
    if [[ ("$FOCUSED_MIGRATION_TARGET" == "805" || "$FOCUSED_MIGRATION_TARGET" == "806" || "$FOCUSED_MIGRATION_TARGET" == "807" || "$FOCUSED_MIGRATION_TARGET" == "808" || "$FOCUSED_MIGRATION_TARGET" == "809" || "$FOCUSED_MIGRATION_TARGET" == "810" || "$FOCUSED_MIGRATION_TARGET" == "811" || "$FOCUSED_MIGRATION_TARGET" == "812" || "$FOCUSED_MIGRATION_TARGET" == "813" || "$FOCUSED_MIGRATION_TARGET" == "814" || "$FOCUSED_MIGRATION_TARGET" == "815") ]] && ((10#$prefix >= 774 && 10#$prefix < 805 && 10#$prefix != 777)); then
      # Preserve Rogue Run migration 777; later migrations do not alter its action pricing.
      continue
    fi
    if [[ ("$FOCUSED_MIGRATION_TARGET" == "716" || "$FOCUSED_MIGRATION_TARGET" == "717" || "$FOCUSED_MIGRATION_TARGET" == "719" || "$FOCUSED_MIGRATION_TARGET" == "720" || "$FOCUSED_MIGRATION_TARGET" == "721") && "$prefix" == "519" ]]; then
      # Multiplayer reward tests do not need randomized catalog review fixtures.
      continue
    fi
    if [[ ("$FOCUSED_MIGRATION_TARGET" == "699" || "$FOCUSED_MIGRATION_TARGET" == "700" || "$FOCUSED_MIGRATION_TARGET" == "701" || "$FOCUSED_MIGRATION_TARGET" == "702" || "$FOCUSED_MIGRATION_TARGET" == "703" || "$FOCUSED_MIGRATION_TARGET" == "704" || "$FOCUSED_MIGRATION_TARGET" == "705" || "$FOCUSED_MIGRATION_TARGET" == "706" || "$FOCUSED_MIGRATION_TARGET" == "707") && "$prefix" == "519" ]]; then
      # These focused tests do not depend on randomized catalog rarity review.
      continue
    fi
    if [[ ("$FOCUSED_MIGRATION_TARGET" == "670" || "$FOCUSED_MIGRATION_TARGET" == "671" || "$FOCUSED_MIGRATION_TARGET" == "672" || "$FOCUSED_MIGRATION_TARGET" == "673" || "$FOCUSED_MIGRATION_TARGET" == "744" || "$FOCUSED_MIGRATION_TARGET" == "745" || "$FOCUSED_MIGRATION_TARGET" == "746" || "$FOCUSED_MIGRATION_TARGET" == "747" || "$FOCUSED_MIGRATION_TARGET" == "748" || "$FOCUSED_MIGRATION_TARGET" == "749") && "$prefix" == "519" ]]; then
      # These focused Roguelite tests use their own small illustrated fixtures.
      continue
    fi
    if [[ ("$FOCUSED_MIGRATION_TARGET" == "725" || "$FOCUSED_MIGRATION_TARGET" == "726") && "$prefix" == "519" ]]; then
      # These Roguelite reward tests do not depend on randomized catalog review.
      continue
    fi
    if [[ ("$FOCUSED_MIGRATION_TARGET" == "727" || "$FOCUSED_MIGRATION_TARGET" == "728" || "$FOCUSED_MIGRATION_TARGET" == "729") && "$prefix" == "519" ]]; then
      # Focused opponent reward tests do not depend on randomized catalog review.
      continue
    fi
    if [[ ("$FOCUSED_MIGRATION_TARGET" == "528" || "$FOCUSED_MIGRATION_TARGET" == "530" || "$FOCUSED_MIGRATION_TARGET" == "531" || "$FOCUSED_MIGRATION_TARGET" == "541" || "$FOCUSED_MIGRATION_TARGET" == "568" || "$FOCUSED_MIGRATION_TARGET" == "569" || "$FOCUSED_MIGRATION_TARGET" == "570" || "$FOCUSED_MIGRATION_TARGET" == "575" || "$FOCUSED_MIGRATION_TARGET" == "584" || "$FOCUSED_MIGRATION_TARGET" == "585" || "$FOCUSED_MIGRATION_TARGET" == "586" || "$FOCUSED_MIGRATION_TARGET" == "587" || "$FOCUSED_MIGRATION_TARGET" == "588" || "$FOCUSED_MIGRATION_TARGET" == "589" || "$FOCUSED_MIGRATION_TARGET" == "590" || "$FOCUSED_MIGRATION_TARGET" == "620" || "$FOCUSED_MIGRATION_TARGET" == "621" || "$FOCUSED_MIGRATION_TARGET" == "622" || "$FOCUSED_MIGRATION_TARGET" == "624" || "$FOCUSED_MIGRATION_TARGET" == "625" || "$FOCUSED_MIGRATION_TARGET" == "626" || "$FOCUSED_MIGRATION_TARGET" == "627" || "$FOCUSED_MIGRATION_TARGET" == "628" || "$FOCUSED_MIGRATION_TARGET" == "629" || "$FOCUSED_MIGRATION_TARGET" == "630" || "$FOCUSED_MIGRATION_TARGET" == "631" || "$FOCUSED_MIGRATION_TARGET" == "632" || "$FOCUSED_MIGRATION_TARGET" == "633" || "$FOCUSED_MIGRATION_TARGET" == "634" || "$FOCUSED_MIGRATION_TARGET" == "635" || "$FOCUSED_MIGRATION_TARGET" == "639" || "$FOCUSED_MIGRATION_TARGET" == "649" || "$FOCUSED_MIGRATION_TARGET" == "650" || "$FOCUSED_MIGRATION_TARGET" == "651" || "$FOCUSED_MIGRATION_TARGET" == "656" || "$FOCUSED_MIGRATION_TARGET" == "660" || "$FOCUSED_MIGRATION_TARGET" == "661" || "$FOCUSED_MIGRATION_TARGET" == "662" || "$FOCUSED_MIGRATION_TARGET" == "664" || "$FOCUSED_MIGRATION_TARGET" == "665" || "$FOCUSED_MIGRATION_TARGET" == "668" || "$FOCUSED_MIGRATION_TARGET" == "669" || "$FOCUSED_MIGRATION_TARGET" == "675" || "$FOCUSED_MIGRATION_TARGET" == "688" || "$FOCUSED_MIGRATION_TARGET" == "689" || "$FOCUSED_MIGRATION_TARGET" == "714" || "$FOCUSED_MIGRATION_TARGET" == "715" || "$FOCUSED_MIGRATION_TARGET" == "752" || "$FOCUSED_MIGRATION_TARGET" == "756" || "$FOCUSED_MIGRATION_TARGET" == "757") && "$prefix" == "519" ]]; then
      # The rarity-review migration requires randomly selected illustrated
      # catalog fixtures that this escrow test does not exercise.
      continue
    fi
    if [[ "$FOCUSED_MIGRATION_TARGET" == "690" && "$prefix" == "519" ]]; then
      # This ability-catalog test does not need randomized rarity-review fixtures.
      continue
    fi
    if [[ "$(basename "$file")" == "021_admin_cosmetic_support.sql" ]]; then continue; fi
    if [[ "$(basename "$file")" == "409_trophy_wars_ranger_duels.sql" ]]; then continue; fi
    if [[ ("$FOCUSED_MIGRATION_TARGET" == "731" || "$FOCUSED_MIGRATION_TARGET" == "732") && "$prefix" == "519" ]]; then
      psql "${ARGS[@]}" -q -f "$ROOT/tests/local_roguelite_rarity_review_fixture.sql"
    fi
    if [[ "$prefix" == "138" ]]; then
      psql "${ARGS[@]}" -q -v animals="$(node "$ROOT/../scripts/seed-catalog.mjs" --curated --json)" <<'SQL'
select public.bf_seed_animal_catalog(:'animals'::jsonb);
SQL
      psql "${ARGS[@]}" -q -f "$ROOT/tests/local_minigame_art_fixture.sql"
    fi
    if [[ ("$FOCUSED_MIGRATION_TARGET" == "659" || "$FOCUSED_MIGRATION_TARGET" == "660" || "$FOCUSED_MIGRATION_TARGET" == "661" || "$FOCUSED_MIGRATION_TARGET" == "748" || "$FOCUSED_MIGRATION_TARGET" == "749" || "$FOCUSED_MIGRATION_TARGET" == "805" || "$FOCUSED_MIGRATION_TARGET" == "806" || "$FOCUSED_MIGRATION_TARGET" == "807" || "$FOCUSED_MIGRATION_TARGET" == "808" || "$FOCUSED_MIGRATION_TARGET" == "809" || "$FOCUSED_MIGRATION_TARGET" == "810" || "$FOCUSED_MIGRATION_TARGET" == "811" || "$FOCUSED_MIGRATION_TARGET" == "812" || "$FOCUSED_MIGRATION_TARGET" == "813" || "$FOCUSED_MIGRATION_TARGET" == "814" || "$FOCUSED_MIGRATION_TARGET" == "815" || "$FOCUSED_MIGRATION_TARGET" == "817") && "$prefix" == "626" ]]; then
      psql "${ARGS[@]}" -q <<'SQL'
with fixtures as (
  insert into public.bf_animal_catalog(name,element,power,rarity,species,art_seed)
  select 'Roguelite reroll test Mythical fixture '||n,'Air',1+((n-1)%10),'mythical','bird',994000+n
  from generate_series(1,20) n
  on conflict do nothing
  returning id
)
insert into public.bf_shared_defaults(identity,image_path)
select 'animal:'||id::text,'test/roguelite-reroll-mythical-'||id::text||'.webp'
from fixtures
on conflict(identity) do update set image_path=excluded.image_path;
insert into public.bf_shared_defaults(identity,image_path)
select 'animal:'||id::text,'test/roguelite-reroll-mythical-'||id::text||'.webp'
from public.bf_animal_catalog
where name like 'Roguelite reroll test Mythical fixture %'
on conflict(identity) do update set image_path=excluded.image_path;
SQL
    fi
    if [[ ("$FOCUSED_MIGRATION_TARGET" == "731" || "$FOCUSED_MIGRATION_TARGET" == "732" || "$FOCUSED_MIGRATION_TARGET" == "733" || "$FOCUSED_MIGRATION_TARGET" == "750" || "$FOCUSED_MIGRATION_TARGET" == "751" || "$FOCUSED_MIGRATION_TARGET" == "752" || "$FOCUSED_MIGRATION_TARGET" == "756") && "$prefix" == "626" ]]; then
      psql "${ARGS[@]}" -q -f "$ROOT/tests/local_roguelite_avatar_art_fixture.sql"
    fi
    if [[ ("$FOCUSED_MIGRATION_TARGET" == "805" || "$FOCUSED_MIGRATION_TARGET" == "806" || "$FOCUSED_MIGRATION_TARGET" == "807" || "$FOCUSED_MIGRATION_TARGET" == "808" || "$FOCUSED_MIGRATION_TARGET" == "809" || "$FOCUSED_MIGRATION_TARGET" == "810" || "$FOCUSED_MIGRATION_TARGET" == "811" || "$FOCUSED_MIGRATION_TARGET" == "812" || "$FOCUSED_MIGRATION_TARGET" == "813" || "$FOCUSED_MIGRATION_TARGET" == "814" || "$FOCUSED_MIGRATION_TARGET" == "815" || "$FOCUSED_MIGRATION_TARGET" == "817") && "$prefix" == "626" ]]; then
      psql "${ARGS[@]}" -q -f "$ROOT/tests/local_roguelite_deck_art_fixture.sql"
    fi
    if [[ ("$FOCUSED_MIGRATION_TARGET" == "716" || "$FOCUSED_MIGRATION_TARGET" == "717") && "$prefix" == "626" ]]; then
      psql "${ARGS[@]}" -q <<'SQL'
with fixtures as (
  insert into public.bf_animal_catalog(name,element,power,rarity,species,art_seed)
  select 'Multiplayer reward Mythical portrait fixture '||n,'Air',1+((n-1)%10),'mythical','bird',992000+n
  from generate_series(1,20) n
  on conflict do nothing
  returning id
)
insert into public.bf_shared_defaults(identity,image_path)
select 'animal:'||id::text,'test/multiplayer-reward-mythical-'||id::text||'.webp'
from fixtures
on conflict(identity) do update set image_path=excluded.image_path;
insert into public.bf_shared_defaults(identity,image_path)
select 'animal:'||id::text,'test/multiplayer-reward-mythical-'||id::text||'.webp'
from public.bf_animal_catalog
where name like 'Multiplayer reward Mythical portrait fixture %'
on conflict(identity) do update set image_path=excluded.image_path;
SQL
    fi
    if [[ ("$FOCUSED_MIGRATION_TARGET" == "626" || "$FOCUSED_MIGRATION_TARGET" == "627" || "$FOCUSED_MIGRATION_TARGET" == "628" || "$FOCUSED_MIGRATION_TARGET" == "629" || "$FOCUSED_MIGRATION_TARGET" == "630" || "$FOCUSED_MIGRATION_TARGET" == "631" || "$FOCUSED_MIGRATION_TARGET" == "632" || "$FOCUSED_MIGRATION_TARGET" == "633" || "$FOCUSED_MIGRATION_TARGET" == "634" || "$FOCUSED_MIGRATION_TARGET" == "635" || "$FOCUSED_MIGRATION_TARGET" == "639" || "$FOCUSED_MIGRATION_TARGET" == "649" || "$FOCUSED_MIGRATION_TARGET" == "650" || "$FOCUSED_MIGRATION_TARGET" == "651" || "$FOCUSED_MIGRATION_TARGET" == "656" || "$FOCUSED_MIGRATION_TARGET" == "660" || "$FOCUSED_MIGRATION_TARGET" == "661" || "$FOCUSED_MIGRATION_TARGET" == "662" || "$FOCUSED_MIGRATION_TARGET" == "663" || "$FOCUSED_MIGRATION_TARGET" == "664" || "$FOCUSED_MIGRATION_TARGET" == "665" || "$FOCUSED_MIGRATION_TARGET" == "668" || "$FOCUSED_MIGRATION_TARGET" == "669" || "$FOCUSED_MIGRATION_TARGET" == "670" || "$FOCUSED_MIGRATION_TARGET" == "671" || "$FOCUSED_MIGRATION_TARGET" == "672" || "$FOCUSED_MIGRATION_TARGET" == "673" || "$FOCUSED_MIGRATION_TARGET" == "675" || "$FOCUSED_MIGRATION_TARGET" == "676" || "$FOCUSED_MIGRATION_TARGET" == "677" || "$FOCUSED_MIGRATION_TARGET" == "678" || "$FOCUSED_MIGRATION_TARGET" == "679" || "$FOCUSED_MIGRATION_TARGET" == "680" || "$FOCUSED_MIGRATION_TARGET" == "681" || "$FOCUSED_MIGRATION_TARGET" == "682" || "$FOCUSED_MIGRATION_TARGET" == "688" || "$FOCUSED_MIGRATION_TARGET" == "689" || "$FOCUSED_MIGRATION_TARGET" == "690" || "$FOCUSED_MIGRATION_TARGET" == "691" || "$FOCUSED_MIGRATION_TARGET" == "692" || "$FOCUSED_MIGRATION_TARGET" == "697" || "$FOCUSED_MIGRATION_TARGET" == "707" || "$FOCUSED_MIGRATION_TARGET" == "714" || "$FOCUSED_MIGRATION_TARGET" == "715" || "$FOCUSED_MIGRATION_TARGET" == "719" || "$FOCUSED_MIGRATION_TARGET" == "720" || "$FOCUSED_MIGRATION_TARGET" == "721" || "$FOCUSED_MIGRATION_TARGET" == "722" || "$FOCUSED_MIGRATION_TARGET" == "725" || "$FOCUSED_MIGRATION_TARGET" == "726" || "$FOCUSED_MIGRATION_TARGET" == "727" || "$FOCUSED_MIGRATION_TARGET" == "728" || "$FOCUSED_MIGRATION_TARGET" == "729" || "$FOCUSED_MIGRATION_TARGET" == "744" || "$FOCUSED_MIGRATION_TARGET" == "745" || "$FOCUSED_MIGRATION_TARGET" == "746" || "$FOCUSED_MIGRATION_TARGET" == "747" || "$FOCUSED_MIGRATION_TARGET" == "756" || "$FOCUSED_MIGRATION_TARGET" == "757" || "$FOCUSED_MIGRATION_TARGET" == "758") && "$prefix" == "626" ]]; then
      psql "${ARGS[@]}" -q <<'SQL'
with fixtures as (
  insert into public.bf_animal_catalog(name,element,power,rarity,species,art_seed)
  select 'Roguelite visual Mythical fixture '||n,'Air',1+((n-1)%10),'mythical','bird',993000+n
  from generate_series(1,20) n
  on conflict do nothing
  returning id,name
)
insert into public.bf_shared_defaults(identity,image_path)
select 'animal:'||id::text,'test/roguelite-mythical-'||id::text||'.webp'
from fixtures
on conflict(identity) do update set image_path=excluded.image_path;
insert into public.bf_shared_defaults(identity,image_path)
select 'animal:'||id::text,'test/roguelite-mythical-'||id::text||'.webp'
from public.bf_animal_catalog
where name like 'Roguelite visual Mythical fixture %'
on conflict(identity) do update set image_path=excluded.image_path;
SQL
    fi
    if [[ "$FOCUSED_MIGRATION_TARGET" == "803" && "$prefix" == "626" ]]; then
      psql "${ARGS[@]}" -q <<'SQL'
with fixtures as (
  insert into public.bf_animal_catalog(name,element,power,rarity,species,art_seed)
  select 'Bible reward Mythical portrait fixture '||n,'Air',1+((n-1)%10),'mythical','bird',983000+n
  from generate_series(1,20) n
  on conflict do nothing
  returning id
)
insert into public.bf_shared_defaults(identity,image_path)
select 'animal:'||id::text,'test/bible-reward-mythical-'||id::text||'.webp'
from fixtures
on conflict(identity) do update set image_path=excluded.image_path;
insert into public.bf_shared_defaults(identity,image_path)
select 'animal:'||id::text,'test/bible-reward-mythical-'||id::text||'.webp'
from public.bf_animal_catalog
where name like 'Bible reward Mythical portrait fixture %'
on conflict(identity) do update set image_path=excluded.image_path;
SQL
    fi
    if [[ "$FOCUSED_MIGRATION_TARGET" == "735" && "$prefix" == "626" ]]; then
      psql "${ARGS[@]}" -q <<'SQL'
with fixtures as (
  insert into public.bf_animal_catalog(name,element,power,rarity,species,art_seed)
  select 'Roguelite visual Mythical fixture '||n,'Air',1+((n-1)%10),'mythical','bird',993000+n
  from generate_series(1,20) n
  on conflict do nothing
  returning id
)
insert into public.bf_shared_defaults(identity,image_path)
select 'animal:'||id::text,'test/roguelite-mythical-'||id::text||'.webp'
from fixtures
on conflict(identity) do update set image_path=excluded.image_path;
insert into public.bf_shared_defaults(identity,image_path)
select 'animal:'||id::text,'test/roguelite-mythical-'||id::text||'.webp'
from public.bf_animal_catalog
where name like 'Roguelite visual Mythical fixture %'
on conflict(identity) do update set image_path=excluded.image_path;
SQL
    fi
    if [[ ("$FOCUSED_MIGRATION_TARGET" == "690" || "$FOCUSED_MIGRATION_TARGET" == "691") && "$prefix" == "626" ]]; then
      psql "${ARGS[@]}" -q <<'SQL'
with fixtures as (
  insert into public.bf_animal_catalog(name,element,power,rarity,species,art_seed)
  select 'Roguelite visual Mythical fixture '||n,'Air',1+((n-1)%10),'mythical','bird',993000+n
  from generate_series(1,20) n
  on conflict do nothing
  returning id
)
insert into public.bf_shared_defaults(identity,image_path)
select 'animal:'||id::text,'test/roguelite-mythical-'||id::text||'.webp'
from fixtures
on conflict(identity) do update set image_path=excluded.image_path;
insert into public.bf_shared_defaults(identity,image_path)
select 'animal:'||id::text,'test/roguelite-mythical-'||id::text||'.webp'
from public.bf_animal_catalog
where name like 'Roguelite visual Mythical fixture %'
on conflict(identity) do update set image_path=excluded.image_path;
SQL
    fi
    if [[ ("$FOCUSED_MIGRATION_TARGET" == "699" || "$FOCUSED_MIGRATION_TARGET" == "700" || "$FOCUSED_MIGRATION_TARGET" == "701" || "$FOCUSED_MIGRATION_TARGET" == "702" || "$FOCUSED_MIGRATION_TARGET" == "703" || "$FOCUSED_MIGRATION_TARGET" == "704" || "$FOCUSED_MIGRATION_TARGET" == "705" || "$FOCUSED_MIGRATION_TARGET" == "706" || "$FOCUSED_MIGRATION_TARGET" == "756") && "$prefix" == "626" ]]; then
      psql "${ARGS[@]}" -q <<'SQL'
with fixtures as (
  insert into public.bf_animal_catalog(name,element,power,rarity,species,art_seed)
  select 'Custom grading Mythical portrait fixture '||n,'Air',1+((n-1)%10),'mythical','bird',991000+n
  from generate_series(1,20) n
  on conflict do nothing
  returning id
)
insert into public.bf_shared_defaults(identity,image_path)
select 'animal:'||id::text,'test/custom-grading-mythical-'||id::text||'.webp'
from fixtures
on conflict(identity) do update set image_path=excluded.image_path;
insert into public.bf_shared_defaults(identity,image_path)
select 'animal:'||id::text,'test/custom-grading-mythical-'||id::text||'.webp'
from public.bf_animal_catalog
where name like 'Custom grading Mythical portrait fixture %'
on conflict(identity) do update set image_path=excluded.image_path;
SQL
    fi
    if [[ "$prefix" == "207" ]]; then
      psql "${ARGS[@]}" -q <<'SQL'
insert into auth.users(id,email,raw_user_meta_data)
values('10e10000-0000-0000-0000-000000000001','pit-owner@game.test','{"username":"Joel Crespo"}')
on conflict(id) do nothing;
SQL
    fi
    if [[ "$prefix" == "265" ]]; then
      psql "${ARGS[@]}" -q <<'SQL'
update public.bf_announcements
set update_number=5, body='Regular hourly and daily claims now award 100 coins each.'
where title='Connect Four difficulty modes';
SQL
    fi
    if [[ "$FOCUSED_MIGRATION_TARGET" == "670" && "$prefix" == "670" ]]; then
      psql "${ARGS[@]}" -q -f "$ROOT/tests/local_roguelite_deck_art_fixture.sql"
      psql "${ARGS[@]}" -q <<'SQL'
do $seed$
declare
  v_user uuid:='bfa60000-0000-0000-0000-000000000670';
begin
  insert into auth.users(id,email,raw_user_meta_data)
  values(v_user,'phoenix-cleanup@game.test','{"username":"PhoenixCleanupQA"}');
  perform set_config('request.jwt.claim.sub',v_user::text,true);
  perform set_config('bf.golden_roll_suppressed','on',true);
  perform public.initialize_profile();
  insert into public.bf_complex_roguelite_runs(user_id,phoenix_retry_pending)
  values(v_user,true);
end
$seed$;
SQL
    fi
    if [[ ("$FOCUSED_MIGRATION_TARGET" == "845" || "$FOCUSED_MIGRATION_TARGET" == "846") && "$prefix" == "702" ]]; then
      psql "${ARGS[@]}" -q -f "$ROOT/tests/local_fakimal_ability_migration_fixture.sql"
      psql "${ARGS[@]}" -q -f "$ROOT/tests/local_fakimal_caos_fixture.sql"
    fi
    if [[ ("$FOCUSED_MIGRATION_TARGET" == "716" || "$FOCUSED_MIGRATION_TARGET" == "720" || "$FOCUSED_MIGRATION_TARGET" == "721" || "$FOCUSED_MIGRATION_TARGET" == "731" || "$FOCUSED_MIGRATION_TARGET" == "732" || "$FOCUSED_MIGRATION_TARGET" == "733" || "$FOCUSED_MIGRATION_TARGET" == "735" || "$FOCUSED_MIGRATION_TARGET" == "744" || "$FOCUSED_MIGRATION_TARGET" == "745" || "$FOCUSED_MIGRATION_TARGET" == "746") && "$prefix" == "702" ]]; then
      psql "${ARGS[@]}" -q <<'SQL'
insert into auth.users(id,email,raw_user_meta_data)
values('70200000-0000-0000-0000-000000000001','fakimal-unique-abilities@game.test','{"username":"Fakimal Ability Test"}')
on conflict(id) do nothing;
select set_config('request.jwt.claim.sub','70200000-0000-0000-0000-000000000001',false);
insert into public.bf_fakimal_catalog(name,element,power,rarity,complex_ability_id,created_by,create_request)
values
  ('Isciago','Earth',4,'common','freeze','70200000-0000-0000-0000-000000000001',gen_random_uuid()),
  ('Krenshaw','Air',4,'common','heavy','70200000-0000-0000-0000-000000000001',gen_random_uuid()),
  ('Abyssmalrus','Water',4,'common','soar','70200000-0000-0000-0000-000000000001',gen_random_uuid()),
  ('Magctopus','Earth',4,'common','consumer','70200000-0000-0000-0000-000000000001',gen_random_uuid()),
  ('Aethyrdrift','Air',4,'common','massive','70200000-0000-0000-0000-000000000001',gen_random_uuid()),
  ('Zephyrax','Air',4,'common','hoard','70200000-0000-0000-0000-000000000001',gen_random_uuid()),
  ('Tentaviathan','Water',4,'common','sprayer','70200000-0000-0000-0000-000000000001',gen_random_uuid()),
  ('Phasmos','Earth',4,'common','grouper','70200000-0000-0000-0000-000000000001',gen_random_uuid()),
  ('Bootemis','Earth',4,'common','brooder','70200000-0000-0000-0000-000000000001',gen_random_uuid()),
  ('Aurex','Air',4,'common','crusher','70200000-0000-0000-0000-000000000001',gen_random_uuid()),
  ('Lunarch','Earth',4,'common','mimicry','70200000-0000-0000-0000-000000000001',gen_random_uuid()),
  ('K''ameos','Water',4,'common','autotomy','70200000-0000-0000-0000-000000000001',gen_random_uuid()),
  ('Maskolo','Earth',4,'common','devour','70200000-0000-0000-0000-000000000001',gen_random_uuid()),
  ('Neon Gulper','Water',4,'common','nullified','70200000-0000-0000-0000-000000000001',gen_random_uuid()),
  ('Owlyniun','Air',4,'common','pack_leader','70200000-0000-0000-0000-000000000001',gen_random_uuid());
insert into public.cards(owner_id,name,element,power,category,rarity,copies,discovery_identity)
select '70200000-0000-0000-0000-000000000001',f.name,f.element,f.power,'Fakimal',f.rarity,1,'fakimal-ability-test:'||f.id::text
from public.bf_fakimal_catalog f
where f.created_by='70200000-0000-0000-0000-000000000001';
SQL
    fi
    if [[ ("$FOCUSED_MIGRATION_TARGET" == "702" || "$FOCUSED_MIGRATION_TARGET" == "703" || "$FOCUSED_MIGRATION_TARGET" == "704" || "$FOCUSED_MIGRATION_TARGET" == "705" || "$FOCUSED_MIGRATION_TARGET" == "706" || "$FOCUSED_MIGRATION_TARGET" == "707" || "$FOCUSED_MIGRATION_TARGET" == "714" || "$FOCUSED_MIGRATION_TARGET" == "715" || "$FOCUSED_MIGRATION_TARGET" == "717" || "$FOCUSED_MIGRATION_TARGET" == "719" || "$FOCUSED_MIGRATION_TARGET" == "722" || "$FOCUSED_MIGRATION_TARGET" == "725" || "$FOCUSED_MIGRATION_TARGET" == "726" || "$FOCUSED_MIGRATION_TARGET" == "727" || "$FOCUSED_MIGRATION_TARGET" == "728" || "$FOCUSED_MIGRATION_TARGET" == "729" || "$FOCUSED_MIGRATION_TARGET" == "747" || "$FOCUSED_MIGRATION_TARGET" == "748" || "$FOCUSED_MIGRATION_TARGET" == "749" || "$FOCUSED_MIGRATION_TARGET" == "750" || "$FOCUSED_MIGRATION_TARGET" == "751" || "$FOCUSED_MIGRATION_TARGET" == "752" || "$FOCUSED_MIGRATION_TARGET" == "756" || "$FOCUSED_MIGRATION_TARGET" == "757" || "$FOCUSED_MIGRATION_TARGET" == "758" || "$FOCUSED_MIGRATION_TARGET" == "803" || "$FOCUSED_MIGRATION_TARGET" == "805" || "$FOCUSED_MIGRATION_TARGET" == "806" || "$FOCUSED_MIGRATION_TARGET" == "807" || "$FOCUSED_MIGRATION_TARGET" == "808" || "$FOCUSED_MIGRATION_TARGET" == "809" || "$FOCUSED_MIGRATION_TARGET" == "810" || "$FOCUSED_MIGRATION_TARGET" == "811" || "$FOCUSED_MIGRATION_TARGET" == "812" || "$FOCUSED_MIGRATION_TARGET" == "813" || "$FOCUSED_MIGRATION_TARGET" == "814" || "$FOCUSED_MIGRATION_TARGET" == "815" || "$FOCUSED_MIGRATION_TARGET" == "817" || "$FOCUSED_MIGRATION_TARGET" == "821" || "$FOCUSED_MIGRATION_TARGET" == "822" || "$FOCUSED_MIGRATION_TARGET" == "823" || "$FOCUSED_MIGRATION_TARGET" == "824" || "$FOCUSED_MIGRATION_TARGET" == "825" || "$FOCUSED_MIGRATION_TARGET" == "827") && "$prefix" == "702" ]]; then
      psql "${ARGS[@]}" -q <<'SQL'
insert into auth.users(id,email,raw_user_meta_data)
values('70200000-0000-0000-0000-000000000001','fakimal-unique-abilities@game.test','{"username":"Fakimal Ability Test"}')
on conflict(id) do nothing;
select set_config('request.jwt.claim.sub','70200000-0000-0000-0000-000000000001',false);
insert into public.bf_fakimal_catalog(name,element,power,rarity,complex_ability_id,created_by,create_request)
values
  ('Isciago','Earth',4,'common','freeze','70200000-0000-0000-0000-000000000001',gen_random_uuid()),
  ('Krenshaw','Air',4,'common','heavy','70200000-0000-0000-0000-000000000001',gen_random_uuid()),
  ('Abyssmalrus','Water',4,'common','soar','70200000-0000-0000-0000-000000000001',gen_random_uuid()),
  ('Magctopus','Earth',4,'common','consumer','70200000-0000-0000-0000-000000000001',gen_random_uuid()),
  ('Aethyrdrift','Air',4,'common','massive','70200000-0000-0000-0000-000000000001',gen_random_uuid()),
  ('Zephyrax','Air',4,'common','hoard','70200000-0000-0000-0000-000000000001',gen_random_uuid()),
  ('Tentaviathan','Water',4,'common','sprayer','70200000-0000-0000-0000-000000000001',gen_random_uuid()),
  ('Phasmos','Earth',4,'common','grouper','70200000-0000-0000-0000-000000000001',gen_random_uuid()),
  ('Bootemis','Earth',4,'common','brooder','70200000-0000-0000-0000-000000000001',gen_random_uuid()),
  ('Aurex','Air',4,'common','crusher','70200000-0000-0000-0000-000000000001',gen_random_uuid()),
  ('Lunarch','Earth',4,'common','mimicry','70200000-0000-0000-0000-000000000001',gen_random_uuid()),
  ('K''ameos','Water',4,'common','autotomy','70200000-0000-0000-0000-000000000001',gen_random_uuid()),
  ('Maskolo','Earth',4,'common','devour','70200000-0000-0000-0000-000000000001',gen_random_uuid()),
  ('Neon Gulper','Water',4,'common','nullified','70200000-0000-0000-0000-000000000001',gen_random_uuid()),
  ('Owlyniun','Air',4,'common','pack_leader','70200000-0000-0000-0000-000000000001',gen_random_uuid());
insert into public.cards(owner_id,name,element,power,category,rarity,copies,discovery_identity)
select '70200000-0000-0000-0000-000000000001',f.name,f.element,f.power,'Fakimal',f.rarity,1,'fakimal-ability-test:'||f.id::text
from public.bf_fakimal_catalog f
where f.created_by='70200000-0000-0000-0000-000000000001';
SQL
    fi
    if [[ ("$FOCUSED_MIGRATION_TARGET" == "732" || "$FOCUSED_MIGRATION_TARGET" == "733") && "$prefix" == "732" ]]; then
      psql "${ARGS[@]}" -q -f "$ROOT/tests/local_roguelite_deck_art_fixture.sql"
      psql "${ARGS[@]}" -q -f "$ROOT/tests/local_roguelite_wild_card_fixture.sql"
    fi
    if [[ ("$FOCUSED_MIGRATION_TARGET" == "806" || "$FOCUSED_MIGRATION_TARGET" == "807" || "$FOCUSED_MIGRATION_TARGET" == "808" || "$FOCUSED_MIGRATION_TARGET" == "809" || "$FOCUSED_MIGRATION_TARGET" == "810" || "$FOCUSED_MIGRATION_TARGET" == "811") && "$prefix" == "806" ]]; then
      psql "${ARGS[@]}" -q -f "$ROOT/tests/local_roguelite_mythic_pack_price_fixture.sql"
    fi
    if [[ ("$FOCUSED_MIGRATION_TARGET" == "808" || "$FOCUSED_MIGRATION_TARGET" == "809" || "$FOCUSED_MIGRATION_TARGET" == "810" || "$FOCUSED_MIGRATION_TARGET" == "811") && "$prefix" == "807" ]]; then
      psql "${ARGS[@]}" -q -f "$ROOT/tests/local_roguelite_relic_price_fixture.sql"
    fi
    if [[ ("$FOCUSED_MIGRATION_TARGET" == "817" || "$FOCUSED_MIGRATION_TARGET" == "821" || "$FOCUSED_MIGRATION_TARGET" == "822" || "$FOCUSED_MIGRATION_TARGET" == "823" || "$FOCUSED_MIGRATION_TARGET" == "824" || "$FOCUSED_MIGRATION_TARGET" == "827" || "$FOCUSED_MIGRATION_TARGET" == "858" || "$FOCUSED_MIGRATION_TARGET" == "859") && "$prefix" == "787" ]]; then
      # Migration 775 is skipped because the local storage.objects fixture lacks
      # Supabase's created_at column; retain its schema prerequisite for snapshots.
      psql "${ARGS[@]}" -q -c "alter table public.bf_card_variants add column if not exists art_uploaded_at timestamptz"
    fi
    if [[ ("$FOCUSED_MIGRATION_TARGET" == "845" || "$FOCUSED_MIGRATION_TARGET" == "846") && "$prefix" == "787" ]]; then
      psql "${ARGS[@]}" -q -c "alter table public.bf_card_variants add column if not exists art_uploaded_at timestamptz"
    fi
    if [[ ("$FOCUSED_MIGRATION_TARGET" == "830" || "$FOCUSED_MIGRATION_TARGET" == "831" || "$FOCUSED_MIGRATION_TARGET" == "832" || "$FOCUSED_MIGRATION_TARGET" == "833" || "$FOCUSED_MIGRATION_TARGET" == "834" || "$FOCUSED_MIGRATION_TARGET" == "835" || "$FOCUSED_MIGRATION_TARGET" == "836" || "$FOCUSED_MIGRATION_TARGET" == "837" || "$FOCUSED_MIGRATION_TARGET" == "838" || "$FOCUSED_MIGRATION_TARGET" == "839" || "$FOCUSED_MIGRATION_TARGET" == "840" || "$FOCUSED_MIGRATION_TARGET" == "856" || "$FOCUSED_MIGRATION_TARGET" == "858" || "$FOCUSED_MIGRATION_TARGET" == "859") && "$prefix" == "787" ]]; then
      psql "${ARGS[@]}" -q -c "alter table public.bf_card_variants add column if not exists art_uploaded_at timestamptz"
    fi
    if [[ ("$FOCUSED_MIGRATION_TARGET" == "821" || "$FOCUSED_MIGRATION_TARGET" == "822" || "$FOCUSED_MIGRATION_TARGET" == "823" || "$FOCUSED_MIGRATION_TARGET" == "824" || "$FOCUSED_MIGRATION_TARGET" == "827") && "$prefix" == "626" ]]; then
      # Rogue Run setup requires 100 illustrated bot portraits and 20 Mythical
      # boss portraits; seed disposable art before its catalog snapshot migration.
      psql "${ARGS[@]}" -q -f "$ROOT/tests/local_roguelite_deck_art_fixture.sql"
      psql "${ARGS[@]}" -q -f "$ROOT/tests/local_roguelite_deck_art_fixture.sql"
    fi
    if [[ ("$FOCUSED_MIGRATION_TARGET" == "845" || "$FOCUSED_MIGRATION_TARGET" == "846") && "$prefix" == "626" ]]; then
      # Keep the Rogue Run catalog snapshot migration's required portrait fixture local.
      psql "${ARGS[@]}" -q -f "$ROOT/tests/local_roguelite_deck_art_fixture.sql"
      psql "${ARGS[@]}" -q -f "$ROOT/tests/local_roguelite_deck_art_fixture.sql"
    fi
    if [[ ("$FOCUSED_MIGRATION_TARGET" == "830" || "$FOCUSED_MIGRATION_TARGET" == "831" || "$FOCUSED_MIGRATION_TARGET" == "832" || "$FOCUSED_MIGRATION_TARGET" == "833" || "$FOCUSED_MIGRATION_TARGET" == "834" || "$FOCUSED_MIGRATION_TARGET" == "835" || "$FOCUSED_MIGRATION_TARGET" == "836" || "$FOCUSED_MIGRATION_TARGET" == "837" || "$FOCUSED_MIGRATION_TARGET" == "838" || "$FOCUSED_MIGRATION_TARGET" == "839" || "$FOCUSED_MIGRATION_TARGET" == "840" || "$FOCUSED_MIGRATION_TARGET" == "856" || "$FOCUSED_MIGRATION_TARGET" == "858" || "$FOCUSED_MIGRATION_TARGET" == "859") && "$prefix" == "626" ]]; then
      psql "${ARGS[@]}" -q -f "$ROOT/tests/local_roguelite_deck_art_fixture.sql"
      psql "${ARGS[@]}" -q -f "$ROOT/tests/local_roguelite_deck_art_fixture.sql"
      if [[ "$FOCUSED_MIGRATION_TARGET" == "832" || "$FOCUSED_MIGRATION_TARGET" == "833" || "$FOCUSED_MIGRATION_TARGET" == "834" || "$FOCUSED_MIGRATION_TARGET" == "835" || "$FOCUSED_MIGRATION_TARGET" == "836" || "$FOCUSED_MIGRATION_TARGET" == "837" || "$FOCUSED_MIGRATION_TARGET" == "838" || "$FOCUSED_MIGRATION_TARGET" == "839" || "$FOCUSED_MIGRATION_TARGET" == "840" || "$FOCUSED_MIGRATION_TARGET" == "856" || "$FOCUSED_MIGRATION_TARGET" == "858" || "$FOCUSED_MIGRATION_TARGET" == "859" ]]; then
        psql "${ARGS[@]}" -q -f "$ROOT/tests/local_roguelite_deck_art_fixture.sql"
      fi
    fi
    if [[ "$FOCUSED_MIGRATION_TARGET" == "822" && "$prefix" == "821" ]]; then
      psql "${ARGS[@]}" -q <<'SQL'
do $seed$
declare
  v_user uuid:='82200000-0000-0000-0000-000000000001';
begin
  insert into auth.users(id,email,raw_user_meta_data)
  values(v_user,'beast-peggle-lifetime-history@game.test','{"username":"PeggleHistoryQA"}')
  on conflict(id) do nothing;
  perform set_config('request.jwt.claim.sub',v_user::text,true);
  perform public.initialize_profile();
  insert into public.bf_peggle_records(user_id,best_streak,total_wins)
  values(v_user,3,7)
  on conflict(user_id) do update set total_wins=excluded.total_wins;
end
$seed$;
SQL
    fi
    if [[ ("$FOCUSED_MIGRATION_TARGET" == "823" || "$FOCUSED_MIGRATION_TARGET" == "824") && "$prefix" == "822" ]]; then
      psql "${ARGS[@]}" -q -f "$ROOT/tests/local_complex_rogue_milestone_fixture.sql"
    fi
    psql "${ARGS[@]}" -q -f "$file"
    if [[ ("$FOCUSED_MIGRATION_TARGET" == "830" || "$FOCUSED_MIGRATION_TARGET" == "831" || "$FOCUSED_MIGRATION_TARGET" == "832" || "$FOCUSED_MIGRATION_TARGET" == "833" || "$FOCUSED_MIGRATION_TARGET" == "834" || "$FOCUSED_MIGRATION_TARGET" == "835" || "$FOCUSED_MIGRATION_TARGET" == "836" || "$FOCUSED_MIGRATION_TARGET" == "856" || "$FOCUSED_MIGRATION_TARGET" == "858" || "$FOCUSED_MIGRATION_TARGET" == "859") && "$prefix" == "829" ]]; then
      psql "${ARGS[@]}" -q -f "$ROOT/tests/local_medals_gems_sticker_price_fixture.sql"
    fi
    if [[ ("$FOCUSED_MIGRATION_TARGET" == "707" || "$FOCUSED_MIGRATION_TARGET" == "714" || "$FOCUSED_MIGRATION_TARGET" == "715" || "$FOCUSED_MIGRATION_TARGET" == "717" || "$FOCUSED_MIGRATION_TARGET" == "719" || "$FOCUSED_MIGRATION_TARGET" == "720" || "$FOCUSED_MIGRATION_TARGET" == "721" || "$FOCUSED_MIGRATION_TARGET" == "722" || "$FOCUSED_MIGRATION_TARGET" == "725" || "$FOCUSED_MIGRATION_TARGET" == "726" || "$FOCUSED_MIGRATION_TARGET" == "727" || "$FOCUSED_MIGRATION_TARGET" == "728" || "$FOCUSED_MIGRATION_TARGET" == "729" || "$FOCUSED_MIGRATION_TARGET" == "731" || "$FOCUSED_MIGRATION_TARGET" == "732" || "$FOCUSED_MIGRATION_TARGET" == "733" || "$FOCUSED_MIGRATION_TARGET" == "735" || "$FOCUSED_MIGRATION_TARGET" == "744" || "$FOCUSED_MIGRATION_TARGET" == "745" || "$FOCUSED_MIGRATION_TARGET" == "746" || "$FOCUSED_MIGRATION_TARGET" == "747" || "$FOCUSED_MIGRATION_TARGET" == "748" || "$FOCUSED_MIGRATION_TARGET" == "749" || "$FOCUSED_MIGRATION_TARGET" == "750" || "$FOCUSED_MIGRATION_TARGET" == "751" || "$FOCUSED_MIGRATION_TARGET" == "752" || "$FOCUSED_MIGRATION_TARGET" == "756" || "$FOCUSED_MIGRATION_TARGET" == "757" || "$FOCUSED_MIGRATION_TARGET" == "758" || "$FOCUSED_MIGRATION_TARGET" == "803" || "$FOCUSED_MIGRATION_TARGET" == "805" || "$FOCUSED_MIGRATION_TARGET" == "806" || "$FOCUSED_MIGRATION_TARGET" == "807" || "$FOCUSED_MIGRATION_TARGET" == "808" || "$FOCUSED_MIGRATION_TARGET" == "809" || "$FOCUSED_MIGRATION_TARGET" == "810" || "$FOCUSED_MIGRATION_TARGET" == "811" || "$FOCUSED_MIGRATION_TARGET" == "812" || "$FOCUSED_MIGRATION_TARGET" == "813" || "$FOCUSED_MIGRATION_TARGET" == "814" || "$FOCUSED_MIGRATION_TARGET" == "815" || "$FOCUSED_MIGRATION_TARGET" == "817" || "$FOCUSED_MIGRATION_TARGET" == "819" || "$FOCUSED_MIGRATION_TARGET" == "821" || "$FOCUSED_MIGRATION_TARGET" == "822" || "$FOCUSED_MIGRATION_TARGET" == "823" || "$FOCUSED_MIGRATION_TARGET" == "824" || "$FOCUSED_MIGRATION_TARGET" == "827") && "$prefix" == "702" ]]; then
      psql "${ARGS[@]}" -q <<'SQL'
with available_ability as (
  select ability.id
  from public.bf_complex_ability_catalog ability
  where not ability.fakimal_only
    and not exists (
      select 1 from public.bf_fakimal_catalog assigned
      where assigned.complex_ability_id=ability.id
    )
  order by ability.sort_order, ability.id
  limit 1
), added as (
  insert into public.bf_fakimal_catalog(name,element,power,rarity,complex_ability_id,created_by,create_request)
  select 'Caos','Air',4,'one_of_one',available_ability.id,
    '70200000-0000-0000-0000-000000000001',gen_random_uuid()
  from available_ability
  returning id,name,element,power,rarity
)
insert into public.cards(owner_id,name,element,power,category,rarity,copies,discovery_identity)
select '70200000-0000-0000-0000-000000000001',name,element,power,'Fakimal',rarity,1,'fakimal-caos-test:'||id::text
from added;
SQL
    fi
    if [[ "$FOCUSED_MIGRATION_TARGET" == "716" && "$prefix" == "702" ]]; then
      psql "${ARGS[@]}" -q <<'SQL'
with available_ability as (
  select ability.id
  from public.bf_complex_ability_catalog ability
  where not ability.fakimal_only
    and not exists (
      select 1 from public.bf_fakimal_catalog assigned
      where assigned.complex_ability_id=ability.id
    )
  order by ability.sort_order, ability.id
  limit 1
), added as (
  insert into public.bf_fakimal_catalog(name,element,power,rarity,complex_ability_id,created_by,create_request)
  select 'Caos','Air',4,'one_of_one',available_ability.id,
    '70200000-0000-0000-0000-000000000001',gen_random_uuid()
  from available_ability
  returning id,name,element,power,rarity
)
insert into public.cards(owner_id,name,element,power,category,rarity,copies,discovery_identity)
select '70200000-0000-0000-0000-000000000001',name,element,power,'Fakimal',rarity,1,'fakimal-caos-test:'||id::text
from added;
SQL
    fi
    if [[ ("$FOCUSED_MIGRATION_TARGET" == "692" || "$FOCUSED_MIGRATION_TARGET" == "858" || "$FOCUSED_MIGRATION_TARGET" == "859") && "$prefix" == "626" ]]; then
      psql "${ARGS[@]}" -q -f "$ROOT/tests/local_roguelite_deck_art_fixture.sql"
    fi
    if [[ ("$FOCUSED_MIGRATION_TARGET" == "810" || "$FOCUSED_MIGRATION_TARGET" == "811") && "$prefix" == "809" ]]; then
      psql "${ARGS[@]}" -q -f "$ROOT/tests/local_roguelite_floor_leaderboard_backfill_fixture.sql"
    fi
    if [[ "$FOCUSED_MIGRATION_TARGET" == "811" && "$prefix" == "810" ]]; then
      psql "${ARGS[@]}" -q -f "$ROOT/tests/local_fakimal_rogue_progress_500_fixture.sql"
    fi
    if [[ (("$FOCUSED_MIGRATION_TARGET" == "827" && "${BEAST_ONLY_CARE_LEVEL_MILESTONE_TEST:-0}" == "1") || -z "$FOCUSED_MIGRATION_TARGET") && "$prefix" == "827" ]]; then
      psql "${ARGS[@]}" -q -f "$ROOT/tests/local_care_level_milestone_backfill.sql"
    fi
    if [[ "$(basename "$file")" == "021_exploration_duration_rewards.sql" ]]; then
      psql "${ARGS[@]}" -q -f "$ROOT/migrations/021_admin_cosmetic_support.sql"
    fi
    if [[ "$(basename "$file")" == "409_trophy_wars_temporary_action_odds.sql" ]]; then
      psql "${ARGS[@]}" -q -f "$ROOT/migrations/409_trophy_wars_ranger_duels.sql"
    fi
    if [[ "$prefix" == "$FOCUSED_MIGRATION_TARGET" ]]; then
      case "$FOCUSED_MIGRATION_TARGET" in
        826)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/animal_quiz_question_batch_recovery.sql"
          echo "Focused Animal Art Quiz question-batch recovery test passed."
          ;;
        841)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/animal_quiz_initial_prefetch.sql"
          echo "Focused Animal Art Quiz fifty-question prefetch test passed."
          ;;
        842)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/card_showcase_hub.sql"
          echo "Focused card showcase listing, daily limit, like, and reward tests passed."
          ;;
        848)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/card_showcase_hub.sql"
          echo "Focused card showcase listing, shared artwork, daily limit, like, and reward tests passed."
          ;;
        853)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/card_showcase_hub.sql"
          echo "Focused card showcase owner-art privacy test passed."
          ;;
        855)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/guest_fusion_art_ingredients.sql"
          echo "Focused guest-created fusion ingredient details test passed."
          ;;
        856)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/care_playpen_treasure_rewards.sql"
          echo "Focused Playpen treasure chance, reward details, and replay tests passed."
          ;;
        849)
          if [[ "${BEAST_ONLY_FAKIMAL_PROFILE_SHOWCASE_TEST:-0}" == "1" ]]; then
            psql "${ARGS[@]}" -q <<'SQL'
create or replace function public.bf_profile_bfa_showcase_visible(p_profile uuid)
returns jsonb language sql stable set search_path=public,pg_temp
as $$ select '[]'::jsonb $$;
SQL
            psql "${ARGS[@]}" -q -f "$ROOT/migrations/850_profile_fakimal_showcase.sql"
            psql "${ARGS[@]}" -q -f "$ROOT/migrations/851_profile_fakimal_showcase_appearance.sql"
            psql "${ARGS[@]}" -q -f "$ROOT/tests/profile_fakimal_showcase.sql"
            echo "Focused Fakimal profile showcase tests passed."
          else
            psql "${ARGS[@]}" -q -f "$ROOT/tests/daily_spinner_card_ownership_status.sql"
            echo "Focused free and paid Daily Spinner new-versus-duplicate tests passed."
          fi
          ;;
        605)
          if [[ "${BEAST_ONLY_GRADED_PACK_UNSELECTED_REWARD_TEST:-0}" == "1" ]]; then
            psql "${ARGS[@]}" -q -f "$ROOT/migrations/847_open_untargeted_graded_card_rewards.sql"
            psql "${ARGS[@]}" -q -f "$ROOT/tests/graded_card_pack_unselected_rewards.sql"
            echo "Focused untargeted graded-pack reward opening and uniform-grade tests passed."
          elif [[ "${BEAST_ONLY_SHOP_PACK_VARIANT_BONUS_TEST:-0}" == "1" ]]; then
            psql "${ARGS[@]}" -q -f "$ROOT/tests/variant_pack_catalog.sql"
            psql "${ARGS[@]}" -q -f "$ROOT/tests/shop_pack_variant_bonus.sql"
            echo "Focused Shop pack variant-reward and receipt-replay tests passed."
          else
            echo "Focused graded-pack interrupted-opening and replay test passed."
          fi
          ;;
        471)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/community_weekly_goal_schedule.sql"
          echo "Focused scheduled community-goal test passed."
          ;;
        474)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/generated_devotional_submission_privacy.sql"
          echo "Focused generated-devotional privacy test passed."
          ;;
        475)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/graded_card_reward_exclusions.sql"
          echo "Focused graded-card reward exclusion test passed."
          ;;
        476)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/cosmetic_food_crate.sql"
          echo "Focused cosmetic food crate test passed."
          ;;
        477)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/daily_spinner_odds_and_cosmetics.sql"
          echo "Focused Daily Spinner odds and cosmetic reward test passed."
          ;;
        528)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/purchased_crate_reveal_preloads.sql"
          echo "Focused purchased and unpurchased crate preload test passed."
          ;;
        541)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/purchased_crate_reveal_preloads.sql"
          psql "${ARGS[@]}" -q -f "$ROOT/tests/crate_deferred_economy_state.sql"
          echo "Focused crate preload timeout regression tests passed."
          ;;
        530)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/mythic_plus_duplicate_fallback.sql"
          echo "Focused Mythic+ empty-duplicate fallback test passed."
          ;;
        531)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/friday_double_weekend_start.sql"
          echo "Focused Friday Double Weekend start-time test passed."
          ;;
        478)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/admin_catalog_filters.sql"
          echo "Focused Admin Catalog newest-first sort test passed."
          ;;
        479)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/bible_trivia_true_false_sets.sql"
          echo "Focused Bible Trivia True or False set test passed."
          ;;
        480)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/bible_trivia_streak_across_sets.sql"
          echo "Focused Bible Trivia set-streak continuation test passed."
          ;;
        877)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/bible_trivia_tier_rewards.sql"
          echo "Focused Bible Trivia difficulty-tier reward test passed."
          ;;
        481)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/fakimal_card_category.sql"
          echo "Focused Fakimal card-category test passed."
          ;;
        512)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/trophy_wars_jungle_entry_lanes.sql"
          echo "Focused Trophy Wars Jungle Temple entry-lane test passed."
          ;;
        613)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/trophy_wars_jungle_entry_lanes.sql"
          psql "${ARGS[@]}" -q -f "$ROOT/tests/trophy_wars_exit_and_jungle_paths.sql"
          echo "Focused Trophy Wars forfeit, requeue, and Jungle Temple route tests passed."
          ;;
        614)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/trophy_wars_jungle_entry_lanes.sql"
          psql "${ARGS[@]}" -q -f "$ROOT/tests/trophy_wars_exit_and_jungle_paths.sql"
          echo "Focused Trophy Wars forfeit, requeue, and Jungle Temple route tests passed."
          ;;
        618)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/trophy_wars_eldertree_ring_paths.sql"
          psql "${ARGS[@]}" -q -f "$ROOT/tests/trophy_wars_jungle_entry_lanes.sql"
          psql "${ARGS[@]}" -q -f "$ROOT/tests/trophy_wars_exit_and_jungle_paths.sql"
          psql "${ARGS[@]}" -q -f "$ROOT/tests/trophy_wars_coop_lineup_confirmation.sql"
          echo "Focused all-map Trophy Wars playability and match-settlement tests passed."
          ;;
        513)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/trophy_wars_coop_lineup_confirmation.sql"
          echo "Focused Trophy Wars co-op lineup confirmation test passed."
          ;;
        565)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/triple_fusion_rarity_limit.sql"
          echo "Focused triple Fusion rarity-tier test passed."
          ;;
        566)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/complex_unique_card_decks.sql"
          echo "Focused Complex Mode unique-card deck test passed."
          ;;
        567)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/admin_animal_complex_ability.sql"
          echo "Focused admin animal ability editing test passed."
          ;;
        568)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/complex_mode_win_card_bonus.sql"
          echo "Focused Complex Mode win card reward test passed."
          ;;
        570)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/care_level_reward_preloads.sql"
          psql "${ARGS[@]}" -q -f "$ROOT/tests/care_level_loot.sql"
          psql "${ARGS[@]}" -q -f "$ROOT/tests/care_xp_levels.sql"
          psql "${ARGS[@]}" -q -f "$ROOT/tests/care_claim_batches_and_leaderboard.sql"
          echo "Focused Care Den level reward preload test passed."
          ;;
        858)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/care_level_cached_crate_claim.sql"
          echo "Focused Care Den preloaded crate claim test passed."
          ;;
        859)
          if [[ "${BEAST_ONLY_CARE_TAP_BATCH_TEST:-0}" == "1" ]]; then
            psql "${ARGS[@]}" -q -f "$ROOT/migrations/860_care_exploration_larger_tap_batches.sql"
            psql "${ARGS[@]}" -q -f "$ROOT/tests/care_exploration_tap_batches.sql"
            echo "Focused Care Den exploration tap batch test passed."
          else
            psql "${ARGS[@]}" -q -f "$ROOT/migrations/859_care_playpen_quick_feed_batch.sql"
            psql "${ARGS[@]}" -q -f "$ROOT/tests/care_playpen_quick_feed.sql"
            echo "Focused Care Den quick-feed batch test passed."
          fi
          ;;
        575)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/weekly_raid_damage_pool_and_vouchers.sql"
          echo "Focused weekly raid damage-pool and top-ten voucher test passed."
          ;;
        584)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/gladiator_inbox_claims.sql"
          echo "Focused Gladiator Pit automatic victory settlement test passed."
          ;;
        585)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/fusion_founder_art_paths.sql"
          echo "Focused Cloudflare fusion founder-art path and feed refresh test passed."
          ;;
        586)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/beast_peggle_starting_balls.sql"
          echo "Focused Beast Peggle starting balls test passed."
          ;;
        587)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/beast_peggle_weekly_rewards.sql"
          echo "Focused Beast Peggle weekly rewards and 100-player gate test passed."
          ;;
        588)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/crate_finish_receipt_cards.sql"
          psql "${ARGS[@]}" -q -f "$ROOT/tests/purchased_crate_reveal_preloads.sql"
          echo "Focused crate Golden/Monochrome receipt and preload tests passed."
          ;;
        589)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/beast_peggle_streak_targets.sql"
          echo "Focused Beast Peggle streak-scaled orange target test passed."
          ;;
        590)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/beastdoku_variant_rewards.sql"
          echo "Focused Beastdoku variant milestone test passed."
          ;;
        620)
          if [[ "${BEAST_ONLY_CARE_FAKIMAL_PETS_TEST:-0}" == "1" ]]; then
            psql "${ARGS[@]}" -q -f "$ROOT/migrations/752_care_decathlon_unique_racers.sql"
            psql "${ARGS[@]}" -q <<'SQL'
create function public.bf_care_exploration_action_before_treasures(p_action text,p_payload jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $function$
declare uid uuid:=auth.uid();
begin
  if exists(
    select 1 from public.cards c
    where c.owner_id=uid and c.copies>0 and c.category in('Animal','Fusion')
  ) then return jsonb_build_object('eligible',true); end if;
  return jsonb_build_object('eligible',false);
end
$function$;
SQL
            psql "${ARGS[@]}" -q -f "$ROOT/migrations/852_care_den_fakimal_pets.sql"
            psql "${ARGS[@]}" -q -f "$ROOT/tests/care_fakimal_pets.sql"
            echo "Focused Fakimal Care Den pet eligibility tests passed."
          else
            psql "${ARGS[@]}" -q -f "$ROOT/tests/fakimal_complex_freeze.sql"
            echo "Focused Fakimal Complex Mode ability and 1/1 deck test passed."
          fi
          ;;
        621)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/weekly_raid_unlock.sql"
          echo "Focused weekly raid locked-edit and settlement-preservation test passed."
          ;;
        622)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/complex_bot_pending_uploads.sql"
          echo "Focused Complex Mode pending-upload retry test passed."
          ;;
        624)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/word_rush.sql"
          echo "Focused Word Rush settlement test passed."
          ;;
        675)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/word_rush_full_board_bonus.sql"
          echo "Focused Word Rush replacement-board and full-clear bonus test passed."
          ;;
        695)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/word_rush_double_rewards_refresh.sql"
          echo "Focused Word Rush doubled-reward and one-time refresh test passed."
          ;;
        696)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/youknow_double_coins.sql"
          echo "Focused YouKnow doubled-coin settlement and retry test passed."
          ;;
        697)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/coin_shield_units_and_complex_sweep.sql"
          echo "Focused Coin Shield protection-unit and Complex lane-sweep tests passed."
          ;;
        733)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/lowest_wins_empty_lane.sql"
          echo "Focused Lowest Wins empty-lane and lane-sweep tests passed."
          ;;
        735)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/fakimal_multi_element_catalog.sql"
          echo "Focused Fakimal multi-element catalog test passed."
          ;;
        744)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/local_roguelite_deck_art_fixture.sql"
          psql "${ARGS[@]}" -q -f "$ROOT/tests/roguelite_main_deck_selection.sql"
          psql "${ARGS[@]}" -q -f "$ROOT/tests/roguelite_deck_naming.sql"
          echo "Focused Rogue Run main-deck selection and naming tests passed."
          ;;
        745)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/local_roguelite_deck_art_fixture.sql"
          psql "${ARGS[@]}" -q -f "$ROOT/tests/roguelite_fakimal_collection.sql"
          echo "Focused Roguelite Fakimal collection test passed."
          ;;
        746)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/local_roguelite_deck_art_fixture.sql"
          psql "${ARGS[@]}" -q -f "$ROOT/tests/roguelite_shop_packs_and_rerolls.sql"
          echo "Focused Roguelite saved-pack and shop-reroll tests passed."
          ;;
        747)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/local_roguelite_deck_art_fixture.sql"
          psql "${ARGS[@]}" -q -f "$ROOT/tests/roguelite_shop_packs_and_rerolls.sql"
          echo "Focused Roguelite saved-pack and shop-reroll tests passed."
          ;;
        748)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/local_roguelite_deck_art_fixture.sql"
          psql "${ARGS[@]}" -q -f "$ROOT/tests/roguelite_bonus_life_purchases.sql"
          echo "Focused Roguelite Bonus Life purchase and defeat-retry tests passed."
          ;;
        749)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/roguelite_bot_card_cosmetics.sql"
          echo "Focused Rogue Run bot name and cosmetic tests passed."
          ;;
        827)
          if [[ "${BEAST_ONLY_CARE_PLAYPEN_SPAR_BONUS_TEST:-0}" == "1" ]]; then
            psql "${ARGS[@]}" -q -f "$ROOT/tests/care_playpen_spar_bonus.sql"
            echo "Focused Care Den spar heartbeat and retry test passed."
          elif [[ "${BEAST_ONLY_CARE_LEVEL_MILESTONE_TEST:-0}" == "1" ]]; then
            psql "${ARGS[@]}" -q -f "$ROOT/migrations/828_care_level_lifetime_milestones.sql"
            psql "${ARGS[@]}" -q -f "$ROOT/tests/care_level_lifetime_milestones.sql"
            echo "Focused Care Den lifetime level milestone test passed."
          else
            psql "${ARGS[@]}" -q -f "$ROOT/tests/roguelite_bot_card_cosmetics.sql"
            echo "Focused Rogue Run bot cosmetic eligibility tests passed."
          fi
          ;;
        830)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/medals_gems_cosmetic_shop.sql"
          echo "Focused Medals / Gems cosmetic shop tests passed."
          ;;
        832|833|834)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/care_den_treasures.sql"
          echo "Focused Care Den treasure reward and collection tests passed."
          ;;
        750)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/bible_streak_rewards.sql"
          echo "Focused Bible streak reward tests passed."
          ;;
        751)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/fakimal_pack_prices.sql"
          echo "Focused Fakimal pack price tests passed."
          ;;
        752)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/care_decathlon_unique_racers.sql"
          echo "Focused Decathlon unique racer test passed."
          ;;
        756)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/card_rarity_border_preferences.sql"
          echo "Focused rarity-matched card frame tests passed."
          exit 0
          ;;
        757)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/supporter_daily_double_bonus.sql"
          echo "Focused Supporter daily claim and 2× bonus tests passed."
          exit 0
          ;;
        758)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/supporter_missed_claim_inbox.sql"
          echo "Focused Supporter missed-claim Inbox recovery tests passed."
          exit 0
          ;;
        625)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/roguelite_draft_pack.sql"
          echo "Focused Roguelite draft pack test passed."
          ;;
        626)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/roguelite_visuals.sql"
          echo "Focused Roguelite avatar catalog test passed."
          ;;
        627)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/roguelite_start_over.sql"
          echo "Focused Roguelite start-over lifecycle test passed."
          ;;
        628)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/roguelite_art_eligibility.sql"
          echo "Focused Roguelite art eligibility test passed."
          ;;
        629)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/roguelite_shop_start_recovery.sql"
          echo "Focused Roguelite shop purchase and battle-start recovery test passed."
          ;;
        630)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/complex_finish_deck_protection.sql"
          echo "Focused Complex Mode finish deck limits and match payload test passed."
          ;;
        631)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/roguelite_shop_start_recovery.sql"
          echo "Focused Roguelite purchase and saved draft reveal recovery test passed."
          ;;
        632)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/roguelite_battle_start_retry.sql"
          echo "Focused Roguelite battle-start retry and duplicate prevention test passed."
          ;;
        633)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/roguelite_battle_start_retry.sql"
          echo "Focused Roguelite bot artwork lookup and eligibility test passed."
          ;;
        634)
          psql "${ARGS[@]}" -q -v expect_rp_summary=on -f "$ROOT/tests/roguelite_battle_start_retry.sql"
          echo "Focused Roguelite battle RP summary test passed."
          ;;
        635)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/complex_ability_power_descriptions.sql"
          echo "Focused Complex Mode ability description test passed."
          ;;
        660)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/complex_ability_power_descriptions.sql"
          echo "Focused Complex Mode ability description test passed."
          ;;
        661)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/complex_ability_power_descriptions.sql"
          echo "Focused Complex Mode ability description test passed."
          ;;
        664)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/complex_ability_power_descriptions.sql"
          echo "Focused Complex Mode ability description test passed."
          ;;
        665)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/roguelite_boss_victory_rewards.sql"
          echo "Focused Roguelite Boss victory reward test passed."
          ;;
        668)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/roguelite_lucky_purse.sql"
          echo "Focused Roguelite Lucky Purse and relic-price test passed."
          ;;
        669)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/local_roguelite_deck_art_fixture.sql"
          psql "${ARGS[@]}" -q -f "$ROOT/tests/roguelite_random_pack_shop.sql"
          psql "${ARGS[@]}" -q -f "$ROOT/tests/roguelite_relic_reworks.sql"
          echo "Focused Roguelite relic rework and reward test passed."
          ;;
        670)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/roguelite_phoenix_cleanup.sql"
          echo "Focused Roguelite Phoenix retry cleanup test passed."
          ;;
        671)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/local_roguelite_deck_art_fixture.sql"
          psql "${ARGS[@]}" -q -f "$ROOT/tests/roguelite_decks_and_boss_preview.sql"
          echo "Focused Roguelite saved deck and Boss preview test passed."
          ;;
        676)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/local_roguelite_deck_art_fixture.sql"
          psql "${ARGS[@]}" -q -f "$ROOT/tests/roguelite_boss_relic_count.sql"
          echo "Focused Roguelite Boss relic count test passed."
          ;;
        677)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/local_roguelite_deck_art_fixture.sql"
          psql "${ARGS[@]}" -q -f "$ROOT/tests/roguelite_spyglass_final_turn_order.sql"
          echo "Focused Roguelite Spyglass final-turn order test passed."
          ;;
        678)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/roguelite_victory_reward_art_path.sql"
          echo "Focused Roguelite victory reward artwork-path test passed."
          ;;
        679)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/roguelite_ability_packs.sql"
          echo "Focused Roguelite ability pack test passed."
          ;;
        681)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/roguelite_floor_ten_boss_retry_or_skip.sql"
          echo "Focused Roguelite Floor 10 Boss retry/skip test passed."
          ;;
        682)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/animated_variant_mp4.sql"
          echo "Focused animated variant MP4 test passed."
          ;;
        688)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/roguelite_settlement_json_path.sql"
          echo "Focused Roguelite settlement JSON-path regression test passed."
          ;;
        689)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/roguelite_reward_shop.sql"
          echo "Focused Roguelite reward/shop regression test passed."
          ;;
        690)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/complex_heavy_lane_limit.sql"
          echo "Focused Heavy lane-limit migration test passed."
          ;;
        691)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/animated_card_art_uploads.sql"
          echo "Focused Fakimal and custom-card animated-art upload test passed."
          ;;
        692)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/roguelite_start_over.sql"
          echo "Focused Roguelite forfeiture leaderboard and restart reward test passed."
          ;;
        672)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/market_card_rarity_pricing.sql"
          echo "Focused Featured Shop rarity pricing test passed."
          ;;
        673)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/market_variant_ownership_prices.sql"
          echo "Focused Featured Shop variant ownership pricing test passed."
          ;;
        639)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/local_roguelite_deck_art_fixture.sql"
          psql "${ARGS[@]}" -q -f "$ROOT/tests/roguelite_deck_rules.sql"
          psql "${ARGS[@]}" -q -f "$ROOT/tests/roguelite_draft_pack_purchase.sql"
          psql "${ARGS[@]}" -q -v expect_rp_summary=on -f "$ROOT/tests/roguelite_battle_start_retry.sql"
          echo "Focused Roguelite deck limits, draft packs, and battle reward-summary tests passed."
          ;;
        659)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/complex_mode_power_rerolls.sql"
          echo "Focused Complex Mode opening Power reroll test passed."
          ;;
        642)
          psql "${ARGS[@]}" -q -v expect_rp_summary=on -f "$ROOT/tests/roguelite_battle_start_retry.sql"
          echo "Focused Roguelite settlement and RP summary accuracy test passed."
          ;;
        649)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/local_roguelite_deck_art_fixture.sql"
          psql "${ARGS[@]}" -q -f "$ROOT/tests/roguelite_mythical_deck_limit.sql"
          echo "Focused Roguelite Mythical deck-limit tests passed."
          ;;
        650|662)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/local_roguelite_deck_art_fixture.sql"
          psql "${ARGS[@]}" -q -f "$ROOT/tests/roguelite_random_pack_shop.sql"
          echo "Focused Roguelite random pack shop and Fusion Pack tests passed."
          ;;
        663)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/roguelite_quiet_return_rewards.sql"
          echo "Focused Roguelite quiet-return reward tests passed."
          ;;
        651)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/local_roguelite_deck_art_fixture.sql"
          psql "${ARGS[@]}" -q -f "$ROOT/tests/roguelite_floor_draft_pack.sql"
          echo "Focused Roguelite floor-priced Draft Pack tests passed."
          ;;
        652)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/roguelite_boss_cadence.sql"
          echo "Focused Roguelite 10-level Boss cadence tests passed."
          ;;
        656)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/local_roguelite_deck_art_fixture.sql"
          psql "${ARGS[@]}" -q -f "$ROOT/tests/roguelite_draft_pack.sql"
          psql "${ARGS[@]}" -q -f "$ROOT/tests/roguelite_draft_pack_purchase.sql"
          echo "Focused Roguelite starting and shop Draft Pack rarity tests passed."
          ;;
        699)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/custom_card_rarity_before_grading.sql"
          echo "Focused custom-card one-time rarity and grading test passed."
          ;;
        700)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/variant_rewards_parent_exclusion.sql"
          psql "${ARGS[@]}" -q -f "$ROOT/tests/room_raids.sql"
          psql "${ARGS[@]}" -q -f "$ROOT/tests/player_inbox.sql"
          echo "Focused variant-only reward and raid claim tests passed."
          ;;
        719)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/custom_card_visibility_controls.sql"
          echo "Focused custom-card visibility control tests passed."
          ;;
        721)
          psql "${ARGS[@]}" -q -f "$ROOT/migrations/720_custom_card_complex_abilities_and_requests.sql"
          psql "${ARGS[@]}" -q -f "$ROOT/migrations/721_custom_ability_implementation_queue.sql"
          psql "${ARGS[@]}" -q -f "$ROOT/migrations/721_custom_ability_implementation_queue.sql"
          psql "${ARGS[@]}" -q -f "$ROOT/tests/custom_card_complex_abilities.sql"
          echo "Focused custom-card ability selection, one-time change, request review, and repeat-migration tests passed."
          ;;
        701)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/fakimal_still_animated_art.sql"
          echo "Focused Fakimal still/animated art test passed."
          ;;
        702)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/fakimal_unique_complex_abilities.sql"
          echo "Focused Fakimal-only ability assignment test passed."
          ;;
        703)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/beast_peggle_rainbow_brick_reward.sql"
          echo "Focused Beast Peggle bucket-save and rainbow-brick reward test passed."
          ;;
        706)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/complex_locked_opponent_turn_recovery.sql"
          echo "Focused final-turn recovery and locked-plan protection tests passed."
          ;;
        707)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/fakimal_comet_strike.sql"
          echo "Focused Comet Strike ability and Caos assignment tests passed."
          ;;
        714)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/human_match_reward_rules.sql"
          echo "Focused human-match reward multiplier and Double Weekend tests passed."
          ;;
        715)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/human_match_reward_rules.sql"
          psql "${ARGS[@]}" -q -f "$ROOT/tests/human_match_reward_settlement.sql"
          echo "Focused Arena and Complex human-match settlement tests passed."
          ;;
        716)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/human_multiplayer_reward_settlement.sql"
          psql "${ARGS[@]}" -q -f "$ROOT/tests/room_raids.sql"
          echo "Focused minigame, Trophy Wars co-op, and Room Raid reward settlement tests passed."
          ;;
        717)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/retired_trophy_machine_currency_rolls.sql"
          echo "Focused retired Trophy Machine gem/medal roll tests passed."
          ;;
        705)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/local_roguelite_deck_art_fixture.sql"
          psql "${ARGS[@]}" -q -f "$ROOT/tests/roguelite_encounter_choices.sql"
          echo "Focused Roguelite opponent choices, battle setup, and guaranteed reward tests passed."
          ;;
        722)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/local_roguelite_deck_art_fixture.sql"
          psql "${ARGS[@]}" -q -f "$ROOT/tests/roguelite_reward_exclusivity.sql"
          echo "Focused Roguelite reward exclusivity and RP bonus difficulty tests passed."
          ;;
        725)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/local_roguelite_deck_art_fixture.sql"
          psql "${ARGS[@]}" -q -f "$ROOT/tests/roguelite_encounter_choices.sql"
          psql "${ARGS[@]}" -q -f "$ROOT/tests/roguelite_reward_exclusivity.sql"
          echo "Focused Roguelite victory-pack and RP-combination tests passed."
          ;;
        726)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/local_roguelite_deck_art_fixture.sql"
          psql "${ARGS[@]}" -q -f "$ROOT/tests/roguelite_distinct_pack_offers.sql"
          echo "Focused Roguelite distinct-pack offer tests passed."
          ;;
        727)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/local_roguelite_deck_art_fixture.sql"
          psql "${ARGS[@]}" -q -f "$ROOT/tests/roguelite_pack_and_event_rewards.sql"
          echo "Focused Roguelite pack-plus-event reward tests passed."
          ;;
        728)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/local_roguelite_deck_art_fixture.sql"
          psql "${ARGS[@]}" -q -f "$ROOT/tests/roguelite_card_reward_and_confirmation.sql"
          echo "Focused Roguelite unowned-card reward settlement tests passed."
          ;;
        729)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/local_roguelite_deck_art_fixture.sql"
          psql "${ARGS[@]}" -q -f "$ROOT/tests/roguelite_card_reward_and_confirmation.sql"
          psql "${ARGS[@]}" -q -f "$ROOT/tests/roguelite_elite_card_reward.sql"
          echo "Focused Roguelite Elite card-rarity tests passed."
          ;;
        731)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/local_roguelite_deck_art_fixture.sql"
          psql "${ARGS[@]}" -q -f "$ROOT/tests/roguelite_modified_card_rewards.sql"
          echo "Focused modified Rogue Run card reward tests passed."
          ;;
        732)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/roguelite_wild_encounter_card_preview.sql"
          echo "Focused Rogue Run Wild Encounter card preview tests passed."
          ;;
        704)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/local_roguelite_deck_art_fixture.sql"
          psql "${ARGS[@]}" -q -f "$ROOT/tests/fakimal_pack_shop.sql"
          BEAST_TEST_SOCKET="$TMP" node "$ROOT/tests/fakimal_pack_races.cjs"
          echo "Focused Fakimal pack prices, personal odds, retries, and global uniqueness tests passed."
          ;;
        804)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/bible_reading_rewards_weekend.sql"
          echo "Focused normal and doubled Bible reading reward tests passed."
          ;;
        805)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/roguelite_upgrade_pricing.sql"
          echo "Focused Rogue Run upgrade price and retry tests passed."
          ;;
        806)
          psql "${ARGS[@]}" -q -f "$ROOT/migrations/806_roguelite_mythic_pack_price.sql"
          psql "${ARGS[@]}" -q -f "$ROOT/tests/roguelite_mythic_pack_prices.sql"
          echo "Focused Rogue Run Mythic Pack price and discount tests passed."
          ;;
        807)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/roguelite_bot_coin_rewards.sql"
          echo "Focused Rogue Run bonus coin offer and exactly-once settlement tests passed."
          ;;
        808)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/roguelite_relic_price_plus_20.sql"
          echo "Focused Rogue Run relic price, affordability, and retry tests passed."
          ;;
        809)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/roguelite_relic_price_confirmation_required.sql"
          echo "Focused Rogue Run required relic price confirmation test passed."
          ;;
        810)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/roguelite_highest_floor_leaderboard.sql"
          echo "Focused Rogue Run highest-floor leaderboard and history backfill tests passed."
          ;;
        811)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/roguelite_highest_floor_leaderboard.sql"
          psql "${ARGS[@]}" -q -f "$ROOT/tests/roguelite_fakimal_progress.sql"
          echo "Focused Rogue Run leaderboard and 500-RP Fakimal progress tests passed."
          ;;
        812)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/roguelite_pack_find_reveal.sql"
          echo "Focused Rogue Run Pack Find opening receipt test passed."
          ;;
        813)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/roguelite_unique_deck_sources.sql"
          echo "Focused Rogue Run unique-source deck validation test passed."
          ;;
        814)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/roguelite_double_weekend_rewards.sql"
          echo "Focused Rogue Run weekend coin, XP, receipt, and retry tests passed."
          ;;
        815)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/bestiary_fakimal_filter.sql"
          echo "Focused Bestiary Fakimal filtering and pagination tests passed."
          ;;
        816)
          psql "${ARGS[@]}" -q -f "$ROOT/migrations/843_youknow_public_teammate_rematches.sql"
          psql "${ARGS[@]}" -q -f "$ROOT/tests/public_minigame_matching.sql"
          psql "${ARGS[@]}" -q <<'SQL'
insert into auth.users(id,email,raw_user_meta_data) values
 ('f8170000-0000-0000-0000-000000000001','public-race-1@game.test','{"username":"PublicRace1"}'),
 ('f8170000-0000-0000-0000-000000000002','public-race-2@game.test','{"username":"PublicRace2"}')
on conflict(id) do nothing;
SQL
          public_match_jobs=()
          for suffix in 1 2; do
            psql "${ARGS[@]}" -qAt -c "select set_config('request.jwt.claim.sub','f8170000-0000-0000-0000-00000000000${suffix}',false); select public.bf_mini_public_match('{\"game\":\"chess\",\"mode\":\"solo\",\"capacity\":2}'::jsonb)" >"$TMP/public-match-race-$suffix.log" &
            public_match_jobs+=("$!")
          done
          for job in "${public_match_jobs[@]}"; do wait "$job"; done
          psql "${ARGS[@]}" -q <<'SQL'
do $$
declare first_room uuid; second_room uuid;
begin
  select room_id into first_room from public.bf_mini_seats
    where user_id='f8170000-0000-0000-0000-000000000001';
  select room_id into second_room from public.bf_mini_seats
    where user_id='f8170000-0000-0000-0000-000000000002';
  assert first_room is not null and first_room = second_room,
    'Concurrent public selections must join one room';
  assert (select kind = 'public' from public.bf_mini_rooms where id = first_room);
  assert (select count(*) = 2 from public.bf_mini_seats where room_id = first_room),
    'Concurrent selections must not overfill or split the room';
  raise notice 'PASS: concurrent public selections joined one shared room.';
end
$$;
SQL
          echo "Focused shared public minigame matching test passed."
          exit 0
          ;;
        817)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/fakimal_finish_reward_receipts.sql"
          echo "Focused Fakimal Golden, Monochrome, and normal reward receipt tests passed."
          ;;
        819)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/fusion_ingredient_exclusion.sql"
          echo "Focused Fusion ingredient exclusion and retry-safety test passed."
          ;;
        820)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/fusion_making_milestones.sql"
          echo "Focused Fusion-making milestone progress, retry, and reward tests passed."
          ;;
        821)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/fakimal_weighted_pack_rewards.sql"
          echo "Focused Fakimal weighted pack outcomes and guaranteed Rogue Run redemption tests passed."
          ;;
        845)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/fakimal_pack_unowned_priority.sql"
          echo "Focused guaranteed-unowned Fakimal pack and fallback reward tests passed."
          ;;
        846)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/trophy_machine_new_prize_rates.sql"
          echo "Focused Trophy Machine new-prize and form-odds tests passed."
          ;;
        822)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/beast_peggle_lifetime_milestones.sql"
          echo "Focused Beast Peggle lifetime milestone and claim regression test passed."
          ;;
        823)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/complex_rogue_lifetime_win_milestones.sql"
          echo "Focused Complex Mode and Rogue Run lifetime win milestone test passed."
          ;;
        824)
          psql "${ARGS[@]}" -q -f "$ROOT/migrations/824_care_playpen_training_gain_rate.sql"
          psql "${ARGS[@]}" -q -f "$ROOT/tests/care_playpen_training_gain_rate.sql"
          echo "Focused Care Den training gain-rate and retry test passed."
          ;;
        835)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/card_art_reports.sql"
          echo "Focused card art report, all-admin Inbox, review and reporter-mute tests passed."
          ;;
        836)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/card_art_reports.sql"
          psql "${ARGS[@]}" -q -f "$ROOT/tests/roguelite_treasure_bonus.sql"
          echo "Focused card art reporting and Rogue Run treasure bonus tests passed."
          ;;
        837)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/movable_multi_card_stickers.sql"
          echo "Focused personal card sticker placement and three-sticker limit tests passed."
          ;;
        838)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/care_den_treasures.sql"
          psql "${ARGS[@]}" -q -f "$ROOT/tests/roguelite_treasure_bonus.sql"
          echo "Focused global 1/1 treasure exclusivity and Rogue Run award guard tests passed."
          ;;
        839)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/minigame_treasure_drops.sql"
          echo "Focused all-minigame treasure drop and global 1/1 exclusivity tests passed."
          ;;
        825)
          psql "${ARGS[@]}" -q -f "$ROOT/tests/solo_raid_team_rewards.sql"
          echo "Focused Solo Raid Den halved reward, team-size, and retry receipt test passed."
          ;;
      esac
      exit 0
    fi
  done
  echo "Could not find the requested focused migration." >&2
  exit 1
fi
if ! psql "${ARGS[@]}" -q -f "$ROOT/tests/local_bootstrap.sql" \
  -f "$ROOT/migrations/001_beast_fusion.sql" -f "$ROOT/migrations/002_online_multiplayer.sql" \
  -f "$ROOT/migrations/003_active_match_guard.sql" -f "$ROOT/migrations/004_shared_server_bots.sql" \
  -f "$ROOT/migrations/005_card_traits.sql" -f "$ROOT/migrations/006_currency_and_catalog.sql" \
  -f "$ROOT/migrations/007_draw_hands.sql" -f "$ROOT/migrations/008_discoveries.sql" \
  -f "$ROOT/migrations/009_admin_catalog.sql" -f "$ROOT/migrations/010_minigames.sql" >"$TMP/install.log" 2>&1; then
  cat "$TMP/install.log"; exit 1
fi
psql "${ARGS[@]}" -q -v animals="$(node "$ROOT/../scripts/seed-catalog.mjs" --curated --json)" <<'SQL'
select public.bf_seed_animal_catalog(:'animals'::jsonb);
SQL
psql "${ARGS[@]}" -q -f "$ROOT/tests/online_engine.sql"
psql "${ARGS[@]}" -q -f "$ROOT/tests/economy.sql"
psql "${ARGS[@]}" -q -f "$ROOT/tests/draw_hands.sql"
# Two independent database connections racing the same account/turn.
psql "${ARGS[@]}" -q <<'SQL'
do $$
declare u uuid; d public.decks; cards uuid[]; st jsonb; room uuid; code text; i integer;
begin
  for i in 6..7 loop
    u:=('00000000-0000-0000-0000-00000000000'||i)::uuid;
    insert into auth.users(id,email,raw_user_meta_data) values(u,'parallel'||i||'@game.test',jsonb_build_object('username','ParallelRanger'||i));
    perform set_config('request.jwt.claim.sub',u::text,true);
    select array_agg(id order by id) into cards from public.cards where owner_id=u;
    d:=public.save_deck('Concurrent deck',cards,null);
    if i=6 then
      st:=public.bf_online_action('create_room',jsonb_build_object('mode','1v1','deck_id',d.id,'auto_fill',false));
      room:=(st->'room'->>'id')::uuid; code:=st->'room'->>'code';
    else perform public.bf_online_action('join',jsonb_build_object('code',code,'deck_id',d.id)); end if;
  end loop;
  perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000006',true);
  perform public.bf_online_action('start',jsonb_build_object('room_id',room));
end $$;
SQL
submit() {
  psql "${ARGS[@]}" -q -c "begin; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000$1',true);
    select public.bf_online_action('submit',jsonb_build_object('room_id',(select room_id from public.bf_activity where user_id=auth.uid()),'turn',1,'slot',$2)); commit;" >"$TMP/submit-$1-$3.log" 2>&1
}
submit 6 0 first & A=$!
submit 6 1 second & B=$!
wait "$A" || true
wait "$B" || true
psql "${ARGS[@]}" -q -c "do \$\$ begin assert (select count(*) from public.bf_submissions)=1; assert (select count(*) from public.bf_turns)=0; end \$\$;"
submit 7 0 first & A=$!
submit 7 0 second & B=$!
wait "$A" || true
wait "$B" || true
psql "${ARGS[@]}" -q -c "do \$\$ begin
  assert (select count(*) from public.bf_submissions)=2;
  assert (select count(*) from public.bf_turns)=1;
  assert (select count(*) from public.bf_rewards)=0;
  assert (select state from public.bf_matches)='revealing';
  raise notice 'PASS: concurrent competing submissions and concurrent final submissions resolve exactly once';
end \$\$;"
psql "${ARGS[@]}" -q -c "select public.bf_credit_coins('00000000-0000-0000-0000-000000000006','fixture:coins1','match',100,'{}');" >/dev/null
purchase() {
  psql "${ARGS[@]}" -q -c "select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000006',false);
    select public.bf_economy_action('buy_crate',jsonb_build_object('crate','wild','request_id','$1'));" >"$2" 2>&1
}
purchase 10000000-0000-0000-0000-000000000001 "$TMP/crate1.log" & C1=$!
purchase 10000000-0000-0000-0000-000000000001 "$TMP/crate2.log" & C2=$!
wait "$C1"; wait "$C2"
psql "${ARGS[@]}" -q <<'SQL'
do $$ begin
  if (select balance from public.bf_wallets where user_id='00000000-0000-0000-0000-000000000006')<>0
    or (select count(*) from public.bf_crate_openings)<>1
    or (select sum(copies) from public.cards where source_catalog_id is not null)<>3 then
    raise exception 'Concurrent retry minted or charged twice'; end if;
end $$;
select public.bf_credit_coins('00000000-0000-0000-0000-000000000006','fixture:coins2','match',100,'{}');
SQL
purchase 10000000-0000-0000-0000-000000000002 "$TMP/crate3.log" & C1=$!
purchase 10000000-0000-0000-0000-000000000003 "$TMP/crate4.log" & C2=$!
S1=0; S2=0; wait "$C1" || S1=$?; wait "$C2" || S2=$?
if [[ "$S1" -eq 0 && "$S2" -eq 0 ]] || [[ "$S1" -ne 0 && "$S2" -ne 0 ]]; then
  echo "Expected exactly one successful competing purchase"; exit 1
fi
psql "${ARGS[@]}" -q <<'SQL'
do $$ declare c public.cards; r jsonb; begin
  if (select balance from public.bf_wallets where user_id='00000000-0000-0000-0000-000000000006')<>0
    or (select count(*) from public.bf_crate_openings)<>2
    or (select sum(copies) from public.cards where source_catalog_id is not null)<>6 then
    raise exception 'Concurrent purchases overspent balance'; end if;
  select * into c from public.cards where source_catalog_id is not null limit 1;
  -- Disposable test catalog: force a repeat acquisition, never run against live data.
  -- Random Mythic race results can create founders for discarded templates.
  delete from public.bf_discoveries where animal_id<>c.source_catalog_id;
  delete from public.bf_animal_catalog where id<>c.source_catalog_id;
  update public.bf_economy_rules set crate_cards=1;
  update public.cards set power=case when power=0 then 10 else 0 end,image_path='test/preserved.png' where id=c.id returning * into c;
  perform public.bf_credit_coins(c.owner_id,'fixture:coins3','match',100,'{}');
  perform set_config('request.jwt.claim.sub',c.owner_id::text,true);
  r:=public.bf_economy_action('buy_crate',jsonb_build_object('crate','wild','request_id',gen_random_uuid()));
  if r->'opening'->'cards'->0->>'id'<>c.id::text or (r->'opening'->'cards'->0->>'copies')::integer<>c.copies+1
    or (r->'opening'->'cards'->0->>'power')::integer<>c.power
    or r->'opening'->'cards'->0->>'image_path'<>'test/preserved.png' then
    raise exception 'Repeat acquisition replaced identity, custom Power or art'; end if;
  raise notice 'PASS: concurrent identical/distinct crate purchases, no overspend, copy stacking preserves art/Power.';
end $$;
SQL
psql "${ARGS[@]}" -q -f "$ROOT/migrations/011_card_care.sql"
psql "${ARGS[@]}" -q -f "$ROOT/migrations/012_minigame_leave.sql"
psql "${ARGS[@]}" -q -f "$ROOT/migrations/013_fusion_duplicate_warning.sql"
psql "${ARGS[@]}" -q -f "$ROOT/tests/fusion_duplicates.sql"
psql "${ARGS[@]}" -q -f "$ROOT/migrations/014_minigame_recovery_crate_food.sql"
psql "${ARGS[@]}" -q -f "$ROOT/tests/minigame_recovery_crate_food.sql"
psql "${ARGS[@]}" -q -c "select public.bf_credit_coins('00000000-0000-0000-0000-000000000006','fixture:food','match',100,'{}');" >/dev/null
purchase 20000000-0000-0000-0000-000000000001 "$TMP/food1.log" & C1=$!
purchase 20000000-0000-0000-0000-000000000001 "$TMP/food2.log" & C2=$!
wait "$C1"; wait "$C2"
psql "${ARGS[@]}" -q <<'SQL'
do $$ declare o public.bf_crate_openings; begin
 select * into o from public.bf_crate_openings where request_id='20000000-0000-0000-0000-000000000001';
 assert o.food between 1 and 10;
 assert(select count(*)=1 from public.bf_crate_openings where request_id=o.request_id);
 assert(select food=5+o.food from public.bf_care_wallets where user_id=o.user_id);
 assert(select balance=0 from public.bf_wallets where user_id=o.user_id);
 raise notice 'PASS: simultaneous crate retries award food and charge coins exactly once.';
end $$;
SQL
psql "${ARGS[@]}" -q -f "$ROOT/migrations/015_minigame_account_xp.sql"
psql "${ARGS[@]}" -q -f "$ROOT/tests/minigame_account_xp.sql"
psql "${ARGS[@]}" -q <<'SQL'
insert into auth.users(id,email,raw_user_meta_data) values
 ('00000000-0000-0000-0000-000000000009','parallel-mini-xp@game.test','{"username":"ParallelMiniXpRanger"}');
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000009',false);
select public.bf_mini_lobby('create','{"game":"war","capacity":2}');
select public.bf_mini_lobby('ready',jsonb_build_object('room_id',(select id from public.bf_mini_rooms where host_id=auth.uid())));
select public.bf_mini_lobby('fill_bots',jsonb_build_object('room_id',(select id from public.bf_mini_rooms where host_id=auth.uid())));
select public.bf_mini_lobby('start',jsonb_build_object('room_id',(select id from public.bf_mini_rooms where host_id=auth.uid())));
SQL
settle_mini() {
 psql "${ARGS[@]}" -q -c "select public.bf_mini_commit(id,version,'{\"game\":\"war\",\"results\":[{\"seat\":0,\"outcome\":\"win\"},{\"seat\":1,\"outcome\":\"loss\"}]}') from public.bf_mini_rooms where host_id='00000000-0000-0000-0000-000000000009';" >"$1" 2>&1
}
settle_mini "$TMP/xp1.log" & X1=$!
settle_mini "$TMP/xp2.log" & X2=$!
wait "$X1" || true; wait "$X2" || true
psql "${ARGS[@]}" -q <<'SQL'
do $$ begin
 assert(select total_xp=100 and level=2 from public.profiles where id='00000000-0000-0000-0000-000000000009');
 assert(select count(*)=1 from public.bf_mini_xp_rewards where user_id='00000000-0000-0000-0000-000000000009');
 assert(select count(*)=1 from public.bf_coin_events where user_id='00000000-0000-0000-0000-000000000009' and kind='level');
 raise notice 'PASS: competing minigame settlements award account XP and level-up coins once.';
end $$;
SQL
psql "${ARGS[@]}" -q -f "$ROOT/migrations/016_bulk_crates.sql"
psql "${ARGS[@]}" -q -f "$ROOT/tests/bulk_crates.sql"
psql "${ARGS[@]}" -q <<'SQL'
insert into auth.users(id,email,raw_user_meta_data) values
 ('00000000-0000-0000-0000-000000000010','parallel-bulk@game.test','{"username":"ParallelBulkRanger"}');
select public.bf_credit_coins('00000000-0000-0000-0000-000000000010','fixture:bulk','care',1000,'{}');
SQL
buy_batch() {
 psql "${ARGS[@]}" -q -c "select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000010',false);
 select public.bf_buy_crates('60000000-0000-0000-0000-000000000001',3);" >"$1" 2>&1
}
buy_batch "$TMP/bulk1.log" & B1=$!
buy_batch "$TMP/bulk2.log" & B2=$!
wait "$B1"; wait "$B2"
psql "${ARGS[@]}" -q <<'SQL'
do $$ begin
 assert(select balance=1000-3*(select crate_cost from public.bf_economy_rules) from public.bf_wallets where user_id='00000000-0000-0000-0000-000000000010');
 assert(select count(*)=1 from public.bf_crate_batches where user_id='00000000-0000-0000-0000-000000000010');
 assert(select count(*)=3 from public.bf_crate_openings where user_id='00000000-0000-0000-0000-000000000010');
 assert(select food=5+(select sum(o.food) from public.bf_crate_openings o where o.user_id=w.user_id)
 and fusion_cells=(select sum(o.fusion_cells) from public.bf_crate_openings o where o.user_id=w.user_id)
 from public.bf_care_wallets w where user_id='00000000-0000-0000-0000-000000000010');
 raise notice 'PASS: concurrent batch retries charge once and credit all bonuses once.';
end $$;
SQL
psql "${ARGS[@]}" -q -f "$ROOT/migrations/017_admin_player_support.sql"
psql "${ARGS[@]}" -q -f "$ROOT/tests/admin_player_support.sql"
psql "${ARGS[@]}" -q <<'SQL'
insert into auth.users(id,email,raw_user_meta_data) values
 ('80000000-0000-0000-0000-000000000001','parallel-admin@game.test','{"username":"ParallelSupportAdmin"}'),
 ('80000000-0000-0000-0000-000000000002','parallel-player@game.test','{"username":"ParallelSupportPlayer"}');
select public.bf_admin_grant('80000000-0000-0000-0000-000000000001');
SQL
grant_support() {
 psql "${ARGS[@]}" -q >"$1" <<'SQL'
begin;
set local request.jwt.claim.sub='80000000-0000-0000-0000-000000000001';
select public.bf_admin_player_adjust('grant_resources','{"target_id":"80000000-0000-0000-0000-000000000002","request_id":"80000000-0000-0000-0000-000000000003","reason":"Restore missing coins and care supplies","coins":456,"food":4,"fusion_cells":2}');
commit;
SQL
}
grant_support "$TMP/support1.log" & S1=$!
grant_support "$TMP/support2.log" & S2=$!
wait "$S1"; wait "$S2"
psql "${ARGS[@]}" -q <<'SQL'
do $$ begin
 assert(select balance=456 from public.bf_wallets where user_id='80000000-0000-0000-0000-000000000002');
 assert(select food=9 and fusion_cells=2 from public.bf_care_wallets where user_id='80000000-0000-0000-0000-000000000002');
 assert(select count(*)=1 from public.bf_admin_adjustments where target_id='80000000-0000-0000-0000-000000000002');
 assert(select count(*)=1 from public.bf_coin_events where user_id='80000000-0000-0000-0000-000000000002' and kind='admin');
 raise notice 'PASS: concurrent admin retries issue resources, coin event and audit receipt exactly once.';
end $$;
SQL
echo "Isolated database engine and concurrency suite passed."
psql "${ARGS[@]}" -q -f "$ROOT/migrations/018_random_battle_turns.sql"
psql "${ARGS[@]}" -q -f "$ROOT/tests/random_battle_turns.sql"
psql "${ARGS[@]}" -q -f "$ROOT/tests/draw_hands.sql"
psql "${ARGS[@]}" -q -f "$ROOT/migrations/019_personal_cosmetics.sql"
psql "${ARGS[@]}" -q -f "$ROOT/tests/personal_cosmetics.sql"
psql "${ARGS[@]}" -q -f "$ROOT/migrations/020_border_catalog.sql"
psql "${ARGS[@]}" -q -f "$ROOT/tests/border_catalog.sql"
psql "${ARGS[@]}" -q -f "$ROOT/migrations/021_exploration_duration_rewards.sql"
psql "${ARGS[@]}" -q -f "$ROOT/tests/exploration_duration_rewards.sql"
psql "${ARGS[@]}" -q -f "$ROOT/migrations/021_admin_cosmetic_support.sql"
psql "${ARGS[@]}" -q -f "$ROOT/tests/admin_player_support.sql"
psql "${ARGS[@]}" -q -f "$ROOT/tests/admin_cosmetic_support.sql"
grant_cosmetic_support() {
 psql "${ARGS[@]}" -q >"$1" <<'SQL'
begin;
set local request.jwt.claim.sub='80000000-0000-0000-0000-000000000001';
select public.bf_admin_player_adjust('grant_cosmetic','{"target_id":"80000000-0000-0000-0000-000000000002","request_id":"80000000-0000-0000-0000-000000000004","reason":"Restore missing cosmetic rewards","cosmetic_key":"galaxy","quantity":5}');
commit;
SQL
}
grant_cosmetic_support "$TMP/cosmetic1.log" & S1=$!
grant_cosmetic_support "$TMP/cosmetic2.log" & S2=$!
wait "$S1"; wait "$S2"
psql "${ARGS[@]}" -q <<'SQL'
do $$ begin
 assert(select count(*)=5 and count(card_id)=0 from public.bf_cosmetic_items where user_id='80000000-0000-0000-0000-000000000002');
 assert(select count(*)=1 from public.bf_admin_adjustments where target_id='80000000-0000-0000-0000-000000000002' and action='grant_cosmetic');
 assert(select balance=456 from public.bf_wallets where user_id='80000000-0000-0000-0000-000000000002');
 assert(select food=9 and fusion_cells=2 from public.bf_care_wallets where user_id='80000000-0000-0000-0000-000000000002');
 raise notice 'PASS: simultaneous cosmetic retries persist copies and one audit receipt, without charging resources.';
end $$;
SQL
psql "${ARGS[@]}" -q -f "$ROOT/migrations/022_youknow_teams_scoring_levels.sql"
psql "${ARGS[@]}" -q -f "$ROOT/tests/youknow_scoring.sql"
psql "${ARGS[@]}" -q <<'SQL'
insert into auth.users(id,email,raw_user_meta_data) values
 ('a2100000-0000-0000-0000-000000000001','youknow-parallel@game.test','{"username":"YouKnowParallel"}');
select public.bf_credit_coins('a2100000-0000-0000-0000-000000000001','test:funds','care',25,'{}');
select set_config('request.jwt.claim.sub','a2100000-0000-0000-0000-000000000001',false);
select public.bf_mini_lobby('create','{"game":"youknow","capacity":4}');
select public.bf_mini_lobby('ready',jsonb_build_object('room_id',(select id from public.bf_mini_rooms where host_id=auth.uid())));
select public.bf_mini_lobby('fill_bots',jsonb_build_object('room_id',(select id from public.bf_mini_rooms where host_id=auth.uid())));
select public.bf_mini_lobby('start',jsonb_build_object('room_id',(select id from public.bf_mini_rooms where host_id=auth.uid())));
SQL
settle_youknow() {
 psql "${ARGS[@]}" -q -c "select public.bf_mini_commit(id,4,'{\"game\":\"youknow\",\"players\":[{\"seat\":0,\"hand\":[{\"value\":\"wild\"}]},{\"seat\":1,\"hand\":[]},{\"seat\":2,\"hand\":[{\"value\":\"1\"}]},{\"seat\":3,\"hand\":[{\"value\":\"draw2\"}]}],\"results\":[{},{},{},{}]}') from public.bf_mini_rooms where host_id='a2100000-0000-0000-0000-000000000001';" >"$1" 2>&1
}
settle_youknow "$TMP/youknow1.log" & S1=$!
settle_youknow "$TMP/youknow2.log" & S2=$!
wait "$S1"; wait "$S2"
psql "${ARGS[@]}" -q <<'SQL'
do $$ begin
 assert(select count(*)=1 and min(amount)=-25 from public.bf_coin_events where user_id='a2100000-0000-0000-0000-000000000001' and kind='minigame');
 assert(select balance=0 from public.bf_wallets where user_id='a2100000-0000-0000-0000-000000000001');
 assert(select count(*)=1 from public.bf_mini_xp_rewards where user_id='a2100000-0000-0000-0000-000000000001');
 raise notice 'PASS: competing YouKnow settlements debit a capped loss and award XP once; bots never get wallet events.';
end $$;
SQL
psql "${ARGS[@]}" -q -f "$ROOT/migrations/023_elemental_tier_crates.sql"
psql "${ARGS[@]}" -q -f "$ROOT/tests/elemental_tier_crates.sql"
psql "${ARGS[@]}" -q -f "$ROOT/tests/bulk_crates.sql"
psql "${ARGS[@]}" -q -f "$ROOT/migrations/024_duplicate_fusions.sql"
psql "${ARGS[@]}" -q -f "$ROOT/tests/duplicate_fusions.sql"
psql "${ARGS[@]}" -q <<'SQL'
insert into auth.users(id,email,raw_user_meta_data) values
 ('b2400000-0000-0000-0000-000000000001','fusion-race@game.test','{"username":"FusionRace"}');
select set_config('request.jwt.claim.sub','b2400000-0000-0000-0000-000000000001',false);
select public.bf_care_tick();
update public.bf_care_wallets set fusion_cells=2 where user_id=auth.uid();
update public.cards set copies=2 where id in(select id from public.cards where owner_id=auth.uid() order by id limit 2);
SQL
fuse_spares() {
 psql "${ARGS[@]}" -q -c "select set_config('request.jwt.claim.sub','b2400000-0000-0000-0000-000000000001',false); insert into public.cards(owner_id,name,element,power,category,recipe,fusion_duplicate_confirmed) select auth.uid(),'Concurrent fusion','Earth',0,'Fusion',jsonb_build_object('parents',jsonb_agg(id)),true from(select id from public.cards where owner_id=auth.uid() and category='Animal' order by id limit 2) x;" >"$1" 2>&1
}
fuse_spares "$TMP/fuse1.log" & F1=$!
fuse_spares "$TMP/fuse2.log" & F2=$!
S1=0;S2=0;wait "$F1" || S1=$?;wait "$F2" || S2=$?
if [[ "$S1" -eq 0 && "$S2" -eq 0 ]] || [[ "$S1" -ne 0 && "$S2" -ne 0 ]]; then
 cat "$TMP/fuse1.log" "$TMP/fuse2.log";echo "Expected exactly one spare-copy fusion";exit 1
fi
psql "${ARGS[@]}" -q <<'SQL'
do $$ begin
 assert(select fusion_cells=1 from public.bf_care_wallets where user_id='b2400000-0000-0000-0000-000000000001');
 assert(select count(*)=1 from public.cards where owner_id='b2400000-0000-0000-0000-000000000001' and category='Fusion');
 assert(select bool_and(copies=1) from public.cards where owner_id='b2400000-0000-0000-0000-000000000001' and category='Animal');
 raise notice 'PASS: simultaneous fusions consume one set of spares and one cell; competing request cannot consume a last copy.';
end $$;
SQL
psql "${ARGS[@]}" -q -f "$ROOT/migrations/025_care_level_loot.sql"
psql "${ARGS[@]}" -q <<'SQL'
create or replace function public.bf_random_int(p_limit integer) returns integer language sql volatile
 as $$select case when p_limit=400 then 175 else p_limit-1 end$$;
insert into auth.users(id,email,raw_user_meta_data) values
 ('c2500000-0000-0000-0000-000000000001','care-race@game.test','{"username":"CareRace"}');
select set_config('request.jwt.claim.sub','c2500000-0000-0000-0000-000000000001',false);
select public.bf_care_action('select',jsonb_build_object('request_id',gen_random_uuid(),'card_id',
 (select id from public.cards where owner_id=auth.uid() order by id limit 1)));
update public.bf_companions set xp=100 where user_id=auth.uid();
SQL
claim_care_level() {
 psql "${ARGS[@]}" -q -c "select set_config('request.jwt.claim.sub','c2500000-0000-0000-0000-000000000001',false); set role authenticated; select public.bf_care_action('claim_level',jsonb_build_object('level',1,'request_id',gen_random_uuid()));" >"$1" 2>&1
}
claim_care_level "$TMP/care1.log" & C1=$!
claim_care_level "$TMP/care2.log" & C2=$!
S1=0;S2=0;wait "$C1" || S1=$?;wait "$C2" || S2=$?
if [[ "$S1" -eq 0 && "$S2" -eq 0 ]] || [[ "$S1" -ne 0 && "$S2" -ne 0 ]]; then
 cat "$TMP/care1.log" "$TMP/care2.log";echo "Expected exactly one care level claim";exit 1
fi
psql "${ARGS[@]}" -q <<'SQL'
do $$ begin
 assert(select total_xp=250 and level=3 from public.profiles where id='c2500000-0000-0000-0000-000000000001');
 assert(select level=2 and xp=0 from public.bf_companions where user_id='c2500000-0000-0000-0000-000000000001');
 assert(select count(*)=1 from public.bf_care_receipts where user_id='c2500000-0000-0000-0000-000000000001' and event->>'kind'='level');
 raise notice 'PASS: simultaneous authenticated care level claims award account XP and one reward once.';
end $$;
SQL
psql "${ARGS[@]}" -q -f "$ROOT/migrations/026_youknow_win_bonus.sql"
psql "${ARGS[@]}" -q -f "$ROOT/tests/youknow_win_bonus.sql"
psql "${ARGS[@]}" -q -f "$ROOT/migrations/027_player_inbox.sql"
psql "${ARGS[@]}" -q -f "$ROOT/migrations/028_art_only_catalog.sql"
psql "${ARGS[@]}" -q -f "$ROOT/tests/art_only_catalog.sql"
psql "${ARGS[@]}" -q <<'SQL'
insert into auth.users(id,email,raw_user_meta_data) values
 ('d2700000-0000-0000-0000-000000000001','inboxadmin@game.test','{"username":"InboxRaceAdmin"}'),
 ('d2700000-0000-0000-0000-000000000002','inboxrace@game.test','{"username":"InboxRacePlayer"}');
insert into public.bf_admin_users(user_id) values('d2700000-0000-0000-0000-000000000001');
select set_config('request.jwt.claim.sub','d2700000-0000-0000-0000-000000000001',false);
set role authenticated;
select public.bf_inbox_send('{"request_id":"d2700000-0000-0000-0000-000000000003","audience":"player","target_id":"d2700000-0000-0000-0000-000000000002","title":"Race gift","body":"Two claims","gifts":[{"kind":"coins","quantity":77}]}');
reset role;
select set_config('request.jwt.claim.sub','d2700000-0000-0000-0000-000000000002',false);
set role authenticated;
do $$ begin
 assert(select count(*)=1 from public.bf_inbox_messages);
 assert(select count(*)=1 from public.bf_inbox_recipients);
 assert(public.bf_inbox_list()->>'unread')::int=1;
end $$;
reset role;
select set_config('request.jwt.claim.sub','d2700000-0000-0000-0000-000000000001',false);
set role authenticated;
do $$ begin
 assert(select count(*)=1 from public.bf_inbox_messages);
 assert(public.bf_inbox_list()->>'total')::int=0;
end $$;
reset role;
SQL
claim_inbox() {
 psql "${ARGS[@]}" -q -c "select set_config('request.jwt.claim.sub','d2700000-0000-0000-0000-000000000002',false); set role authenticated; select public.bf_inbox_claim((select id from public.bf_inbox_messages where request_id='d2700000-0000-0000-0000-000000000003'));" >"$1" 2>&1
}
claim_inbox "$TMP/inbox1.log" & I1=$!
claim_inbox "$TMP/inbox2.log" & I2=$!
wait "$I1";wait "$I2"
psql "${ARGS[@]}" -q <<'SQL'
do $$ begin
 assert(select balance=77 from public.bf_wallets where user_id='d2700000-0000-0000-0000-000000000002');
 assert(select count(*)=1 from public.bf_coin_events where user_id='d2700000-0000-0000-0000-000000000002' and kind='admin');
 assert(select count(*)=1 from public.bf_inbox_recipients where user_id='d2700000-0000-0000-0000-000000000002' and claimed_at is not null);
 raise notice 'PASS: restrictive authenticated RLS and two concurrent claims deliver the inbox gift once.';
end $$;
SQL
psql "${ARGS[@]}" -q -f "$ROOT/migrations/029_game_backgrounds.sql"
psql "${ARGS[@]}" -q -f "$ROOT/tests/game_backgrounds.sql"
psql "${ARGS[@]}" -q -f "$ROOT/migrations/030_public_matchmaking.sql"
psql "${ARGS[@]}" -q -f "$ROOT/tests/public_matchmaking.sql"
psql "${ARGS[@]}" -q -f "$ROOT/migrations/031_discovery_art_and_variants.sql"
psql "${ARGS[@]}" -q -f "$ROOT/tests/discovery_art.sql"
psql "${ARGS[@]}" -q -f "$ROOT/migrations/032_fusion_crate_and_card_odds.sql"
psql "${ARGS[@]}" -q -f "$ROOT/tests/fusion_crate.sql"
psql "${ARGS[@]}" -q -f "$ROOT/migrations/033_ranked_engine_and_triples.sql"
psql "${ARGS[@]}" -q -f "$ROOT/migrations/034_ranked_rewards_and_seasons.sql"
psql "${ARGS[@]}" -q <<'SQL'
insert into auth.users(id,email,raw_user_meta_data)
select ('e3000000-0000-0000-0000-00000000000'||n)::uuid,'public-race-'||n||'@test.invalid',
 jsonb_build_object('username','PublicRace'||n) from generate_series(1,3)n;
SQL
public_queue_jobs=()
for suffix in 1 2; do
  psql "${ARGS[@]}" -q -c "select set_config('request.jwt.claim.sub','e3000000-0000-0000-0000-00000000000$suffix',false); select public.bf_mini_lobby('quick_match','{\"game\":\"youknow\",\"capacity\":2}');" >/dev/null &
  public_queue_jobs+=("$!")
done
for job in "${public_queue_jobs[@]}"; do wait "$job"; done
psql "${ARGS[@]}" -q <<'SQL'
do $$declare rid uuid;begin
 select room_id into rid from public.bf_mini_seats where user_id='e3000000-0000-0000-0000-000000000001';
 assert(select room_id=rid from public.bf_mini_seats where user_id='e3000000-0000-0000-0000-000000000002');
 assert(select count(*)=2 from public.bf_mini_seats where room_id=rid);
 delete from public.bf_mini_rooms where id=rid;
 perform set_config('request.jwt.claim.sub','e3000000-0000-0000-0000-000000000001',true);
 perform public.bf_mini_lobby('create_public','{"game":"youknow","capacity":2}');
end $$;
SQL
public_join_jobs=()
for suffix in 2 3; do
  psql "${ARGS[@]}" -q <<SQL >/dev/null &
select set_config('request.jwt.claim.sub','e3000000-0000-0000-0000-00000000000$suffix',false);
do \$\$declare rid uuid;begin
 select id into rid from public.bf_mini_rooms where host_id='e3000000-0000-0000-0000-000000000001' and status='waiting' and kind='public';
 begin perform public.bf_mini_lobby('join_public',jsonb_build_object('room_id',rid));
 exception when others then
  if sqlerrm not ilike '%full%' then raise;end if;
 end;
end \$\$;
SQL
  public_join_jobs+=("$!")
done
for job in "${public_join_jobs[@]}"; do wait "$job"; done
psql "${ARGS[@]}" -q <<'SQL'
do $$declare rid uuid;begin
 select id into rid from public.bf_mini_rooms where host_id='e3000000-0000-0000-0000-000000000001' and status='waiting' and kind='public';
 assert(select count(*)=2 from public.bf_mini_seats where room_id=rid);
 raise notice 'PASS: two concurrent queue entries share one room; concurrent public joins cannot oversubscribe the final seat.';
end $$;
SQL
psql "${ARGS[@]}" -q -f "$ROOT/migrations/035_whop_store.sql" -f "$ROOT/migrations/036_ranked_readonly_grants.sql" \
 -f "$ROOT/migrations/037_solo_match_recovery.sql" -f "$ROOT/migrations/038_ranked_random_powers_normal_bots.sql" \
 -f "$ROOT/migrations/039_catalog_curation.sql" -f "$ROOT/migrations/040_retired_variant_catalog.sql"
psql "${ARGS[@]}" -q -f "$ROOT/tests/ranked_random_objectives.sql" -f "$ROOT/tests/solo_recovery.sql" \
 -f "$ROOT/tests/catalog_curation.sql"
psql "${ARGS[@]}" -q -f "$ROOT/migrations/041_care_xp_and_spar.sql" -f "$ROOT/migrations/042_active_catalog_lookup.sql" \
  -f "$ROOT/tests/catalog_curation.sql"
psql "${ARGS[@]}" -q -f "$ROOT/migrations/043_arena_background_pools.sql" -f "$ROOT/tests/arena_background_pools.sql"
# Earlier race fixtures use a constant RNG. Restore the real implementation
# before exercising all Cleaning outcomes and independent Breeding rolls.
psql "${ARGS[@]}" -q <<'SQL'
create or replace function public.bf_random_int(p_limit integer) returns integer
language plpgsql set search_path=public,pg_temp as $$
declare b bytea:=public.bf_random_bytes(4);n bigint;
begin
 if p_limit<=0 then raise exception 'Random limit must be positive';end if;
 n:=get_byte(b,0)::bigint*16777216+get_byte(b,1)::bigint*65536+get_byte(b,2)::bigint*256+get_byte(b,3);
 return mod(n,p_limit)::integer;
end $$;
SQL
psql "${ARGS[@]}" -q -f "$ROOT/migrations/044_care_activities.sql"
psql "${ARGS[@]}" -q -f "$ROOT/migrations/045_collection_fusion_discovery.sql" \
 -f "$ROOT/migrations/046_admin_variant_upload_path.sql" -f "$ROOT/migrations/047_youknow_personal_stakes.sql" \
 -f "$ROOT/migrations/048_ranked_weekly_prizes.sql" -f "$ROOT/migrations/049_profile_favorites_and_totals.sql" \
  -f "$ROOT/migrations/050_bible_hub_rewards.sql"
psql "${ARGS[@]}" -q -f "$ROOT/tests/ranked.sql"
psql "${ARGS[@]}" -q -f "$ROOT/migrations/051_positive_exploration_rewards.sql" \
 -f "$ROOT/tests/positive_exploration.sql"
psql "${ARGS[@]}" -q -f "$ROOT/migrations/052_global_weekly_raid.sql" -f "$ROOT/tests/raid.sql"
psql "${ARGS[@]}" -q -f "$ROOT/migrations/053_cosmetic_style_expansion.sql" -f "$ROOT/tests/cosmetic_expansion.sql"
# Continue the same disposable database through every remaining migration.
# Several migration-dependent regressions are intentionally run only after the
# final schema exists so their expectations match current behavior.
psql "${ARGS[@]}" -q <<'SQL'
insert into auth.users(id,email,raw_user_meta_data)
values('10e10000-0000-0000-0000-000000000001','pit-owner@game.test','{"username":"Joel Crespo"}')
on conflict(id) do nothing;
SQL
for file in "$ROOT"/migrations/*.sql; do
  prefix="$(basename "$file" | cut -d_ -f1)"
  if ((10#$prefix <= 53)); then continue; fi
  if [[ "$prefix" == "138" ]]; then
    # Earlier purchase-isolation tests deliberately shrink the disposable
    # catalog. Restore the curated seed before catalog-size migrations run.
    psql "${ARGS[@]}" -q -v animals="$(node "$ROOT/../scripts/seed-catalog.mjs" --curated --json)" <<'SQL'
select public.bf_seed_animal_catalog(:'animals'::jsonb);
SQL
    psql "${ARGS[@]}" -q -f "$ROOT/tests/local_minigame_art_fixture.sql"
  fi
  if [[ "$prefix" == "249" ]]; then
    psql "${ARGS[@]}" -q -f "$ROOT/tests/blackjack_league_draws_before_249.sql"
  fi
  if [[ "$prefix" == "265" ]]; then
    # Migration 260's numbered-release fixture is the current #5 in this
    # disposable database; restore the expected stipend copy before 265.
    psql "${ARGS[@]}" -q <<'SQL'
update public.bf_announcements
set update_number=5, body='Regular hourly and daily claims now award 100 coins each.'
where title='Connect Four difficulty modes';
SQL
  fi
  psql "${ARGS[@]}" -q -f "$file"
  if [[ "$prefix" == "688" ]]; then
    psql "${ARGS[@]}" -q -f "$ROOT/tests/roguelite_settlement_json_path.sql"
  fi
  if [[ "$prefix" == "576" ]]; then
    psql "${ARGS[@]}" -q -v allow_rollback_test=on -f "$ROOT/tests/beastdoku_hint_limits.sql"
    if [[ "${BEAST_STOP_AFTER_BEASTDOKU_HINT_LIMIT_TEST:-0}" == "1" ]]; then
      echo "Focused Beastdoku Hard hint-limit and answer-check test passed."
      exit 0
    fi
  fi
  if [[ "$prefix" == "424" ]]; then
    psql "${ARGS[@]}" -q -f "$ROOT/tests/minigame_card_play_rewards.sql"
    if [[ "${BEAST_STOP_AFTER_YOUKNOW_CARD_PLAY_REWARDS:-0}" == "1" ]]; then
      echo "Focused YouKnow per-card reward test passed."
      exit 0
    fi
  fi
  if [[ "$prefix" == "331" ]]; then
    psql "${ARGS[@]}" -q -f "$ROOT/tests/care_claim_batches_and_leaderboard.sql"
  fi
  if [[ "$prefix" == "333" ]]; then
    psql "${ARGS[@]}" -q -f "$ROOT/tests/lifelong_rarity_bible_milestones.sql"
    psql "${ARGS[@]}" -q -v allow_rollback_test=on -f "$ROOT/tests/daily_quest_milestone_updates.sql"
    if [[ "${BEAST_STOP_AFTER_DAILY_QUEST_UPDATE_TEST:-0}" == "1" ]]; then
      echo "Focused daily quest and milestone test passed."
      exit 0
    fi
  fi
  if [[ "$prefix" == "840" ]]; then
    psql "${ARGS[@]}" -q -v allow_rollback_test=on -f "$ROOT/tests/quest_timeout_resilience.sql"
    if [[ "${BEAST_ONLY_QUEST_TIMEOUT_RESILIENCE_TEST:-0}" == "1" ]]; then
      echo "Focused quest timeout and retry-safety test passed."
      exit 0
    fi
  fi
  if [[ "$prefix" == "334" ]]; then
    psql "${ARGS[@]}" -q -f "$ROOT/tests/birthday_coin_reward.sql"
    if [[ "${BEAST_STOP_AFTER_FIXED_BIRTHDAY_TEST:-0}" == "1" ]]; then
      echo "Focused fixed Birthday coin reward test passed."
      exit 0
    fi
  fi
  if [[ "$prefix" == "335" ]]; then
    psql "${ARGS[@]}" -q -f "$ROOT/tests/golden_cards_and_breeding.sql"
    if [[ "${BEAST_STOP_AFTER_GOLDEN_TEST:-0}" == "1" ]]; then
      echo "Focused Golden-card breeding coin test passed."
      exit 0
    fi
  fi
  if [[ "$prefix" == "336" ]]; then
    psql "${ARGS[@]}" -q -f "$ROOT/tests/care_level_loot.sql"
  fi
  if [[ "$prefix" == "337" ]]; then
    psql "${ARGS[@]}" -q -f "$ROOT/tests/care_activities.sql"
    psql "${ARGS[@]}" -q -f "$ROOT/tests/care_xp_rebase_fixture_before.sql"
  fi
  if [[ "$prefix" == "338" ]]; then
    psql "${ARGS[@]}" -q -f "$ROOT/tests/care_xp_curve_double_and_rebase.sql"
  fi
  if [[ "$prefix" == "366" ]]; then
    psql "${ARGS[@]}" -q -f "$ROOT/tests/weekly_raffle_multi_prize_draws.sql"
    if [[ "${BEAST_STOP_AFTER_RAFFLE_TEST:-0}" == "1" ]]; then
      echo "Focused weekly raffle multi-prize test passed."
      exit 0
    fi
  fi
  if [[ "$prefix" == "165" ]]; then
    # Exercise the legacy three-outcome Blessed Crate before migration 189
    # replaces it with the all-rewards result.
    psql "${ARGS[@]}" -q -f "$ROOT/tests/bible.sql"
  fi
  if [[ "$prefix" == "308" ]]; then
    psql "${ARGS[@]}" -q -f "$ROOT/tests/care_xp_levels.sql"
    psql "${ARGS[@]}" -q -f "$ROOT/tests/care_pet_slots.sql"
  fi
  if [[ "$prefix" == "322" ]]; then
    # This test exercises special gifts and the quest coin-event trigger.
    psql "${ARGS[@]}" -q -f "$ROOT/tests/player_inbox.sql"
  fi
  if [[ "$prefix" == "281" ]]; then
    psql "${ARGS[@]}" -q -f "$ROOT/tests/exclusive_catalog_cards.sql"
  fi
  if [[ "$prefix" == "273" ]]; then
    psql "${ARGS[@]}" -q -f "$ROOT/tests/new_player_welcome_trade_cooldown.sql"
  fi
  if [[ "$prefix" == "284" ]]; then
    psql "${ARGS[@]}" -q -f "$ROOT/tests/care_hourly_hunger_and_exploration_card_rate.sql"
  fi
  if [[ "$prefix" == "290" ]]; then
    psql "${ARGS[@]}" -q -f "$ROOT/tests/care_mythic_breeding_and_exploration_tiers.sql"
    if [[ "${BEAST_STOP_AFTER_CARE_MYTHIC_TEST:-0}" == "1" ]]; then
      echo "Focused Care Den migration test passed."
      exit 0
    fi
  fi
  if [[ "$prefix" == "292" ]]; then
    psql "${ARGS[@]}" -q -f "$ROOT/tests/care_mythic_breeding_500_food_and_random_duplicates.sql"
    if [[ "${BEAST_STOP_AFTER_CARE_MYTHIC_500_TEST:-0}" == "1" ]]; then
      echo "Focused 500-food Mythic breeding test passed."
      exit 0
    fi
  fi
  if [[ "$prefix" == "293" ]]; then
    psql "${ARGS[@]}" -q -f "$ROOT/tests/admin_shop_item_inbox_gifts.sql"
  fi
  if [[ "$prefix" == "294" ]]; then
    psql "${ARGS[@]}" -q -f "$ROOT/tests/birthday_rewards.sql"
  fi
  if [[ "$prefix" == "297" ]]; then
    psql "${ARGS[@]}" -q -f "$ROOT/tests/monochrome_card_finish.sql"
    if [[ "${BEAST_STOP_AFTER_MONOCHROME_TEST:-0}" == "1" ]]; then
      echo "Focused Monochrome-card migration test passed."
      exit 0
    fi
  fi
  if [[ "$prefix" == "307" ]]; then
    psql "${ARGS[@]}" -q -f "$ROOT/tests/lifelong_quest_variant_milestones.sql"
    if [[ "${BEAST_STOP_AFTER_QUEST_VARIANT_TEST:-0}" == "1" ]]; then
      echo "Focused lifelong quest variant test passed."
      exit 0
    fi
  fi
  if [[ "$prefix" == "309" ]]; then
    psql "${ARGS[@]}" -q -v allow_rollback_test=on -f "$ROOT/tests/fusion_artwork_recovery.sql"
  fi
  if [[ "$prefix" == "348" ]]; then
    # This suite includes trophy prizes, introduced by migration 348, while
    # still using the single-goal response shape.
    psql "${ARGS[@]}" -q -f "$ROOT/tests/community_weekly_goal.sql"
  fi
  if [[ "$prefix" == "353" ]]; then
    psql "${ARGS[@]}" -q -f "$ROOT/tests/community_weekly_goals_multiple.sql"
  fi
  if [[ "$prefix" == "471" ]]; then
    psql "${ARGS[@]}" -q -f "$ROOT/tests/community_weekly_goal_schedule.sql"
    if [[ "${BEAST_STOP_AFTER_COMMUNITY_GOAL_SCHEDULE_TEST:-0}" == "1" ]]; then
      echo "Focused scheduled community-goal test passed."
      exit 0
    fi
  fi
  if [[ "$prefix" == "474" ]]; then
    psql "${ARGS[@]}" -q -f "$ROOT/tests/generated_devotional_submission_privacy.sql"
    if [[ "${BEAST_STOP_AFTER_GENERATED_DEVOTIONAL_SUBMISSION_TEST:-0}" == "1" ]]; then
      echo "Focused generated-devotional privacy test passed."
      exit 0
    fi
  fi
  if [[ "$prefix" == "354" ]]; then
    psql "${ARGS[@]}" -q -f "$ROOT/tests/card_grading_returns_and_regrade.sql"
    if [[ "${BEAST_STOP_AFTER_CARD_GRADING_TEST:-0}" == "1" ]]; then
      echo "Focused delayed grading, expedite and one-time regrade test passed."
      exit 0
    fi
  fi
  if [[ "$prefix" == "699" ]]; then
    psql "${ARGS[@]}" -q -f "$ROOT/tests/custom_card_rarity_before_grading.sql"
  fi
  if [[ "$prefix" == "454" ]]; then
    psql "${ARGS[@]}" -q -f "$ROOT/tests/trading_market_card_cosmetics.sql"
    if [[ "${BEAST_STOP_AFTER_TRADE_CARD_COSMETICS_TEST:-0}" == "1" ]]; then
      echo "Focused trading-market card cosmetics test passed."
      exit 0
    fi
  fi
  if [[ "$prefix" == "313" ]]; then
    psql "${ARGS[@]}" -q -f "$ROOT/tests/crate_inventory_open_steps_before_365.sql"
    if [[ "${BEAST_STOP_AFTER_CRATE_INVENTORY_STEPS_TEST:-0}" == "1" ]]; then
      echo "Focused crate inventory batch test passed."
      exit 0
    fi
  fi
  if [[ "$prefix" == "365" ]]; then
    psql "${ARGS[@]}" -q -f "$ROOT/tests/crate_inventory_open_steps.sql"
    if [[ "${BEAST_STOP_AFTER_CRATE_QUICK_STATE_TEST:-0}" == "1" ]]; then
      echo "Focused crate quick-state and interrupted-batch test passed."
      exit 0
    fi
  fi
  if [[ "$prefix" == "605" ]]; then
    psql "${ARGS[@]}" -q -f "$ROOT/tests/graded_card_pack_opening_recovery.sql"
    if [[ "${BEAST_STOP_AFTER_GRADED_PACK_RECOVERY_TEST:-0}" == "1" ]]; then
      echo "Focused graded-pack interrupted-opening and replay test passed."
      exit 0
    fi
  fi
  if [[ "$prefix" == "320" ]]; then
    psql "${ARGS[@]}" -q -f "$ROOT/tests/fusion_finish_ingredients.sql"
    if [[ "${BEAST_STOP_AFTER_FUSION_FINISH_TEST:-0}" == "1" ]]; then
      echo "Focused fusion finish ingredient test passed."
      exit 0
    fi
  fi
  if [[ "$prefix" == "316" ]]; then
    psql "${ARGS[@]}" -q -f "$ROOT/tests/arena_four_triple_deck_limit.sql"
    if [[ "${BEAST_STOP_AFTER_ARENA_TRIPLE_LIMIT_TEST:-0}" == "1" ]]; then
      echo "Focused Arena four-triple deck limit test passed."
      exit 0
    fi
  fi
  if [[ "$prefix" == "565" ]]; then
    psql "${ARGS[@]}" -q -f "$ROOT/tests/triple_fusion_rarity_limit.sql"
    if [[ "${BEAST_ONLY_TRIPLE_FUSION_RARITY_TEST:-0}" == "1" ]]; then
      echo "Focused triple Fusion rarity-tier test passed."
      exit 0
    fi
  fi
  if [[ "$prefix" == "324" ]]; then
    psql "${ARGS[@]}" -q -f "$ROOT/tests/care_legendary_breeding_100_food_and_1_to_4_duplicates.sql"
    if [[ "${BEAST_STOP_AFTER_LEGENDARY_BREEDING_TEST:-0}" == "1" ]]; then
      echo "Focused 100-food Legendary breeding test passed."
      exit 0
    fi
  fi
  if [[ "$prefix" == "425" ]]; then
    psql "${ARGS[@]}" -q -f "$ROOT/tests/weekend_medals_gems_and_admin_gifts.sql"
    if [[ "${BEAST_STOP_AFTER_WEEKEND_CURRENCY_GIFTS_TEST:-0}" == "1" ]]; then
      echo "Focused weekend medal/gem and Inbox gift test passed."
      exit 0
    fi
  fi
  if [[ "$prefix" == "426" ]]; then
    psql "${ARGS[@]}" -q -f "$ROOT/tests/hourly_stipend_eastern_hour.sql"
    if [[ "${BEAST_STOP_AFTER_EASTERN_HOURLY_STIPEND_TEST:-0}" == "1" ]]; then
      echo "Focused Eastern hourly stipend test passed."
      exit 0
    fi
  fi
  if [[ "$prefix" == "427" ]]; then
    psql "${ARGS[@]}" -q -f "$ROOT/tests/daily_spinner_12_hour_cooldown.sql"
    if [[ "${BEAST_STOP_AFTER_DAILY_SPINNER_TEST:-0}" == "1" ]]; then
      echo "Focused 12-hour Daily Spinner cooldown test passed."
      exit 0
    fi
  fi
  if [[ "$prefix" == "477" ]]; then
    psql "${ARGS[@]}" -q -f "$ROOT/tests/daily_spinner_odds_and_cosmetics.sql"
  fi
  if [[ "$prefix" == "428" ]]; then
    psql "${ARGS[@]}" -q -f "$ROOT/tests/youknow_card_play_stake_settlement.sql"
    if [[ "${BEAST_STOP_AFTER_YOUKNOW_CARD_STAKE_TEST:-0}" == "1" ]]; then
      echo "Focused YouKnow signed card-play settlement test passed."
      exit 0
    fi
  fi
  if [[ "$prefix" == "429" ]]; then
    psql "${ARGS[@]}" -q -f "$ROOT/tests/negative_balance_bet_guard.sql"
    if [[ "${BEAST_STOP_AFTER_NEGATIVE_BALANCE_BET_TEST:-0}" == "1" ]]; then
      echo "Focused negative-balance wager guard test passed."
      exit 0
    fi
  fi
  if [[ "$prefix" == "430" ]]; then
    psql "${ARGS[@]}" -q -f "$ROOT/tests/care_playpen_ball_catch.sql"
    if [[ "${BEAST_STOP_AFTER_PLAYPEN_BALL_TROPHY_TEST:-0}" == "1" ]]; then
      echo "Focused Playpen ball trophy reward test passed."
      exit 0
    fi
  fi
  if [[ "$prefix" == "450" ]]; then
    psql "${ARGS[@]}" -q -f "$ROOT/tests/crate_duplicate_finishes.sql"
    if [[ "${BEAST_STOP_AFTER_CRATE_DUPLICATE_FINISH_TEST:-0}" == "1" ]]; then
      echo "Focused crate duplicate finish exclusion test passed."
      exit 0
    fi
  fi
  if [[ "$prefix" == "475" ]]; then
    psql "${ARGS[@]}" -q -f "$ROOT/tests/graded_card_reward_exclusions.sql"
    if [[ "${BEAST_STOP_AFTER_GRADED_CARD_REWARD_EXCLUSION_TEST:-0}" == "1" ]]; then
      echo "Focused graded-card reward exclusion test passed."
      exit 0
    fi
  fi
done
psql "${ARGS[@]}" -q -f "$ROOT/tests/complex_synergy_link_nonmythic_power.sql"
psql "${ARGS[@]}" -q -f "$ROOT/tests/roguelite_relic_shop_price_increase.sql"
psql "${ARGS[@]}" -q -f "$ROOT/tests/roguelite_upgrade_pricing.sql"
psql "${ARGS[@]}" -q -f "$ROOT/tests/fakimal_multi_element_catalog.sql"
psql "${ARGS[@]}" -q -f "$ROOT/tests/complex_locked_opponent_turn_recovery.sql"
psql "${ARGS[@]}" -q -f "$ROOT/tests/animal_quiz_fifteen_second_timer.sql"
psql "${ARGS[@]}" -q -f "$ROOT/tests/animal_quiz_question_batch_recovery.sql"
psql "${ARGS[@]}" -q -f "$ROOT/tests/youknow_personal_stakes.sql"
psql "${ARGS[@]}" -q -f "$ROOT/tests/gladiator_inbox_claims.sql"
psql "${ARGS[@]}" -q -f "$ROOT/tests/blackjack_league_draws.sql"
psql "${ARGS[@]}" -q -f "$ROOT/tests/admin_submission_email_outbox.sql"
psql "${ARGS[@]}" -q -v animated_race_only=1 -f "$ROOT/tests/ranked.sql"
psql "${ARGS[@]}" -q -f "$ROOT/tests/ranked_weekly.sql"
psql "${ARGS[@]}" -q -f "$ROOT/tests/illustrated_card_rewards_and_spar.sql"
psql "${ARGS[@]}" -q -f "$ROOT/tests/care_playpen_spar_bonus.sql"
psql "${ARGS[@]}" -q -f "$ROOT/tests/care_level_lifetime_milestones.sql"
psql "${ARGS[@]}" -q -f "$ROOT/tests/discoveries_admin_minigames.sql" \
  -f "$ROOT/tests/hub_page_backgrounds.sql" -f "$ROOT/tests/profile_notes.sql" \
  -f "$ROOT/tests/youknow_team_choice.sql" \
  -f "$ROOT/tests/youknow_lobby_ready_gate.sql" \
  -f "$ROOT/tests/admin_player_resource_removal.sql" -f "$ROOT/tests/blackjack_solo_dealer.sql"
psql "${ARGS[@]}" -q -v allow_rollback_test=on -f "$ROOT/tests/ai_devotional_rewards.sql"
psql "${ARGS[@]}" -q -f "$ROOT/tests/community_weekly_goal_deletion.sql" \
 -f "$ROOT/tests/inbox_coin_gifts_fixed_amount.sql" \
 -f "$ROOT/tests/cosmetic_food_crate.sql" \
 -f "$ROOT/tests/variant_pack_catalog.sql" \
 -f "$ROOT/tests/shop_pack_variant_bonus.sql" \
 -f "$ROOT/tests/fusion_crate_registry_eligibility.sql" \
 -f "$ROOT/tests/room_raids.sql" -f "$ROOT/tests/minigame_art_only.sql" \
 -f "$ROOT/tests/weekly_raid_damage_pool_and_vouchers.sql" \
  -f "$ROOT/tests/solo_raid_team_rewards.sql" \
 -f "$ROOT/tests/care_xp_upgrade.sql" \
 -f "$ROOT/tests/inbox_message_deletion.sql"
ART_ONLY_BEFORE="$(psql "${ARGS[@]}" -At -c "select art_only from public.bf_catalog_presentation where singleton")"
if [[ "$ART_ONLY_BEFORE" != "t" && "$ART_ONLY_BEFORE" != "f" ]]; then
 echo "Could not read the catalog art-only setting for the Bible crate race fixture" >&2
 exit 1
fi
psql "${ARGS[@]}" -q <<'SQL'
update public.bf_catalog_presentation set art_only=false where singleton;
insert into public.bf_animal_catalog(name,element,power,rarity,species,art_seed)
values
 ('Bible race fixture air mythic','Air',1,'mythical','bird',90101),
 ('Bible race fixture earth mythic','Earth',2,'mythical','mammal',90102),
 ('Bible race fixture water mythic','Water',3,'mythical','fish',90103)
on conflict do nothing;
insert into public.bf_shared_defaults(identity,image_path)
select 'animal:'||id::text,'test/bible-race-fixture.png'
from public.bf_animal_catalog where name like 'Bible race fixture %'
on conflict(identity) do update set image_path=excluded.image_path;
do $$begin
 assert (select count(distinct element)=3 from public.bf_crate_animal_pool
   where rarity='mythical' and element in('Air','Earth','Water')),
  'Bible crate race fixture needs an eligible Mythic for every element';
end$$;
SQL
psql "${ARGS[@]}" -q <<'SQL'
insert into auth.users(id,email,raw_user_meta_data) values('b1b1e000-0000-0000-0000-000000000003','bible-race@game.test','{"username":"BibleRaceQA"}');
select public.bf_bible_state('b1b1e000-0000-0000-0000-000000000003','b1b1e000-0000-0000-0000-000000000004');
update public.bf_bible_progress set seconds=600 where user_id='b1b1e000-0000-0000-0000-000000000003';
SQL
for n in 1 2; do
 psql "${ARGS[@]}" -q -c "select public.bf_bible_claim('b1b1e000-0000-0000-0000-000000000003','b1b1e000-0000-0000-0000-000000000005')" >"$TMP/bible-claim-$n.log" &
 if [[ "$n" == 1 ]]; then FIRST=$!; else SECOND=$!; fi
done
wait "$FIRST"; wait "$SECOND"
psql "${ARGS[@]}" -q -c "update public.bf_bible_progress set sealed_crates=1,pending_outcome=1 where user_id='b1b1e000-0000-0000-0000-000000000003'"
for n in 1 2; do
 psql "${ARGS[@]}" -q -c "select public.bf_bible_open_crate('b1b1e000-0000-0000-0000-000000000003','b1b1e000-0000-0000-0000-000000000006')" >"$TMP/bible-open-$n.log" &
 if [[ "$n" == 1 ]]; then FIRST=$!; else SECOND=$!; fi
done
wait "$FIRST"; wait "$SECOND"
psql "${ARGS[@]}" -q -v art_only_before="$ART_ONLY_BEFORE" <<'SQL'
update public.bf_catalog_presentation set art_only=:'art_only_before' where singleton;
SQL
psql "${ARGS[@]}" -q <<'SQL'
do $$begin
 assert(select successful_claims=1 and seconds=0 and sealed_crates=0 from public.bf_bible_progress where user_id='b1b1e000-0000-0000-0000-000000000003'),
  format('Bible race state mismatch: %s',coalesce((select jsonb_build_object(
   'successful_claims',successful_claims,'seconds',seconds,'sealed_crates',sealed_crates)::text
   from public.bf_bible_progress where user_id='b1b1e000-0000-0000-0000-000000000003'),'no progress row'));
 assert(select count(*)=1 from public.bf_bible_claims where user_id='b1b1e000-0000-0000-0000-000000000003');
 assert(select count(*)=1 from public.bf_blessed_openings where user_id='b1b1e000-0000-0000-0000-000000000003');
 assert(select count(*)=2 and sum(amount)=10100 from public.bf_coin_events where user_id='b1b1e000-0000-0000-0000-000000000003' and kind='bible');
 raise notice 'PASS two independent connections race reading claims and Blessed Crate opens: one receipt and one reward each.';
end $$;
SQL
# Optional local-only bridge for authenticated browser tests. No remote DB URL.
if [[ -n "${BEAST_TEST_READY_FILE:-}" ]]; then
 printf '{"host":"%s","port":55439,"user":"%s","database":"beast_fusion_test"}' "$TMP" "$USER_NAME" >"$BEAST_TEST_READY_FILE"
 while [[ ! -f "${BEAST_TEST_STOP_FILE:?Set a temporary stop-file path}" ]]; do sleep 1; done
fi
