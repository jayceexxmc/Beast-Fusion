# Beast Fusion Offline Android Feature Map

Audit date: 2026-12-07. This maps the web routes in `artifacts/beast-fusion/src/App.tsx` to the current Capacitor offline edition. It records gaps; it does not approve removing web features or shutting down the website.

## Current offline entry

`/offline.html` is a separate local-only entry. It has local profiles, save slots, JSON backup/import, SQLite game-state persistence, Android Back handling, Chess, Checkers, Connect Four, Word Rush, and a browse-only snapshot of six room-raid templates. The raid catalog does not yet provide local pets, encounters, combat, or reward settlement.

| Web section and routes | Offline status | Required local work or disposition |
| --- | --- | --- |
| Home and account: `/`, `/login`, `/profile`, `/settings` | Not ported. Offline profiles/save slots are a separate local identity. | Implement the approved optional one-time sign-in and transfer; allow new local-only setup without sign-in; never add ongoing sync. |
| Collection and public card views: `/collection`, `/bestiary`, `/card-showcase`, `/players/:friendId`, `/friends/profile/:friendId` | Not ported. Owned cards, shared profiles, and art are database-backed. | Bundle or transfer required catalog/card metadata and owned-card art; social/public profiles remain online-only unless replaced by local collection views. |
| Fusion and decks: `/fusion`, `/decks`, `/complex-decks` | Not ported. Recipes, saved decks, and some art/review operations use server or database functions. | Port deterministic fusion/deck rules and save them locally; decide how generated/reviewed art is transferred. |
| Cosmetics and progression: `/avatar-styles`, `/levels`, `/odds`, `/wiki` | Not ported. Rewards, unlocks, odds, and content are server-backed. | Transfer owned/equipped cosmetics and supported progress; port eligible local reward rules and bundle explanatory content. |
| Economy and shops: `/shop`, `/store`, `/trading-market` | Not ported. The web shop uses database transactions; paid checkout and trading require online services. | Port only approved earn/spend systems to an isolated local wallet. Paid checkout and trading stay unavailable offline; do not write to the online economy. |
| Standard battles: `/play`, `/simple-mode`, `/arena-tutorial`, `/battle`, `/results`, `/history` | Not ported in the Capacitor edition. Separate offline board-game slices do not equal Battle Arena parity. | Port local card collection/decks, bots, battle rules, history, and exactly-once local rewards. |
| Ranked and online rooms: `/ranked`, `/online`, `/online/join`, `/online/room/:id` | Online multiplayer, matchmaking, and shared rankings cannot operate offline. | Label as unavailable or replace only with approved local bot play; never represent simulated opponents as real players. |
| Complex battles: `/complex-mode`, `/complex-roguelite` | Not ported. State transitions and settlements are server-authoritative. | Port the full deterministic rule set and local save/reward flow, or keep the section clearly unavailable until approved. |
| Minigame hub and solo games: `/minigames`, `/minigames/beastdoku`, `/minigames/beast-peggle`, `/minigames/animal-quiz`, `/minigames/bible-trivia`, `/minigames/word-rush`, `/minigames/chess`, `/minigames/checkers` | Word Rush, Chess, and Checkers have local game slices; Connect Four is available in the offline edition but has no matching web route in this list. The hub, Beastdoku, Peggle, Animal Quiz, and Bible Trivia are not ported. | Port each solo game's content, rules, saves, and rewards; bundle required question banks and assets locally. |
| Multiplayer minigames and leaderboards: `/minigames/gladiator-pit`, `/minigames/trophy-wars`, `/minigames/youknow-leaderboard`, `/minigames/leaderboard/:game`, `/minigames/join`, `/minigames/room/:id` | Shared rooms and global standings cannot operate offline. Trophy Wars and Gladiator Pit are not ported. | Implement approved AI versions and visibly simulated local standings; bots affect local results only and never claim prizes. |
| Care Den and pets: `/minigames/care`, `/minigames/care/leaderboard`, `/care-pets/:profileId` | Not ported. Pet ownership, progression, care, and leaderboards depend on database state. | Transfer owned pets and required art; port local pet progression, care activities, and eligible rewards. Keep global pet leaderboards unavailable. |
| Raids: `/raid`, `/raids`, `/solo-raids` | The offline edition can browse six bundled room-raid templates. It cannot enroll pets, run a raid, save raid combat, or claim rewards. | Port Solo Raid and approved local room-raid combat/rewards, including pet progression and simulated participants, with transactional local settlement. |
| Bible and reading: `/bible` | Not ported. Reading position, translations, streaks, and rewards depend on remote content or player state. | Bundle the approved translation/content and port local reading position/reward rules; clearly label any unavailable translation or feature. |
| Community and messages: `/friends`, `/inbox`, `/announcements`, `/feedback` | Friend requests, messages, support, and live announcements are online services. | Keep social/support actions unavailable offline; optionally bundle static public announcements if approved. Never imply messages or requests were sent. |
| Admin: `/admin` | Not part of the player-facing offline edition. | Keep admin controls in the online product; do not copy administrative authority into local saves. |

## One-time transfer boundary

- A new player can create a local profile and play without signing in, including on first launch with no network.
- An existing player may sign in once in the Android app to transfer their own supported profile, collection, pets, decks, cosmetics, settings, and progress.
- In-app transfer requires Android Internet permission. Android does not show a runtime permission prompt for it, so enforce local-only behavior in the app: no request when a player skips transfer, and no gameplay requests after a verified import.
- The transfer must be authenticated, scoped to the signed-in player, retry-safe, validated before import, and never mutate the online account.
- Clear the temporary auth session after a verified import. Local progression, bots, and rewards remain separate from online balances and leaderboards.

## Remaining inventory limits

- The repository contains 890 Supabase SQL migration files; not every function has yet been mapped to a player-facing feature.
- There are 27 non-test API route modules, but many game systems call PostgreSQL RPCs directly from the web client instead of using an Express route.
- Remote media buckets are identified in `OFFLINE_ANDROID_AUDIT.md`; full object counts/bytes and private-player-art transfer requirements remain unmeasured. No broad Storage export has been performed.
- The current bundled raid artwork is 11 WebP files totaling about 1.17 MB. This is not an estimate of the complete offline app's storage needs.
