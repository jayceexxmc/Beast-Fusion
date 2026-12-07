# Bible Hub

The optional authenticated `/bible` hub uses the official public-domain World
English Bible 66-book VPL source. The unchanged source and its notice are packaged
with the API, not fetched from an external site while someone reads.

Apply `supabase/migrations/050_bible_hub_rewards.sql` after migrations 001–049
when setting up another Supabase environment. Then build/restart both existing
services. The API build copies the compressed text and notice into its output.
The existing Supabase credentials are sufficient; no Bible API key is needed.
For a project already on migration 147, apply migration 148 to update the
Blessed Crate coin outcome.

Reading earns 100 account XP and 100 coins at 600 server-timed seconds. Both claim
buttons use the same idempotent action. Time is capped until manual claim; every
six successful claims stores one earned-only Blessed Crate. The existing account
level-up coin bonus, if triggered, is separate from the 100-coin reading reward.
Reading never adds a match or win.

The browser sends visibility, loaded-text and recent-interaction signals. The
backend verifies authentication, successful passage delivery, one account lease
and bounded wall-clock heartbeats. Gaps longer than 30 seconds earn nothing.
Hidden/idle/unloaded signals pause immediately and require a fresh active baseline.
This discourages idling; it cannot prove comprehension or detect all automation.
Optional API environment setting `BEAST_BIBLE_IDLE_SECONDS` controls the browser's
inactivity pause (default 90 seconds, bounded to 30–300 seconds).

Each crate has three equally weighted outcomes: one triple-element Mythic fusion,
3,000 coins, or one variant token. The fusion uses three real Mythic animals, one
per element, from the existing art/retirement-filtered public crate pool. It is an
earned prize and spends no owned cards or Fusion Cells. Recipe identities and
first founders are retained, and existing triple-element deck restrictions apply.
If the pool is unavailable, the crate and selected fusion outcome remain reserved;
retrying cannot reroll it into a different outcome. Tokens use existing redemption.

Reward tables have RLS enabled and no direct authenticated/anonymous access.
Mutation functions are service-role-only; the API derives the account ID from
Supabase's verified user response, never from the request body.

Verification:

```sh
bash artifacts/beast-fusion/supabase/tests/run_local.sh
pnpm --filter @workspace/api-server run typecheck
pnpm --filter @workspace/beast-fusion run typecheck
pnpm --filter @workspace/api-server exec esbuild src/lib/bible-content.test.ts \
  --bundle --platform=node --format=esm --outfile=/tmp/beast-bible-content.test.mjs
node /tmp/beast-bible-content.test.mjs
```

The SQL suite uses disposable local PostgreSQL and rollback fixtures. It never
uses a live Supabase database. Browser tests create/delete only temporary QA users.
Run `node artifacts/beast-fusion/scripts/test-bible-ui.cjs` for the authenticated
phone checks when an isolated Chromium CDP server is available on port 9230 or 9228.
Screenshots are written to the excluded `generated-artifacts/bible-tests/` folder.
