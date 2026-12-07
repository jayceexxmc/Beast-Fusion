// Used by test-untimed-arena inside its rollback-only, isolated worker fixtures.
const assert = require('node:assert/strict'), crypto = require('node:crypto');
const fs = require('node:fs'), path = require('node:path');
module.exports = async ({ q, one, asUser, tick, room, players }) => {
  const uid = players[0].id;
  const fixtures = [];
  async function rejects(fn, pattern) {
    await q('savepoint rejected_action');
    let error;
    try { await fn(); } catch (cause) { error = cause; }
    await q('rollback to savepoint rejected_action');
    assert(error && pattern.test(error.message), error?.message || 'Expected rejection');
  }
  function finishChoices(prepared) {
    const cards = [...prepared.card_ids];
    const deck = prepared.match.deck_snapshot.participants.find(p => p.seat === 0).deck;
    while (cards.length < 6) {
      const seen = new Map();
      const available = deck.slice(0, Math.min(12, (prepared.match.starting_hand_size || 12) + cards.length))
        .find(card => {
          const copies = (seen.get(card.id) || 0) + 1; seen.set(card.id, copies);
          return copies > cards.filter(id => id === card.id).length;
        });
      assert(available, 'A legal drawn card remains');
      cards.push(available.id);
    }
    return cards;
  }
  async function settle(prepared) {
    const cards = finishChoices(prepared), request = crypto.randomUUID();
    const args = [prepared.match.id, prepared.session_id, request, cards];
    if (prepared.match.current_turn) {
      const changed = [...cards]; changed[0] = crypto.randomUUID();
      await rejects(() => asUser(uid, 'bf_solo_offline_complete', [...args.slice(0, 3), changed]), /previously played/);
    }
    const receipt = await asUser(uid, 'bf_solo_offline_complete', args);
    assert.equal(receipt.status, 'completed'); assert(['win', 'loss', 'draw'].includes(receipt.outcome));
    const after = await one('select total_xp,matches_played from public.profiles where id=$1', [uid]);
    assert.deepEqual(await asUser(uid, 'bf_solo_offline_complete', args), receipt);
    assert.deepEqual(await one('select total_xp,matches_played from public.profiles where id=$1', [uid]), after);
    await rejects(() => asUser(players[1].id, 'bf_solo_offline_complete', args), /not found/);
    return receipt;
  }
  for (const ranked of [false, true]) for (const mode of ['1v1', '2v2', 'battle-royale']) {
    for (const turns of [0, 2, 5]) {
      const r = await room(mode, ranked, 1, turns > 0);
      for (let turn = 1; turn <= turns; turn++) {
        await tick(r.id); await tick(r.id);
        const state = await asUser(uid, 'bf_online_state', [r.id]);
        await asUser(uid, 'bf_online_action', ['submit', { room_id: r.id, turn, slot: state.self.hand[0].slot }]);
        if (turn < turns) {
          await q("update public.bf_matches set reveal_until=clock_timestamp()-interval '1 second' where id=$1", [r.match]);
        }
      }
      await q('insert into public.bf_activity(user_id,room_id) values($1,$2)', [uid, r.id]);
      const before = await one('select total_xp,matches_played from public.profiles where id=$1', [uid]);
      await rejects(() => asUser(players[1].id, 'bf_online_bot_offline_prepare', [r.id]), /not a human member/);
      const prepared = await asUser(uid, 'bf_online_bot_offline_prepare', [r.id]);
      assert.equal(prepared.match.ranked, ranked); assert.equal(prepared.match.mode, mode);
      assert.equal(prepared.match.current_turn, turns); assert.equal(prepared.card_ids.length, turns);
      assert.equal(prepared.match.turn_log.length, turns);
      assert.equal(prepared.match.deck_snapshot.participants.filter(p => p.is_human).length, 1);
      assert(prepared.match.deck_snapshot.participants[0].is_human);
      assert.deepEqual(await one('select total_xp,matches_played from public.profiles where id=$1', [uid]), before);
      assert.equal((await one('select status from public.bf_rooms where id=$1', [r.id])).status, 'closed');
      const retry = await asUser(uid, 'bf_online_bot_offline_prepare', [r.id]);
      assert.equal(retry.match.id, prepared.match.id); assert.equal(retry.session_id, prepared.session_id);
      const original = await one('select turn,state,scores from public.bf_matches where room_id=$1', [r.id]);
      await tick(r.id);
      assert.deepEqual(await one('select turn,state,scores from public.bf_matches where room_id=$1', [r.id]), original);
      assert.equal((await one('select count(*)::int n from public.bf_rewards where match_id=(select id from public.bf_matches where room_id=$1)', [r.id])).n, 0);
      const receipt = await settle(prepared);
      if (turns === 0) fixtures.push({ prepared, receipt });
    }
  }
  const multiplayer = await room('2v2', true, 2);
  await q('update public.bf_seats set bot_controlled=true where room_id=$1 and seat=1', [multiplayer.id]);
  await rejects(() => asUser(uid, 'bf_online_bot_offline_prepare', [multiplayer.id]), /other human/);
  assert.equal((await one('select status from public.bf_rooms where id=$1', [multiplayer.id])).status, 'active');

  const pending = await room('1v1', false);
  const state = await asUser(uid, 'bf_online_state', [pending.id]);
  await asUser(uid, 'bf_online_action', ['submit', { room_id: pending.id, turn: 1, slot: state.self.hand[0].slot }]);
  const prepared = await asUser(uid, 'bf_online_bot_offline_prepare', [pending.id]);
  assert.equal(prepared.card_ids[0], state.self.hand[0].id);
  await settle(prepared);

  const lone = await room('1v1', false, 1, false);
  await q("update public.bf_rooms set auto_fill=true,fill_at=clock_timestamp()-interval '1 second' where id=$1", [lone.id]);
  await tick(lone.id);
  assert.equal((await one('select status from public.bf_rooms where id=$1', [lone.id])).status, 'waiting', 'Worker must not start a lone human server battle');
  const humans = await room('1v1', false, 2, false);
  await q("update public.bf_rooms set auto_fill=true,fill_at=clock_timestamp()-interval '1 second' where id=$1", [humans.id]);
  await tick(humans.id);
  assert.equal((await one('select status from public.bf_rooms where id=$1', [humans.id])).status, 'active');
  const output = path.resolve(__dirname, '../../../generated-artifacts/arena-offline-fixtures.json');
  fs.mkdirSync(path.dirname(output), { recursive: true });
  fs.writeFileSync(output, JSON.stringify(fixtures));
  console.log('PASS rollback-only offline room handoff: all modes/ranked states, untouched/two-turn/five-turn progress, locked choices and original scores, no forfeits or old-room rewards, one-time settlement, idempotent retry, outsider rejection, pending card retained, genuine human/disconnected-player rooms preserved, lone-human auto-start stays local.');
};
