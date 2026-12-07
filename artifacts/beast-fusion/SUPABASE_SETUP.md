# Supabase setup

Beast Fusion uses the Supabase project configured by `VITE_SUPABASE_URL` and
`VITE_SUPABASE_ANON_KEY`. The client key is the public anon/publishable key;
never put a Supabase service-role key in the browser or this repository.

## Discovery credits, shared catalog administration and minigames

The Bestiary credits the first successful fusion of an order-independent
ingredient recipe, irrespective of custom name, art, elements or Power.
Mythical credit is recorded on actual acquisition, not catalog creation.
Existing retained cards are backfilled by their server creation timestamps;
deleted records from before this feature cannot be reconstructed.
Credits are append-only and contain no private uploaded artwork.

Set the server-only `BEAST_ADMIN_PASSWORD` using Replit Secrets. Signed-in
players unlock a persistent administrator role in Settings. Every catalog
mutation and shared-art upload validates the role on the server. The password
is never stored in frontend code or the database; failed attempts are limited.
Administrators can add animals to the crate catalog, rename shared animal,
starter or fusion identities, and publish PNG/JPEG/WebP art (8 MB maximum).
Private user art takes priority over shared defaults. Original names and
existing match snapshots are retained; old shared image objects are kept for
history rather than deleted on replacement.

Minigames use randomly selected Bestiary artwork and independent game values,
never modifying original Power or granting ownership of the displayed animals.
War has two seats, a standard 52-card deck, Ace high and a 200-round safety limit;
at the limit, more cards wins, with equal counts a draw. YouKnow supports two
or four seats with 108 cards, matching colors/values, Skip/Reverse/+2/Wild/+4,
no draw stacking or challenges, and a two-card penalty for leaving one card
without calling YouKnow. A +4 is legal only without a matching-color card.
After drawing, only that card may be played; otherwise the turn passes.
War/YouKnow award 20 coins for a win, 5 for a loss and 10 for a draw.

Blackjack supports two or four seats against a shared server dealer, Hit/Stand,
flexible Aces and a dealer that stands on all 17s. Human bets are 1–100 coins,
deducted transactionally at start after players ready their chosen bets.
All wins return **3× the stake** (100 bet → 300 returned, 200 net profit),
losses return zero and pushes refund the stake. Natural 21 beats a non-natural
21; no splits, double-down or insurance. Bots neither wager nor earn currency.
Minigames award no XP. Payout receipts prevent duplicate rewards.

All three modes offer private 16-character codes, expiring invite links, bots,
authorized realtime change notifications and private authoritative state.
Refresh restores the room. Inactive humans are automatically played after the
timer: Flip in War, a legal play/draw in YouKnow, Stand in Blackjack.
Disconnects longer than 45 seconds permit server bot control without changing
the human's reward identity. Always-on API hosting is required for bot/timer
processing even when no browser is actively requesting state.

## Card care and Fusion Cells

Apply `011_card_care.sql` after the earlier migrations, then
`012_minigame_leave.sql`. Each account has only one active owned card. Card-care
levels are separate from account levels and never change card Power.
Progress for inactive cards is saved but they do not accrue passive XP.

The active companion earns 10 card XP per full hour from server timestamps,
including while offline. XP stops at the current level threshold; it cannot
automatically earn multiple levels while away. The player claims each level-up,
receiving one Fusion Cell. Thresholds start at 100 XP, adding 50 per level.
Claiming starts the next hourly period with no overflow XP.

Accounts begin with five food. Feeding consumes one food for 20 card XP.
Exploration lasts a server-selected 1–10 minutes, or can be completed with
exactly 20 successful server-recorded taps per required minute. Outcomes may
give coins, food, card XP, lose card XP, or add a random catalog animal to the
collection. Existing art, Power and copy counts are preserved when stacking.
The creature cannot be switched during exploration. Sparring rolls a six-sided
die: 4–6 wins 25 card XP; 1–3 loses 10, with a 60-second account-wide cooldown.
XP cannot go below zero or reduce a previously claimed level.

Every new fusion now costs **one Fusion Cell**, enforced by a database trigger.
Previously created fusions are retained. Each purchased crate has an independent
server-controlled **1-in-20 (5%)** chance to include a cell. The bonus is stored
on the original opening; retries do not reroll or award it again.

Explicitly leaving an active minigame forfeits its unclaimed rewards and any
Blackjack stake, allows joining a new table, and leaves the seat under bot
control. The forfeited member can view but not resume playing that game.
Temporary disconnects are different and keep reward eligibility.

Apply `013_fusion_duplicate_warning.sql` afterward. Fusion Lab checks the global
recipe discovery ledger before uploads or cell spending. Ingredient order,
renaming, artwork and Power do not create a new recipe identity. Existing recipes
show a Cancel / Create anyway confirmation with their first discoverer. The
database also rejects an unconfirmed duplicate before spending a cell, including
when another player creates the same recipe concurrently.

## One-time database setup

