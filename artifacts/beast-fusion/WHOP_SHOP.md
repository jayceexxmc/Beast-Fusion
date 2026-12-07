# Whop shop

## Available offers

- 20,000 coins for $5; quantities 1–10 use Whop plans at the same rate.
- One PG custom-card voucher for $5. The existing custom-proposal/admin-review
  flow handles submission, rejection/revision and approval.
- The one-time $5 Supporter Pack is enabled while an undiscovered triple-element
  Mythic recipe is available. It grants one fixed 2,000-coin daily claim, the
  2× coins-and-XP weekend bonus every day for 30 paid days, and the listed
  cosmetic and Fusion rewards.
- Random Mythical fusion sales require an undiscovered triple-element Mythic
  recipe and a configured Whop plan.

All offers currently use one-time checkout, not automatic subscriptions.
Whop shows applicable taxes/fees before payment.

## Operations

Publish both frontend and API updates before directing customers to the shop.
The Whop notification URL is the published site's `/api/beast/store/webhook`.
If the published domain changes, update `BEAST_STORE_RETURN_ORIGIN` and the Whop
webhook URL. Provider product/plan references are configurations, not secrets.
The Whop API credential is obtained only on the server through the connected
Replit integration.

Notifications are treated as untrusted wakeups, not proof of payment. The API
fetches the payment from Whop and checks merchant, checkout, plan, product,
currency, subtotal, refund state, payment status and server-written account/order
metadata. A return URL, email or client-supplied payment status never grants an
item. SQL row locks and unique payment/order constraints prevent repeat delivery.
Pending orders are also checked by a rotating server worker and authenticated
purchase-history checks, so returning to the game restores an unfinished flow.

Whop remains the payment source of truth. Database records store only purchase
snapshots, account mapping and delivery receipts. Refunds/disputes require manual
merchant review; automatic removal of already delivered/spent items is not built.

## Validation

`node artifacts/beast-fusion/scripts/test-whop-store.cjs` uses real Supabase
accounts and live unpaid Whop checkout creation. It never charges a card.
Fulfillment tests use transaction-isolated SQL fixtures, then roll back. Tests
cover request replay, ownership/RLS, forged success, invalid quantity/SKU, unique
receipt delivery, coin amounts, PG voucher submission with Power 0, and mobile UI.
The browser portion expects a headless Chromium CDP instance on port 9230.
SQL tests require the existing pooler secret and official CA at
`/tmp/supabase-ca.crt`. Synthetic accounts are deleted after tests.

A real paid end-to-end transaction and refund/chargeback handling have not been
tested. Complete a controlled merchant purchase after publishing before broadly
advertising the shop.
