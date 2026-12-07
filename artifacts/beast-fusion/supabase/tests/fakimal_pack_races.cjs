// Invoked only against run_local.sh's disposable PostgreSQL socket.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { userInfo } = require('node:os');
const root = path.resolve(__dirname, '../../../..');
const pgDir = fs.readdirSync(path.join(root, 'node_modules/.pnpm')).find(name => name.startsWith('pg@'));
const { Client } = require(path.join(root, 'node_modules/.pnpm', pgDir, 'node_modules/pg'));
async function main() {
  const host = process.env.BEAST_TEST_SOCKET;
  assert(host?.startsWith('/tmp/beast-fusion-test.'), 'Only the disposable local database is allowed');
  const config = { host, port: 55439, user: userInfo().username, database: 'beast_fusion_test', statement_timeout: 15000 };
  const setup = new Client(config), clients = [];
  await setup.connect();
  const users = [randomUUID(), randomUUID()];
  try {
    await setup.query(`update public.bf_fakimal_catalog set image_path=null,still_image_path=null,animated_image_path=null`);
    for (const [i, id] of users.entries()) {
      await setup.query(`insert into auth.users(id,email,raw_user_meta_data)
        values($1,$2,jsonb_build_object('username',$3::text))`,
      [id, `pack-race-${i}@game.test`, `Pack Race ${i}`]);
      await setup.query(`select set_config('request.jwt.claim.sub',$1,false)`, [id]);
      await setup.query(`select public.initialize_profile()`);
      await setup.query(`insert into public.bf_wallets(user_id,balance) values($1,50000)
        on conflict(user_id) do update set balance=50000`, [id]);
      await setup.query(`insert into public.bf_fakimal_pack_odds(user_id,denominator) values($1,1)
        on conflict(user_id) do update set denominator=1`, [id]);
    }
    for (const [id, rarity] of [['pack_race_regular', 'common'], ['pack_race_unique', 'one_of_one']]) {
      await setup.query(`insert into public.bf_complex_ability_catalog(id,name,description,fakimal_only,sort_order)
        select $1,$1,'Test-only ability',true,coalesce(max(sort_order),0)+1
        from public.bf_complex_ability_catalog`, [id]);
      await setup.query(`insert into public.bf_fakimal_catalog(name,element,power,rarity,complex_ability_id,
        image_path,created_by,create_request) values($1,'Air',4,$2,$3,$4,$5,$6)`,
      [id, rarity, id, `test/${id}.webp`, users[0], randomUUID()]);
    }
    for (const userId of users) {
      const client = new Client(config);
      await client.connect();
      await client.query(`select set_config('request.jwt.claim.sub',$1,false)`, [userId]);
      await client.query(`set role authenticated`);
      clients.push(client);
    }
    // Both see guaranteed odds and race for the same last unique design.
    const results = await Promise.all(clients.map(client => client.query(
      `select public.bf_buy_fakimal_pack($1,'coins') result`, [randomUUID()])));
    const receipts = results.map(result => result.rows[0].result.purchase);
    assert.equal(receipts.filter(receipt => receipt.jackpot).length, 1);
    assert.equal(receipts.filter(receipt => !receipt.jackpot).length, 1);
    const winner = receipts.findIndex(receipt => receipt.jackpot);
    assert.equal((await setup.query(`select count(*)::int n from public.bf_fakimal_unique_claims`)).rows[0].n, 1);
    for (const userId of users) {
      assert.equal(Number((await setup.query(`select balance from public.bf_wallets where user_id=$1`, [userId])).rows[0].balance), 40000);
    }
    assert.equal((await setup.query(`select denominator from public.bf_fakimal_pack_odds where user_id=$1`, [users[winner]])).rows[0].denominator, 7777);
    assert.equal((await setup.query(`select denominator from public.bf_fakimal_pack_odds where user_id=$1`, [users[1 - winner]])).rows[0].denominator, 1);

    // Two devices submit the same receipt concurrently: grant and debit once.
    await clients[1].query(`reset role`);
    await clients[1].query(`select set_config('request.jwt.claim.sub',$1,false)`, [users[0]]);
    await clients[1].query(`set role authenticated`);
    const request = randomUUID();
    const same = await Promise.all(clients.map(client => client.query(
      `select public.bf_buy_fakimal_pack($1,'coins') result`, [request])));
    assert.deepEqual(same[0].rows[0].result.purchase, same[1].rows[0].result.purchase);
    assert.equal(Number((await setup.query(`select balance from public.bf_wallets where user_id=$1`, [users[0]])).rows[0].balance), 30000);
    assert.equal((await setup.query(`select count(*)::int n from public.bf_fakimal_pack_purchases where user_id=$1 and request_id=$2`, [users[0], request])).rows[0].n, 1);
    console.log('Passed concurrent Fakimal checks: one global winner, safe empty-jackpot fallback, and same-request double-submit.');
  } finally {
    await Promise.all(clients.map(client => client.end()));
    await setup.end();
  }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
