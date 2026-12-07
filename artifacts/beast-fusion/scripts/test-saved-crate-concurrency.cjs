// Real concurrent transactions against the disposable clone, never the source DB.
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

async function testCrateConcurrency({ db, Client, port, uid }) {
  const peers = [];
  const receipts = result => result.openings;
  try {
    await db.query('grant usage on schema public,auth,extensions to authenticated');
    for (let i = 0; i < 2; i++) {
      const client = new Client({ host: '/tmp', port, user: 'runner', database: 'postgres' });
      peers.push(client);
      await client.connect();
      client.pid = (await client.query('select pg_backend_pid() pid')).rows[0].pid;
    }
    async function snapshot() {
      return (await db.query(`select
        (select quantity from bf_crate_inventory where user_id=$1 and crate_key='mythic') stock,
        (select coalesce(sum(copies),0)::int from cards where owner_id=$1) copies,
        (select count(*)::int from bf_crate_inventory_opens where user_id=$1) batches,
        (select count(*)::int from bf_crate_openings where user_id=$1) receipts,
        (select balance::int from bf_wallets where user_id=$1) coins,
        (select count(*)::int from bf_coin_events where user_id=$1) coin_events,
        (select coalesce(sum(amount),0)::int from bf_coin_events where user_id=$1) credited,
        (select coalesce(sum(amount),0)::int from bf_coin_events where user_id=$1 and kind='level') level_coins,
        (select count(*)::int from bf_coin_events where user_id=$1 and kind='level') level_events,
        (select total_xp from profiles where id=$1) xp,
        (select level from profiles where id=$1) level,
        (select coalesce(sum(xp_awarded),0)::int from bf_card_xp_events where user_id=$1) card_xp,
        (select coalesce(sum(copies_awarded),0)::int from bf_card_xp_events where user_id=$1) xp_copies,
        (select coalesce(sum(jsonb_array_length(cards)),0)::int from bf_crate_openings where user_id=$1) receipt_cards,
        (select coalesce(balance,0) from bf_coin_shields where user_id=$1) shields,
        (select coalesce(sum(delta),0)::int from bf_coin_shield_ledger where user_id=$1) shield_ledger,
        (select count(*)::int from bf_crate_openings where user_id=$1 and coin_shield_awarded) receipt_shields,
        (select coalesce(sum(bonus_coins),0)::int from bf_crate_openings where user_id=$1) bonus_coins,
        (select food from bf_care_wallets where user_id=$1) food,
        (select fusion_cells from bf_care_wallets where user_id=$1) cells,
        (select coalesce(sum(food),0)::int from bf_crate_openings where user_id=$1) receipt_food,
        (select coalesce(sum(fusion_cells),0)::int from bf_crate_openings where user_id=$1) receipt_cells,
        (select coalesce(sum(cost),0)::int from bf_crate_openings where user_id=$1) cost`, [uid])).rows[0];
    }
    async function seed(stock) {
      await db.query("update bf_crate_inventory set quantity=$2 where user_id=$1 and crate_key='mythic'", [uid, stock]);
      return snapshot();
    }
    async function open(client, request, quantity, timeout = '8s') {
      await client.query('begin');
      try {
        await client.query("select set_config('request.jwt.claim.sub',$1,true),set_config('statement_timeout',$2,true)", [uid, timeout]);
        await client.query('set local role authenticated');
        const result = (await client.query("select public.bf_open_crate_inventory($1,$2,'mythic') result", [request, quantity])).rows[0].result;
        await client.query('commit');
        return { result };
      } catch (error) {
        await client.query('rollback');
        return { error };
      }
    }
    async function waitForBlocked(pids) {
      const deadline = Date.now() + 5000;
      while (Date.now() < deadline) {
        const rows = (await db.query("select pid from pg_stat_activity where pid=any($1::int[]) and wait_event_type='Lock'", [pids])).rows;
        if (rows.length === pids.length) return;
        await delay(10);
      }
      throw new Error('Concurrent calls did not overlap at the economy lock');
    }
    async function race(a, b) {
      await db.query('begin');
      await db.query("select pg_advisory_xact_lock(hashtextextended('economy:'||$1,0))", [uid]);
      const calls = [open(peers[0], ...a), open(peers[1], ...b)];
      try {
        await waitForBlocked(peers.map(peer => peer.pid));
      } finally {
        await db.query('commit');
      }
      return Promise.all(calls);
    }
    function success(outcome) {
      assert.ifError(outcome.error);
      assert(outcome.result?.openings?.length, 'Successful response must contain receipts');
      return outcome.result;
    }
    async function assertDelta(before, count, batches) {
      const after = await snapshot();
      const cardCount = Number((await db.query("select bf_crate_config('mythic')->>'card_count' n")).rows[0].n);
      assert.equal(after.stock, before.stock - count, 'Only committed crates are debited');
      assert(after.stock >= 0, 'Stock must never become negative');
      const cardsAwarded = count * (cardCount + 1); // The fixture guarantees one bonus copy per crate.
      assert.equal(after.copies - before.copies, cardsAwarded, 'No duplicate/missing card rewards, including bonus copies');
      assert.equal(after.receipt_cards - before.receipt_cards, cardsAwarded, 'Card rewards match receipts');
      assert.equal(after.receipts - before.receipts, count, 'Exactly one child receipt per crate');
      assert.equal(after.batches - before.batches, batches, 'Exactly one batch receipt per request');
      assert.equal(after.cost - before.cost, 0, 'Saved crates must not spend coins');
      const levelBonus = (await db.query('select level_bonus from bf_economy_rules')).rows[0].level_bonus;
      assert.equal(after.level_coins - before.level_coins, (after.level - before.level) * levelBonus, 'Level coins granted exactly once');
      assert.equal(after.level_events - before.level_events, after.level - before.level, 'One coin event per new level');
      const coinRewards = after.bonus_coins - before.bonus_coins + after.level_coins - before.level_coins;
      assert.equal(after.coins - before.coins, coinRewards, 'Coins match crate and level rewards exactly');
      assert.equal(after.credited - before.credited, coinRewards, 'Coin ledger matches rewards exactly');
      assert.equal(after.coin_events - before.coin_events, count + after.level - before.level, 'One coin event per bonus and level');
      assert.equal(after.bonus_coins - before.bonus_coins, count * 7, 'Guaranteed bonus coins granted once');
      assert.equal(after.xp_copies - before.xp_copies, cardsAwarded, 'XP ledger counts every granted copy once');
      assert.equal(after.xp - before.xp, after.card_xp - before.card_xp, 'Collection XP matches its ledger');
      assert.equal(after.food - before.food, after.receipt_food - before.receipt_food, 'Food granted exactly once');
      assert.equal(after.cells - before.cells, after.receipt_cells - before.receipt_cells, 'Fusion Cells granted exactly once');
      assert.equal(after.receipt_food - before.receipt_food, count * 3, 'Guaranteed food granted once');
      assert.equal(after.receipt_cells - before.receipt_cells, count, 'Guaranteed Fusion Cells granted once');
      assert.equal((after.shields ?? 0) - (before.shields ?? 0), after.receipt_shields - before.receipt_shields, 'Coin Shields match receipts');
      assert.equal(after.shield_ledger - before.shield_ledger, after.receipt_shields - before.receipt_shields, 'Coin Shield ledger matches receipts');
      if (count === 0) assert.deepEqual(after, before, 'Rollback/replay must leave every reward untouched');
      return after;
    }
    for (const quantity of [1, 10]) {
      const before = await seed(quantity);
      const id = randomUUID();
      const results = (await race([id, quantity], [id, quantity])).map(success);
      assert.deepEqual(receipts(results[0]), receipts(results[1]), 'Same ID must return identical rewards');
      assert.deepEqual(results.map(r => r.change.already_applied).sort(), [false, true]);
      await assertDelta(before, quantity, 1);
      console.log(`PASS concurrent same ID / quantity ${quantity}: one debit, identical receipts.`);
    }
    for (const quantities of [[1, 1], [1, 10], [10, 10]]) {
      const before = await seed(quantities[0] + quantities[1]);
      const results = (await race([randomUUID(), quantities[0]], [randomUUID(), quantities[1]])).map(success);
      assert.equal(new Set(results.flatMap(r => receipts(r).map(o => o.id))).size, quantities[0] + quantities[1]);
      assert(results.every(r => !r.change.already_applied));
      await assertDelta(before, quantities[0] + quantities[1], 2);
      console.log(`PASS concurrent different IDs / quantities ${quantities}: independent rewards.`);
    }
    for (const quantities of [[1, 10], [10, 1]]) {
      const before = await seed(10);
      const id = randomUUID();
      const results = await race([id, quantities[0]], [id, quantities[1]]);
      const winnerIndex = results.findIndex(r => r.result);
      assert.notEqual(winnerIndex, -1);
      const winner = success(results[winnerIndex]);
      assert.match(results[1 - winnerIndex].error?.message ?? '', /different details/);
      assert.equal(winner.openings.length, quantities[winnerIndex]);
      await assertDelta(before, quantities[winnerIndex], 1);
      console.log('PASS concurrent same ID / different quantities: conflicting details rejected.');
    }
    for (const quantities of [[1, 1], [1, 10], [10, 10]]) {
      const before = await seed(Math.max(...quantities));
      const results = await race([randomUUID(), quantities[0]], [randomUUID(), quantities[1]]);
      assert.equal(results.filter(r => r.result).length, 1, 'Only one request fits the shared stock');
      const index = results.findIndex(r => r.result);
      success(results[index]);
      assert.match(results[1 - index].error?.message ?? '', /Not enough unopened crates/);
      await assertDelta(before, quantities[index], 1);
      console.log(`PASS insufficient shared stock / quantities ${quantities}: no overspend.`);
    }
    {
      const before = await seed(11);
      const lostId = randomUUID(), otherId = randomUUID();
      // Commit a response the caller never receives. Both tabs then retry concurrently.
      const lost = success(await open(peers[0], lostId, 10));
      const results = (await race([lostId, 10], [otherId, 1])).map(success);
      assert.deepEqual(receipts(results[0]), receipts(lost));
      assert.equal(results[0].change.already_applied, true);
      const after = await assertDelta(before, 11, 2);
      const bothLost = (await race([lostId, 10], [otherId, 1])).map(success);
      assert(bothLost.every(r => r.change.already_applied));
      assert.deepEqual(bothLost.map(receipts), results.map(receipts));
      await assertDelta(before, 11, 2);
      assert.deepEqual(await snapshot(), after, 'Lost-response retries leave every reward untouched');
      console.log('PASS lost committed responses: simultaneous retries at zero stock never grant twice.');
    }
    {
      const before = await seed(11);
      const cancelledId = randomUUID(), otherId = randomUUID();
      // Hold the economy lock so PostgreSQL itself raises 57014, not a mocked error.
      await db.query('begin');
      await db.query("select pg_advisory_xact_lock(hashtextextended('economy:'||$1,0))", [uid]);
      const cancelled = open(peers[0], cancelledId, 10, '750ms');
      const other = open(peers[1], otherId, 1);
      try {
        await waitForBlocked(peers.map(peer => peer.pid));
        const failure = await cancelled;
        assert.equal(failure.error?.code, '57014');
        assert.match(failure.error.message, /statement timeout/);
      } finally {
        await db.query('commit');
      }
      success(await other);
      await assertDelta(before, 1, 1);
      const retry = (await race([cancelledId, 10], [otherId, 1])).map(success);
      assert.equal(retry[0].change.already_applied, false, 'Cancelled request never committed');
      assert.equal(retry[1].change.already_applied, true);
      await assertDelta(before, 11, 2);
      console.log('PASS SQL cancellation alongside another tab: rollback and safe retry.');
    }
    {
      const before = await seed(10);
      // Pause after the debit and the first card write. Cancel the backend only
      // once the second write is waiting: partial rewards must roll back too.
      await db.query(`create function public.qa_crate_write_gate() returns trigger language plpgsql as $$
        declare n int:=coalesce(nullif(current_setting('qa.crate_writes',true),''),'0')::int+1;
        begin perform set_config('qa.crate_writes',n::text,true);
          if n=2 then perform pg_advisory_xact_lock(196242); end if;
          return new; end $$;
        create trigger qa_crate_write_gate before insert or update on public.cards
        for each row execute function public.qa_crate_write_gate()`);
      const id = randomUUID();
      let pending;
      await db.query('begin');
      await db.query('select pg_advisory_xact_lock(196242)');
      try {
        pending = open(peers[0], id, 10);
        await waitForBlocked([peers[0].pid]);
        assert.equal((await db.query('select pg_cancel_backend($1) cancelled', [peers[0].pid])).rows[0].cancelled, true);
        assert.equal((await pending).error?.code, '57014');
      } finally {
        await db.query('commit');
        if (pending) await pending;
        await db.query('drop trigger qa_crate_write_gate on public.cards; drop function public.qa_crate_write_gate()');
      }
      await assertDelta(before, 0, 0);
      const retries = (await race([id, 10], [id, 10])).map(success);
      assert.deepEqual(retries.map(r => r.change.already_applied).sort(), [false, true]);
      await assertDelta(before, 10, 1);
      console.log('PASS cancellation after debit: stock, cards and receipts fully rolled back.');
    }
  } finally {
    await db.query('rollback').catch(() => {});
    await Promise.all(peers.map(peer => peer.end()));
  }
}
module.exports = { testCrateConcurrency };
