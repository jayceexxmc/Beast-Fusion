// Shared offline/server engine plus real settlement checks. All SQL fixtures roll back.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const os = require('node:os');
const root = path.resolve(__dirname, '../../..');
const { buildSync } = require(path.join(root, 'artifacts/api-server/node_modules/esbuild'));
const pgDir = fs.readdirSync(path.join(root, 'node_modules/.pnpm')).find(n => n.startsWith('pg@'));
const { Client } = require(path.join(root, 'node_modules/.pnpm', pgDir, 'node_modules/pg'));
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'blackjack-refund-'));
buildSync({ entryPoints: [path.join(root, 'lib/game-engines/src/minigames-engine.ts')], bundle: true, platform: 'node', format: 'cjs', outfile: path.join(temp, 'engine.cjs') });
const { startGame, playGame, blackjackTotal } = require(path.join(temp, 'engine.cjs'));
const animal = { name: 'Refund fixture', element: 'Earth', shared_image_path: null, art_seed: 7 };
const card = (value, id) => ({ ...animal, rank: value === 1 ? 14 : value, id, label: String(value) });
async function main() {
  const url = new URL(process.env.SUPABASE_DATABASE_URL);
  for (const key of ['sslmode', 'sslrootcert', 'sslcert', 'sslkey']) url.searchParams.delete(key);
  const db = new Client({ connectionString: url.toString(), connectionTimeoutMillis: 15000,
    ssl: { ca: fs.readFileSync('/tmp/supabase-ca.crt'), rejectUnauthorized: true } });
  const q = (sql, args) => db.query(sql, args);
  async function lobby(uid, action, payload) {
    await q('set local role authenticated');
    try {
      await q("select set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claim.role','authenticated',true)", [uid]);
      return (await q('select public.bf_mini_lobby($1,$2::jsonb) id', [action, JSON.stringify(payload)])).rows[0].id;
    } finally { await q('reset role'); }
  }
  try {
    await db.connect(); await q('begin'); await q("set local statement_timeout='30s'");
    const cases = [
      { capacity: 1, version: 4, hit: 3, outcome: 'draw', coins: 100, refund: true },
      { capacity: 2, version: 4, hit: 3, outcome: 'draw', coins: 100, refund: true },
      { capacity: 2, version: 3, hit: 3, outcome: 'draw', coins: 100, refund: true },
      { capacity: 1, version: 4, hit: 6, outcome: 'loss', coins: 0 },
      { capacity: 1, version: 4, hit: 8, outcome: 'loss', coins: 0 },
      { capacity: 1, version: 4, hit: null, outcome: 'win', coins: 200 },
      { capacity: 1, version: 3, hit: null, outcome: 'win', coins: 300 },
      { capacity: 1, version: 4, hit: null, outcome: 'draw', coins: 100, push: true },
      { capacity: 1, version: 4, hit: 3, outcome: 'loss', coins: 0, dealerStands: true },
    ];
    for (const c of cases) {
      const uid = crypto.randomUUID(), request = crypto.randomUUID();
      await q("insert into auth.users(id,aud,role,email,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) values($1,'authenticated','authenticated',$2,now(),'{}','{}')", [uid, `refund-${uid}@example.test`]);
      await q('insert into public.bf_wallets(user_id,balance) values($1,1000) on conflict(user_id) do update set balance=1000', [uid]);
      const room = await lobby(uid, 'create', { game: 'blackjack', capacity: c.capacity, mode: 'solo', private: true });
      await lobby(uid, 'ready', { room_id: room, bet: 100 });
      if (c.capacity > 1) await lobby(uid, 'fill_bots', { room_id: room });
      await lobby(uid, 'start', { room_id: room });
      await q('update public.bf_mini_rooms set reward_version=$2 where id=$1', [room, c.version]);
      assert.equal(Number((await q('select balance from public.bf_wallets where user_id=$1', [uid])).rows[0].balance), 900, 'stake charged once');
      const snap = (await q('select public.bf_mini_load($1::uuid,$2::uuid,null::uuid) state', [room, uid])).rows[0].state;
      const st = startGame('blackjack', snap.seats, [animal], { reward_version: c.version });
      delete st.results; delete st.reveal_until;
      st.players.forEach((p, i) => {
        p.hand = [card(10, `p${i}-a`), card(c.push ? 7 : 9, `p${i}-b`)];
        p.status = i === 0 ? 'playing' : 'stand';
      });
      st.dealer = [card(10, 'dealer-a'), card(c.push || c.dealerStands ? 7 : 6, 'dealer-b')];
      st.deck = c.hit == null ? [card(9, 'dealer-hit')] : [card(c.hit, 'player-hit'), card(9, 'dealer-hit')];
      const finished = playGame(st, snap.seats, 0, { action: c.hit == null ? 'stand' : 'hit', step: st.step });
      const result = finished.results[0];
      assert.equal(result.outcome, c.outcome);
      assert.equal(result.coins, c.coins);
      assert.equal(result.refund_reason, c.refund ? 'lower_bust' : undefined);
      if (c.refund) assert(blackjackTotal(finished.dealer) > blackjackTotal(finished.players[0].hand));
      const args = [room, snap.room.version, JSON.stringify(finished), uid, request];
      const commit = () => q('select public.bf_mini_commit($1::uuid,$2::integer,$3::jsonb,$4::uuid,$5::uuid) ok', args);
      assert.equal((await commit()).rows[0].ok, true);
      assert.equal((await commit()).rows[0].ok, false, 'retry must not issue a second refund');
      assert.equal(Number((await q('select balance from public.bf_wallets where user_id=$1', [uid])).rows[0].balance), 900 + c.coins, 'authoritative wallet matches engine payout');
      const saved = (await q('select state from public.bf_mini_rooms where id=$1', [room])).rows[0].state.results.find(r => r.seat === 0);
      assert.equal(saved.outcome, c.outcome);
      assert.equal(saved.refund_reason, c.refund ? 'lower_bust' : undefined, 'refund explanation persists in server results');
      assert.equal(saved.coin_shield_used, undefined, 'a lower-bust refund must not consume a Coin Shield');
    }
    console.log('PASS: 9 rollback-only solo/shared-dealer settlement cases; lower-bust refunds, equal/higher losses, ordinary wins/pushes, legacy payouts, and duplicate refund prevention.');
  } finally {
    await q('rollback').catch(() => {}); await db.end();
    fs.rmSync(temp, { recursive: true, force: true });
  }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
