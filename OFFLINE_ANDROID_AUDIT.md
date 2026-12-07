# Beast Fusion Offline Android Audit

**Audit date:** 2026-12-07  
**Scope:** Repository architecture and checked-in assets. Production player data was not queried or changed. With approval, only the six active room-raid catalog templates and their referenced approved catalog artwork were read and bundled.

## Summary

The existing product is a connected web game, not a self-contained web client that can be switched to offline mode with a single setting. Gameplay and economy logic are split between the React client, an Express API, PostgreSQL/Supabase RPCs and triggers, scheduled workers, and remote media. Simply placing the current website in a WebView would still require authentication, network services, and remote artwork.

`OFFLINE_ANDROID_FEATURE_MAP.md` maps all 57 current web routes to their offline status and remaining local replacement or online-only disposition.

`OFFLINE_ANDROID_TRANSFER_MAP.md` inventories the account-scoped transfer sources, identifies startup side effects that must not run during migration, and specifies the transfer validation and asset-import boundary.

The offline build currently compiles as an independent Capacitor app with a SQLite profile/save foundation and local Chess, Checkers, Connect Four, and Word Rush. These modes use local game rules and reward settlement, and JSON backups import as a separate local profile. A read-only raid catalog snapshot now includes six active room-raid templates and 11 optimized WebP boss/background images totaling about **1.17 MB**. Raid combat and reward claiming are not implemented yet, and the general creature/card catalog is still absent. The rest of the game is not included yet. Its full generated web bundle is about **3.73 MB** (3.69 MB minified JavaScript); the initial entry stays near **353 KB** because the 3.38 MB Word Rush dictionary chunk loads only when that game is opened. The current source tree contains about **34.2 MB** of checked-in files across `src/assets`, `src/offline-public`, and `public`; that includes multi-megabyte instructional videos and duplicate logo variants that are not automatically included in the offline build. The total remote art library size is unknown and must be measured before choosing additional content for the APK.

## 1. Supabase dependencies