New matches keep 12-card decks and six turns, but start with five drawn cards.
The server shuffles each participant's snapshot once at match start and deals
one additional card before each of Turns 2–6. Every choice must come from the
drawn, undiscarded hand; bots and timeout choices obey the same limit. After
six plays there are four cards in hand and two undealt cards, still six unused.
Refreshing or retrying a turn does not draw again. Existing matches retain
their original full-hand rules rather than changing rules mid-match.

1. Open the SQL Editor for the Supabase project configured in Replit Secrets.
2. Run `supabase/migrations/001_beast_fusion.sql`.
   Then run `supabase/migrations/002_online_multiplayer.sql` in the same project.
   Finally run `supabase/migrations/003_active_match_guard.sql`.
   Then run `supabase/migrations/004_shared_server_bots.sql`.
    Then run `supabase/migrations/005_card_traits.sql` and
    `supabase/migrations/006_currency_and_catalog.sql`, followed by
    `supabase/migrations/007_draw_hands.sql`, then `008_discoveries.sql`,
    `009_admin_catalog.sql`, `010_minigames.sql`, `011_card_care.sql` and
    `012_minigame_leave.sql` and `013_fusion_duplicate_warning.sql`.
    These are additive: existing card IDs, Power, images, decks and progress stay intact.
    From the workspace root, install the catalog with
    `node artifacts/beast-fusion/scripts/seed-catalog.mjs`.
    This admin-only command uses the configured server secret internally; never
    put it in a frontend build. It imports 10,000 distinct card names, retaining
    saved Power/IDs on repeat runs. `--validate` checks data without database writes;
    `--curated --json` supplies the offline 1,000-name subset for isolated tests only.
3. In Supabase Authentication settings, enable the sign-in methods you want.
   Email/password is used by the current game screens. If email confirmation is
   enabled, new players must confirm their address before signing in.
4. In Authentication → URL Configuration, allow your current preview origin
   as a redirect URL for confirmation and password-recovery links. After
   publishing, set Site URL to the actual published URL and allow that origin
   too. Do not use a development URL as the production Site URL. Email delivery
   and recovery redirects need their own check after this dashboard setup.

The migration creates the profile, card, saved-deck, and match tables; enables
row-level security; restricts XP and match writes to database functions; creates
a private `card-art` storage bucket; and gives each new account 12 original
starter animals.

## Storage and account safety

Card and avatar image paths are stored under the signed-in player's user ID in
the private `card-art` bucket. Only the owner may change those files. Online
participants may also read fellow participants' avatar paths and artwork already
revealed in their authorized matches, never unrevealed opponent art.
Clients use the public anon key and a user's Supabase
session; they do not use elevated database credentials.

`save_deck` verifies the exact 12-card size and owned copy counts.
`play_match_turn` validates legal cards, turn order, scoring, and discards.
`finish_match` calculates rewards in the database and can award XP only once
for a completed six-turn match. XP and statistics cannot be updated directly by
the browser.

The match setup lets players edit all six biome and Power-objective pairs. The
server validates that schedule and stores it with the deck snapshot so later
collection changes do not alter a match already in progress.

Run the migration once per Supabase project before using registration, cards,
decks, or matches. Do not run it against a different project than the one set in
Replit Secrets.

## Coins, crates, rarity and dual elements

All wallet updates, claim cooldowns and crate purchases run in database transactions.
Hourly claims give 25 coins with a rolling 60-minute cooldown. The separate daily
bonus gives 75 coins and resets at 00:00 UTC. Matches give 40 coins for a win
(50 for a Battle Royale win), 15 for a loss, or 25 for a draw. Each new level gives
100 coins. A Wild Crate costs 100 coins and yields three distinct catalog animals.
These starting rates are configurable in the admin-only `bf_economy_rules` table.
Previously completed matches are not retroactively rewarded with coins.

Catalog Power is independently randomized 0–10 on first insertion and never
rerolled by reseeding or acquiring a repeat copy. Rarity is cosmetic: common
brown circle, uncommon green square, rare blue triangle, epic purple diamond,
mythical rainbow star. The initial catalog distribution is 70/20/8/1.8/0.2%;
the Shop reports actual current catalog odds. Copy acquisitions preserve existing
custom Power/artwork and increase owned copies. No catalog browsing grants ownership.

Fusions may have two distinct elements. Matching either earns exactly one biome
point; the Power objective still awards at most one additional point. Fusion
rarity inherits the highest ingredient rarity without changing Power. Existing
fusion identities and art are separate from ingredient art.

The catalog combines curated real animals, extinct animals and pet breeds with
accepted animal species from **GBIF Secretariat (2023), GBIF Backbone Taxonomy**,
https://doi.org/10.15468/39omei (CC BY 4.0; accessed 2026-10-11).
English common names are preferred, with scientific names where unavailable.
Taxon source links and scientific names are retained in the catalog.
Illustrations are original procedural placeholders, not GBIF photographs or
copyrighted game art. Known flightless birds, marine mammals and other habitat
exceptions are classified separately from their broader groups.

## Online authority and required server

