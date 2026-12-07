# Beast Fusion Offline Android Transfer Map

This is a source-code audit for the approved, one-time transfer. It does not query or change production player data. The transfer must read only the authenticated player's own state, import into a new local profile, and never write back to the online game.

## Read-only source inventory

| Player data | Current online source | Local destination / handling |
| --- | --- | --- |
| Profile | `profiles` row, keyed by the authenticated user UUID | Create a local profile and save slot. Copy supported display and progression fields; do not persist the Supabase UUID, email, auth metadata, or tokens. |
| Owned cards | `cards` rows filtered to the authenticated owner, with `copies > 0` | `offline_cards`; retain rarity, elements, recipes, variants, finishes, custom-card state, crop, and metadata needed by local play. Rewrite all card references consistently if IDs are remapped. |
| Grading | `bf_card_grading_state` and per-card grading fields | `offline_graded_card_copies`; preserve each copy's grade and pending/graded status. Do not turn unfinished server timers into a new online grading request. |
| Pet names and ownership | `bf_care_pet_nicknames`, `bf_companions`, and `bf_care_state` | `offline_pets` plus feature state; preserve pet level, XP, slots, nickname, hunger/injury, active exploration, breeding, and owned care resources where supported. Convert deadlines to local timestamps and define offline time behavior before enabling timed activities. |
| Decks | `decks` rows owned by the account | `offline_decks`; rewrite card IDs using the same card map. |
| Wallet and item balances | `bf_wallets`, `bf_economy_state_lite`, and `bf_care_state` | Seed `offline_wallets` and `offline_inventory` from confirmed balances only. Do not fabricate old ledger events or import server-only claim tokens. |
| Card cosmetics and variants | `bf_cosmetics_state`, `bf_discovery_art_state`, `bf_card_grading_state`, and card-owned variant metadata | `offline_cosmetics` and card records; retain only owned/equipped items and variants. Filter submissions and catalog-wide data rather than copying every user's or every player's private content. |
| Avatar cosmetics and level rewards | `bf_avatar_cosmetics_state`, `bf_level_reward_state`, and profile cosmetic fields | Local profile/cosmetic state. Transfer owned/equipped unlocks, not claimable server receipts that could be redeemed again. |
| Match history | `matches` (the web loader currently reads the latest 20) | Optional local history only for modes that are ported. Active online matches are not resumable as offline games. |
| Device preferences | Many game/UI preferences are stored in browser `localStorage`; they are not account rows | Apply Android defaults unless a separate, explicit browser-settings export is added. Signing in on Android cannot read the existing browser's local storage. |
| Achievements, quests, and game-specific progress | Many feature-specific RPCs and tables; no single account export currently assembles them | Add explicit per-feature serializers as each mode is ported. Import only settled ownership/progress; do not import pending server claims or shared rankings. |
| Card and cosmetic artwork | Supabase Storage paths, signed URLs, and catalog art metadata | Download permitted, account-owned assets during the transfer; validate type, byte size, and checksum; rewrite paths to local content IDs. Shared catalog art should come from approved bundled content. |

## Important transfer hazards

1. **Do not reuse the web app's normal startup reload.** `App.tsx` calls `collectCompletionBonus`, `collectMinigameTreasureBonus`, and `collectLevelRewardsOnLoad` while loading the account. Those are settlement/claim operations. The migration exporter must be a separate read-only path and must never call them.
2. **Derive identity from the live auth session.** The exporter must verify the signed-in user, use account-scoped reads/RLS, and ignore any client-supplied user ID. Never use the Supabase service-role key in the Android app.
3. **Do not persist credentials.** Remove the temporary auth session after the local import is validated. The APK's optional Internet permission exists only to support the explicit transfer flow; new local players and all gameplay after transfer must make no requests.
4. **Treat art as part of the transfer.** A database row with a remote `image_path` is not an offline-ready card. Preserve transparency, validate formats, bound total transfer size, and verify every local file before committing the save.
5. **The existing JSON backup is not the transfer format.** `beast-fusion-offline-save` v1 is capped at 20 MB and contains no binary asset package or online-to-local identity map. Define a separately versioned transfer manifest with content hashes, limits, and an ID remapping table; stream/download assets before the single SQLite import transaction.
6. **Import atomically into an independent profile.** Validate the complete manifest and all foreign-key/reference relationships first. Then write profile, slot, cards, decks, inventory, pets, cosmetics, settings, and supported progress in one transaction. A retry must detect a completed transfer receipt and must not duplicate rewards or inventory.
7. **Resolve device-only settings honestly.** Account-backed avatar/profile choices can transfer. Existing browser-only audio, display, and navigation preferences are unavailable to an Android sign-in flow unless the web app separately exports them.

## Local schema work identified

- Schema v1 already has profile/save-slot isolation, wallets, inventory, cards, graded copies, decks, pets, achievements, cosmetics, settings, content-pack metadata, and recovery snapshots.
- Add a separate transfer-manifest version and completion receipt; do not overload the offline backup version.
- Extend content-pack/asset metadata with content ID, local path, media type, byte size, and cryptographic hash so asset validation and later APK updates are deterministic.
- Add explicit per-feature serializers for achievements, quest progress, care state, raid state, and each ported game's save/history as their mechanics become local.
- Define how a transfer's account-level XP, pet levels, and timed activities map to local progression. Do not settle or replay any online rewards as part of mapping.
- Keep local-generated UUIDs and an import-only mapping from source IDs to local IDs. Remove the mapping after all references are rewritten unless a specific recovery need requires retaining it.

## Current implementation status

The source account transfer is not implemented. The existing local JSON backup/import works only between offline profiles; the raid-template snapshot is a separate read-only content bundle. This map records the safe boundary and data coverage needed before the in-app transfer can be built.