- The web client initializes `@supabase/supabase-js` using `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`. The main app uses Supabase Auth, Postgres queries/RPCs, realtime channels, and Storage.
- About 159 non-test source files import the shared Beast Fusion database module. This is a broad dependency surface, not a small set of calls that can be replaced at the application root.
- The API server uses `VITE_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and `SUPABASE_DATABASE_URL` for server-authorized REST, direct PostgreSQL, storage signing, and SQL-backed operations.
- The repository contains **890 Supabase SQL migration files**. Their functions, triggers, constraints, and scheduled-work assumptions need to be inventoried before deciding which mechanics can be shared and which need local equivalents.

## 2. Replit and other backend dependencies

- The Express API server is a separate artifact and serves the client’s `/api/beast/...` actions.
- `artifacts/api-server/src/lib/objectStorage.ts` uses the Replit object-storage sidecar and Replit-managed credentials. Those storage calls cannot run in an APK.
- Server-side packages and services include PostgreSQL/Drizzle, Supabase Storage, Cloudflare AI for generated art/content, and Whop for paid checkout and payment verification.
- Other server features include Resend or push delivery paths, scheduled workers, moderation, catalog reloads, and server-authoritative reward settlement. Online-only features must remain in the website and must not receive offline writes.

## 3. Remote asset dependencies

- The checked-in web stylesheet imports Google Fonts. The separate offline entry does not import that stylesheet and currently uses system fonts.
- Game artwork is mostly addressed by storage paths and resolved through Supabase Storage, signed URLs, or helper APIs. Known buckets include card art, catalog art, care treasures, arena music, avatar hats, login-feature media, discovery art, and stickers.
- Some server routes proxy or sign media. The source also includes Cloudflare-generated artwork workflows and Replit object storage for public assets.
- Checked-in assets total approximately **34.2 MB** (including the 1.17 MB raid pack under `src/offline-public`). This is not the full game asset requirement: remote storage size, formats, duplication, and per-feature essentiality remain unmeasured.
- The app source still has no complete creature/catalog seed; most creature, treasure, and cosmetic metadata is queried from PostgreSQL. The raid-only snapshot is intentionally limited to six available templates and approved boss/background art.
- The current offline web bundle is about **3.73 MB** (3.69 MB minified JavaScript), including the locally lazy-loaded Word Rush dictionary; the initial entry is about **353 KB**. Raid boss and background artwork is bundled; the general creature catalog, other game art, and music are not. No reliable final APK storage estimate is possible until the remaining offline features and media are selected. Optional large collections should not be silently bundled.

## 4. Server-owned gameplay and economy

The API has **27 non-test Beast Fusion route modules**, in addition to health and catalog routes. The route groups cover account/profile data, fusion creation and generated art, catalog actions, store verification, minigame results, Bible/trivia, Beastdoku, Peggle, Chess, Checkers, Word Rush, Complex Mode, Trophy Wars upgrades, showcases, moderation, and push. Room raids, rewards, leaderboards, Care Den, card grading, and inventory also depend on database RPCs, triggers, or direct Supabase operations.

For each feature, the port must distinguish:

1. reusable deterministic rules already in client/shared code;
2. server-authoritative rules that need a local implementation and focused tests;
3. features that require online players, payments, moderation, or shared state and should be disabled or labeled online-only.

The current Chess, Checkers, Connect Four, and Word Rush slices are the first vertical slices, not a gameplay-parity claim for the rest of the application.

## 5. Features that currently do not work in the offline edition

- Chess, Checkers, and Connect Four against local AI plus Word Rush with a bundled dictionary are the first ported gameplay slices. The offline app can now browse a bundled raid-template catalog, but raid combat, pet enrollment, and reward claiming are not connected to SQLite. Cards, collection browsing, packs, fusions, pets, Care Den, grading, achievements, cosmetics, Trophy Wars, other minigames, seasonal events, and their reward systems are not yet connected.
- There is no complete offline catalog/content manifest or starter collection. The raid catalog has local image paths and optimized artwork; local image resolution for other content, a music bundle, and downloadable content are not implemented.
- Online PvP, shared rooms, trading, public leaderboards, paid checkout, recurring account sign-in/sync, push, remote moderation, generated art, and server-based content are not part of ongoing local play. The approved one-time sign-in and progress transfer has not been implemented yet; after a verified transfer, the game must make no recurring network requests. Local simulated leaderboard competitors and raid participants are intended to stay clearly labeled as bots, affect only local standings and raid scaling, and never claim prizes; those simulations are not implemented yet.
- Android Back now closes the latest open disclosure first, then an open Word Rush panel, then follows WebView history or exits at the root. Returning to the foreground refreshes the active local profile/slot and reloads feature state from SQLite. A fresh APK install, offline launch, SQLite database creation, and background/resume flow passed on an Android 11 (API 30) AOSP emulator with Wi-Fi and mobile data disabled.
- Screen orientation follows Android's device setting with responsive layouts rather than a forced lock. Release App Bundle builds are unsigned; store signing and update delivery are not configured.

## 6. Current local data model and required changes

The initial SQLite schema is version 1 and has 18 domain tables for profiles, save slots, currency, inventory, cards, graded copies, decks, pets, game results/state, raids, achievements, cosmetics, settings, content-pack metadata, and recovery snapshots. It is a foundation, not yet the full application data model.

Already implemented in the offline foundation:

- independent local profiles and multiple save slots;
- isolated currency wallets with transactional, idempotent changes;
- versioned schema migration tracking;
- feature-state saves with bounded recovery snapshots;
- JSON backup export/import as a **new local profile**, with validation and ID remapping. Import does not replace an existing profile.
- local Chess, Checkers, and Connect Four vs. AI, plus Word Rush with automatic round saves and transactional/idempotent local coin settlement.

Still required:

- concrete per-game tables/serializers and schema migrations as mechanics are ported;
- stricter domain validation for imported progression and game state;
- a save-format migration policy separate from the SQLite schema migration policy;
- atomic gameplay/reward transactions spanning inventory, currency, XP, and results;
- backup/restore tests against newer and older APK versions.

## 7. Security and save integrity

- The current prototype disables Android backup and removes `android.permission.INTERNET`, which proves fully local play but also prevents the approved in-app sign-in/transfer. The transfer phase must restore Internet permission for that optional flow and isolate it from gameplay. Android treats Internet access as a normal permission, so local-only behavior and post-transfer isolation must be enforced in code and tests, not by a runtime permission prompt.
- SQLite encryption is currently disabled. App-private storage is isolated by Android, but local data is not tamper-proof.
- JSON backups are portable and validated, but are not signed or encrypted. A player can alter local progress; this cannot affect the online economy because there is no sync/write path.
- Debug APKs are not a distribution/update solution. Release signing and signing-key custody must be designed before shipping an APK/AAB. Never place signing credentials in source control.
- Keep the Supabase client and transfer calls isolated from local gameplay. The static bundle check currently rejects all remote endpoints; when the explicit transfer flow is implemented, narrow the rule to allow only that flow while verifying that new local profiles and transferred saves make no gameplay requests and that the transfer token is cleared after successful import.

## 8. Phased implementation plan

1. **Complete — audit, feature map, and packaging route.** The offline branch uses Capacitor, keeps the online website/backend unchanged, maps all 57 current web routes, and has passed an Android 11 AOSP emulator launch with Wi-Fi and mobile data disabled.
2. **Continue provider isolation.** Keep Supabase and all online writes in the web edition; build/test SQLite contracts for local profiles, save slots, inventory, and rewards without importing online modules.
3. **Port one gameplay slice at a time.** Add the local collection and deterministic solo modes, then packs, fusions, pets, raids, grading, Trophy Wars AI, and other features with matching rules and reward tests. Implement the approved simulated leaderboard/raid competitors only on-device. Add the approved one-time sign-in and progress transfer, then stop all network access for gameplay; do not add ongoing sync.
4. **In progress — choose and package content.** Six active raid templates and 11 approved boss/background images are bundled as WebP (about 1.17 MB). Inventory the remaining media by feature, rights, format, and byte size; bundle only essential launch content, preserve transparency where needed, and define optional packs for large collections.
5. **Complete saves and device behavior.** Add lifecycle-aware autosaves, cross-feature transactions, save-format migrations, recovery/import/export tests, back-button behavior, touch checks, and an explicit orientation policy. Save-file import creates a separate local profile; it is not an online account migration.
6. **Harden and verify.** Test no-network cold launch, gameplay/reward results, database migration/recovery, no online writes, asset availability, update preservation, and a release-signed install/update path. Build an AAB only after the required signing process is available.

## 9. Automated acceptance criteria

- A new local-only player can set up and launch in airplane mode without logging in. An existing player can optionally sign in once to transfer their profile; after a verified import, gameplay works in airplane mode without recurring requests.
- A local profile, each save slot, all supported gameplay state, and wallet survive process death and an APK update.
- Currency, XP, inventory, and reward settlement either commit together or not at all; retrying the same action cannot double-award.
- Export/import round-trips every implemented feature and imports as an independent profile; malformed, oversized, future-version, or constraint-breaking files do not partially import.
- Core gameplay and starter artwork/audio load with network disabled; every intentionally online-only entry point is clearly labeled or unavailable.
- Automated checks prove that new local-only players make no network requests, transferred gameplay makes no recurring Supabase/API requests, and no local action can mutate the online economy. The one-time transfer is explicitly user-triggered and limited to the signed-in account.
- Local simulated leaderboard and raid participants are visibly identified, affect local-only results as specified, and can never claim rewards.
- Android back, orientation, touch, background/resume, and recovery behavior are verified on a real emulator or device.

## Verification status at audit time

- Offline web build and local typecheck pass. Current tests cover profile/slot isolation, transaction idempotency and rollback, recovery, backup export/import, board-game moves, Word Rush scoring/validation, raid difficulty/reward rules, and the bundled raid catalog.
- GitHub Actions successfully builds the current Capacitor debug APK and unsigned App Bundle, verifies this prototype APK has no internet permission, installs and launches it offline, confirms the SQLite database exists, and resumes it after backgrounding. That permission assertion must change when the optional in-app transfer is implemented. The generated packages are CI artifacts; the App Bundle is not signed for Play distribution.
- The website build and local web workflow remain separate from the offline app.