The API server runs a background worker using `SUPABASE_SERVICE_ROLE_KEY`. This
must be a server-only secret, never a `VITE_` variable. Keep the API server process
running: if it stops or sleeps, deadlines and automatic bot filling stop. The UI
shows a warning when the worker heartbeat is stale. Run/publish both the web app
and the API server together; this is not client-only multiplayer.
On Replit, use a **Reserved VM** deployment for this continuously running worker.
Autoscale can scale to zero when idle and interrupt timers. See the official
[deployment types documentation](https://docs.replit.com/features/publishing/deployment-types).

The additive second migration creates online rooms, private invites, a unique
per-account activity/queue, immutable participant decks, matches, private
submissions, revealed turns, events, and unique XP reward receipts. Only safe
room and match tables are published to Supabase Realtime. RLS prevents
nonmembers from reading them. No client has SELECT privileges on submissions,
participant decks, invite tokens, or worker state.
The third migration coordinates that activity lease with the existing solo
engine so an account cannot start simultaneous solo and online matches.
The fourth migration keeps the original solo RPC contract while moving solo
bot decisions to the same server strategy and scorer used online. Browser
bot-choice payloads are ignored. Solo bot names are generated on the server too.

Authenticated RPCs:
- `bf_online_action`: matchmaking, room management, heartbeat, deck selection,
  and one legal card submission for the specified current turn.
- `bf_online_state`: authorized public state plus only the caller's remaining hand.
- `bf_online_history`: the caller's completed online matches/rewards.
- `bf_worker_tick`: service-role-only timer/bot/resolution worker.

Room codes contain 64 random bits; invite tokens contain 256 random bits and
are checked by SHA-256 digest. Invites expire after one hour and are revoked at
start/close; waiting rooms expire after two hours. A single account cannot hold
two waiting/active room assignments. Rooms are locked before seat changes and
matches before submissions/resolution. Unique constraints prevent duplicate
slots, turns, queue entries, and XP rewards.

Defaults: 30-second matchmaking wait, 30-second turn timer, 30-second reconnect
grace, and a two-second reveal. Wait/turn/grace and the six challenges are chosen
by a private host; Quick Match uses the first waiting room's settings for that
mode. The worker ticks about once per second. **Human timeout rule:** play the
lowest remaining **drawn** deck-slot number, regardless of element or Power.
Every used slot is permanently discarded for that match.

All modes allow bot takeover after the disconnect grace period. The original
human account remains the participant and receives its normal once-only reward;
a returning account regains control of the next available unlocked choice.
Actual bots have no account ID and never receive XP. Lobby hosts who disconnect
are removed after the grace period and host privileges transfer to a remaining
human, or the room closes if none remain.

## Database connection for migrations

`SUPABASE_DATABASE_URL` is optional at runtime but required for applying
migrations from this environment. Copy the **Session pooler** URL (port 5432)
from Supabase's Connect panel; direct endpoints can be IPv6-only. Replace the
literal password placeholder and URL-encode special characters in the password.
Use Supabase's official CA certificate for verified TLS; do not disable
certificate verification. Never commit the URL or print it in logs.

If using the SQL Editor instead, the four migrations above are sufficient; no
Postgres connection URL is needed by the running game.

## Automated database tests

### Cosmetic support migration

After applying migrations through `020_border_catalog.sql`, apply
`supabase/migrations/021_admin_cosmetic_support.sql` to enable cosmetic restoration
in Admin → Player support. It adds audited support provenance to personal cosmetic
copies and extends the existing support RPC and player detail response. Existing
exploration copies and equipped styles remain unchanged. Apply the migration before
running the updated frontend against a new database.

### YouKnow teams, scoring and player levels

Apply `supabase/migrations/022_youknow_teams_scoring_levels.sql` after migration
021, then restart the API and web services. New YouKnow tables use card-value
payouts, and may choose four-seat 2v2. Existing tables retain their original
reward rules. Human levels come from player profiles; bots have no account level.
Card values and signed coin changes are independent of creature Power and
account XP / level-up coin bonuses. Losses never take wallets below zero.

Run from the workspace root:

```sh
bash artifacts/beast-fusion/supabase/tests/run_local.sh
```

This starts disposable local PostgreSQL with test-only Auth/Storage stubs,
applies all four actual migrations, exercises the actual RPCs, and deletes the test
database afterward. It never uses or changes a live Supabase project.

Coverage includes Power 0 and ties, level thresholds, deck ownership/copy
validation, private-room access/codes/invites/full rooms/kicks/leaving, hidden
choices and grants, immutable snapshots, six-turn discards, timeouts, all modes
and bot difficulties, all nine mode/outcome XP cases, duplicate rewards,
matchmaking/cancel/autofill, reconnect/host transfer, concurrent competing
submissions, and regression checks for the existing solo RPCs.

These tests do **not** verify real Supabase Auth, actual image upload/signed-URL
delivery, Realtime transport, browser sessions, or published deployment. Those
must be checked against the configured project after its migrations are applied.
