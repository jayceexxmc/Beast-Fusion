const fs = require('fs'), path = require('path'), crypto = require('crypto'), assert = require('assert/strict');
const root = path.resolve(__dirname, '../../..');
const { Client } = require(path.resolve(root, 'node_modules/.pnpm', fs.readdirSync(root + '/node_modules/.pnpm').find((n) => n.startsWith('pg@')), 'node_modules/pg'));

async function main() {
  const db = new Client({ connectionString: process.env.SUPABASE_DATABASE_URL, ssl: { ca: fs.readFileSync('/tmp/supabase-ca.crt', 'utf8'), rejectUnauthorized: true } });
  const q = (sql, values) => db.query(sql, values);
  const asUser = async (uid, sql, values = []) => {
    await q('savepoint role_call');
    try {
      await q('set local role authenticated');
      await q("select set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claim.role','authenticated',true)", [uid]);
      const result = await q(sql, values);
      await q('reset role');
      await q('release savepoint role_call');
      return result;
    } catch (error) {
      await q('rollback to savepoint role_call');
      await q('release savepoint role_call');
      throw error;
    }
  };
  try {
    await db.connect();
    await q('begin');
    const [privatePlayer, quickPlayer] = [crypto.randomUUID(), crypto.randomUUID()];
    for (const [id, tag] of [[privatePlayer, 'bjprivate'], [quickPlayer, 'bjquick']]) {
      await q("insert into auth.users(id,aud,role,email,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) values($1,'authenticated','authenticated',$2,now(),'{}','{}')", [id, `${tag}${id}@example.test`]);
      await q('insert into public.bf_wallets(user_id,balance) values($1,1000) on conflict(user_id) do update set balance=1000', [id]);
    }

    const room = (await asUser(privatePlayer, "select public.bf_mini_lobby('create',$1::jsonb) id", [JSON.stringify({ game: 'blackjack', capacity: 2, mode: 'solo' })])).rows[0].id;
    assert.equal(Number((await q('select reward_version from public.bf_mini_rooms where id=$1', [room])).rows[0].reward_version), 4, 'new private tables use the current Blackjack payout version');
    await q('savepoint invalid_private_wager');
    try {
      await asUser(privatePlayer, "select public.bf_mini_lobby('ready',$1::jsonb)", [JSON.stringify({ room_id: room, bet: 1001 })]);
      assert.fail('A 1,001-coin private wager should be rejected');
    } catch (error) {
      assert.match(error.message, /Bet must be between 1 and 1000 coins/i);
    } finally {
      await q('rollback to savepoint invalid_private_wager');
      await q('release savepoint invalid_private_wager');
    }
    await asUser(privatePlayer, "select public.bf_mini_lobby('ready',$1::jsonb)", [JSON.stringify({ room_id: room, bet: 1000 })]);
    const privateBet = (await q('select bet from public.bf_mini_seats where room_id=$1 and user_id=$2', [room, privatePlayer])).rows[0].bet;
    assert.equal(privateBet, 1000, 'private tables accept the maximum wager');
    await asUser(privatePlayer, "select public.bf_mini_lobby('fill_bots',$1::jsonb)", [JSON.stringify({ room_id: room })]);
    await asUser(privatePlayer, "select public.bf_mini_lobby('start',$1::jsonb)", [JSON.stringify({ room_id: room })]);
    assert.equal(Number((await q('select balance from public.bf_wallets where user_id=$1', [privatePlayer])).rows[0].balance), 0, 'the full stake is reserved at start');
    let snapshot = (await q('select public.bf_mini_load($1::uuid,$2::uuid,null::uuid) state', [room, privatePlayer])).rows[0].state;
    await q('select public.bf_mini_commit($1::uuid,$2::integer,$3::jsonb,$4::uuid,$5::uuid)', [
      room, snapshot.room.version,
      JSON.stringify({ game: 'blackjack', results: [{ seat: 0, outcome: 'win', coins: 999999 }, { seat: 1, outcome: 'loss', coins: 0 }] }),
      privatePlayer, crypto.randomUUID(),
    ]);
    assert.equal(Number((await q('select balance from public.bf_wallets where user_id=$1', [privatePlayer])).rows[0].balance), 2000, 'a new 1,000-coin table returns 2,000 total on a win');

    const legacyRoom = (await asUser(privatePlayer, "select public.bf_mini_lobby('create',$1::jsonb) id", [JSON.stringify({ game: 'blackjack', capacity: 2, mode: 'solo' })])).rows[0].id;
    await q('update public.bf_mini_rooms set reward_version=3 where id=$1', [legacyRoom]);
    await asUser(privatePlayer, "select public.bf_mini_lobby('ready',$1::jsonb)", [JSON.stringify({ room_id: legacyRoom, bet: 1000 })]);
    await asUser(privatePlayer, "select public.bf_mini_lobby('fill_bots',$1::jsonb)", [JSON.stringify({ room_id: legacyRoom })]);
    await asUser(privatePlayer, "select public.bf_mini_lobby('start',$1::jsonb)", [JSON.stringify({ room_id: legacyRoom })]);
    snapshot = (await q('select public.bf_mini_load($1::uuid,$2::uuid,null::uuid) state', [legacyRoom, privatePlayer])).rows[0].state;
    await q('select public.bf_mini_commit($1::uuid,$2::integer,$3::jsonb,$4::uuid,$5::uuid)', [
      legacyRoom, snapshot.room.version,
      JSON.stringify({ game: 'blackjack', results: [{ seat: 0, outcome: 'win', coins: 999999 }, { seat: 1, outcome: 'loss', coins: 0 }] }),
      privatePlayer, crypto.randomUUID(),
    ]);
    assert.equal(Number((await q('select balance from public.bf_wallets where user_id=$1', [privatePlayer])).rows[0].balance), 4000, 'a legacy 1,000-coin table keeps its 3,000 return');

    await q('savepoint invalid_quick_wager');
    try {
      await asUser(quickPlayer, "select public.bf_mini_lobby('quick_match',$1::jsonb)", [JSON.stringify({ game: 'blackjack', mode: 'solo', capacity: 2, bet: 1001, wait_seconds: 60 })]);
      assert.fail('A 1,001-coin quick-match wager should be rejected');
    } catch (error) {
      assert.match(error.message, /Invalid matchmaking options/i);
    } finally {
      await q('rollback to savepoint invalid_quick_wager');
      await q('release savepoint invalid_quick_wager');
    }
    const quickRoom = (await asUser(quickPlayer, "select public.bf_mini_lobby('quick_match',$1::jsonb) id", [JSON.stringify({ game: 'blackjack', mode: 'solo', capacity: 2, bet: 1000, wait_seconds: 60 })])).rows[0].id;
    assert.equal(Number((await q('select reward_version from public.bf_mini_rooms where id=$1', [quickRoom])).rows[0].reward_version), 4, 'new quick-match tables use the current Blackjack payout version');
    const quickBet = (await q('select bet from public.bf_mini_seats where room_id=$1 and user_id=$2', [quickRoom, quickPlayer])).rows[0].bet;
    assert.equal(quickBet, 1000, 'quick matchmaking accepts the maximum wager');
    await asUser(quickPlayer, "select public.bf_mini_lobby('start_with_bots',$1::jsonb)", [JSON.stringify({ room_id: quickRoom })]);
    assert.equal(Number((await q('select balance from public.bf_wallets where user_id=$1', [quickPlayer])).rows[0].balance), 0, 'the quick-match wager is reserved at start');

    console.log('PASS Blackjack bet cap, charged stakes, 2x return for new rooms, 3x return for legacy rooms, and quick matchmaking. All fixtures rolled back.');
  } finally {
    await q('rollback').catch(() => {});
    await db.end();
  }
}
main().catch((error) => { console.error(error.message); process.exitCode = 1; });
