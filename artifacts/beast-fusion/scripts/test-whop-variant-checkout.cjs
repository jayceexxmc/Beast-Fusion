// Real catalog, successor-resource headers and unpaid hosted checkout.
// Creates one disposable account; never submits payment or grants rewards.
const assert = require('node:assert/strict'), crypto = require('node:crypto');
const { createClient } = require('../node_modules/@supabase/supabase-js');
async function run() {
  const admin = createClient(process.env.VITE_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
  let userId;
  try {
    const email = `variant-${crypto.randomBytes(8).toString('hex')}@example.test`;
    const password = crypto.randomBytes(24).toString('base64url');
    const created = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { username: 'VariantQA' + crypto.randomBytes(4).toString('hex') } });
    if (created.error) throw created.error;
    userId = created.data.user.id;
    const player = createClient(process.env.VITE_SUPABASE_URL, process.env.VITE_SUPABASE_ANON_KEY, { auth: { persistSession: false } });
    const login = await player.auth.signInWithPassword({ email, password });
    if (login.error) throw login.error;
    const initialized = await player.rpc('initialize_profile');
    if (initialized.error) throw initialized.error;
    const api = async (action, body) => {
      const response = await fetch(`http://127.0.0.1:80/api/beast/store/${action}`, {
        method: body ? 'POST' : 'GET', signal: AbortSignal.timeout(90000),
        headers: { authorization: `Bearer ${login.data.session.access_token}`, ...(body ? { 'content-type': 'application/json' } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      return { status: response.status, data: await response.json() };
    };
    const state = await api('state');
    assert.equal(state.status, 200, 'Live variant-backed catalog must load');
    assert.equal(state.data.connected, true);
    assert(state.data.offers.some(o => o.sku === 'coins-20000' && o.quantity === 1 && o.price_cents === 500), 'Existing $5 coin offer remains unchanged');
    const request = { sku: 'coins-20000', quantity: 1, request_id: crypto.randomUUID(), buyer_eligibility_confirmed: true };
    const checkout = await api('checkout', request);
    assert.equal(checkout.status, 200, 'Hosted checkout must accept the existing variant ID');
    const url = new URL(checkout.data.purchase_url);
    assert.equal(url.protocol, 'https:');
    assert(url.hostname === 'whop.com' || url.hostname.endsWith('.whop.com'));
    const retry = await api('checkout', request);
    assert.deepEqual(retry.data, checkout.data, 'A retry must reuse the same order and hosted checkout');
    const unpaid = await api('verify', { order_id: checkout.data.order_id });
    assert.equal(unpaid.status, 200);
    assert.equal(unpaid.data.status, 'pending', 'An unpaid checkout must never fulfill');
    assert.equal((await api('checkout', { ...request, request_id: crypto.randomUUID(), quantity: 11 })).status, 400);
    assert.equal((await api('checkout', { ...request, request_id: crypto.randomUUID(), buyer_eligibility_confirmed: false })).status, 400);
    console.log(`PASS: ${state.data.offers.length} live variant-backed offers; existing prices; real unpaid hosted checkout; idempotent retry; unpaid verification; invalid quantity and eligibility rejection. No charge made.`);
  } finally {
    if (userId) {
      const deleted = await admin.auth.admin.deleteUser(userId);
      if (deleted.error) throw new Error('Could not remove the disposable Whop test account.');
      console.log('Disposable account removed; hosted checkout was never paid.');
    }
  }
}
run().catch(error => { console.error(error.message); process.exitCode = 1; });
