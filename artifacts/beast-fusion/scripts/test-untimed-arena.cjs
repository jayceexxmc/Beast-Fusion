// Apply definitions inside a rolled-back transaction. Worker copies are scoped
// to fixture rooms, never real matches, and do not write the global heartbeat.
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto'), assert = require('node:assert/strict');
const root = path.resolve(__dirname, '../../..');
const { Client } = require(path.resolve(root, 'node_modules/.pnpm',
  fs.readdirSync(root + '/node_modules/.pnpm').find(n => n.startsWith('pg@')), 'node_modules/pg'));
const migration = fs.readFileSync(path.join(__dirname, '../supabase/migrations/186_untimed_bot_arena.sql'), 'utf8');
const url = new URL(process.env.SUPABASE_DATABASE_URL);
for (const key of ['sslmode', 'sslrootcert', 'sslcert', 'sslkey']) url.searchParams.delete(key);
const db = new Client({ connectionString: url.toString(), ssl: { ca: fs.readFileSync('/tmp/supabase-ca.crt'), rejectUnauthorized: true } });
const q = (sql, args) => db.query(sql, args);
const one = async (sql, args) => (await q(sql, args)).rows[0];
async function asUser(uid, fn, args = []) {
  await q("select set_config('request.jwt.claim.sub',$1,true)", [uid]);
  return (await one(`select to_jsonb(public.${fn}(${args.map((_, i) => '$' + (i + 1)).join(',')})) value`, args)).value;
}
async function definition(name) {
  return (await one('select pg_get_functiondef($1::regprocedure) value', [name])).value;
}
async function scopeWorker() {
  let source = await definition('public.bf_worker_tick_before_ranked()');
  for (const state of ['waiting', 'active']) {
    const anchor = `where status='${state}' order by worker_checked_at`;
    assert(source.includes(anchor));
    source = source.replace(anchor, `where status='${state}' and id=current_setting('test.arena.room')::uuid order by worker_checked_at`);
  }
  source = source.replace(/insert into public\.bf_worker_state[^\n]+;/, 'perform 1;')
    .replace('4823159021::bigint', '9823159021::bigint');
  await q(source);
}
async function tick(room) {
  await q("select set_config('test.arena.room',$1,true)", [room]);
  await q('select public.bf_worker_tick_before_ranked()');
}
async function main() {
  await db.connect();
  try {
    const end = migration.indexOf('-- Preserve already-started');
    assert(end > 0);
    // Both first application and safe reapplication are verified.
    await q(migration.slice(0, end));
    await q(migration.slice(0, end).replace(/^begin;/, ''));
    await q("set local statement_timeout='20s'");
    if (process.env.ARENA_TEST_OFFLINE_HANDOFF) {
      const handoff = fs.readFileSync(path.join(__dirname, '../supabase/migrations/187_offline_arena_room_handoff.sql'), 'utf8')
        .replace(/^begin;/, '').replace(/commit;\s*$/, '');
      await q(handoff); await q(handoff);
    }
    await scopeWorker();
    const players = [];
    for (let i = 0; i < 2; i++) {
      const id = crypto.randomUUID();
      await q("insert into auth.users(id,email,raw_user_meta_data) values($1,$2,$3)", [
        id, id + '@example.test', JSON.stringify({ username: 'UntimedQA' + id.slice(0, 7) })]);
      await asUser(id, 'initialize_profile');
      await q(`with numbered as(select id,row_number() over(order by id)-1 n from public.cards where owner_id=$1)
        update public.cards c set power=(n.n%6)::integer,copies=2 from numbered n where c.id=n.id`, [id]);
      const ids = (await q('select id from public.cards where owner_id=$1 order by id limit 12', [id])).rows.map(x => x.id);
      assert.equal(ids.length, 12);
      const deck = await asUser(id, 'save_deck', ['Untimed QA', ids]);
      const snapshot = (await one('select public.bf_deck($1,$2) value', [id, deck.id])).value;
      players.push({ id, deck: deck.id, snapshot });
    }
    async function room(mode, ranked, humans = 1, start = true) {
      const previous = (await one("select current_setting('bf.ranked_mode',true) value")).value || 'false';
      await q("select set_config('bf.ranked_mode',$1,true)", [String(ranked)]);
      const r = await one(`insert into public.bf_rooms(kind,mode,host_id,difficulty,ranked,auto_fill,wait_seconds,
        turn_seconds,grace_seconds,schedule,fill_at) values('private',$1,$2,'normal',$3,false,180,10,15,
        public.bf_random_schedule(),clock_timestamp()+interval '1 day') returning id`, [mode, players[0].id, ranked]);
      await q("select set_config('bf.ranked_mode',$1,true)", [previous]);
      for (let seat = 0; seat < humans; seat++) {
        const p = players[seat];
        await q(`insert into public.bf_seats(room_id,seat,user_id,username,is_bot,team,deck_id,deck,last_seen)
          values($1,$2,$3,'Untimed QA',false,$4,$5,$6,clock_timestamp())`, [r.id, seat, p.id, seat % 2, p.deck, JSON.stringify(p.snapshot)]);
      }
      await q('select public.bf_fill($1)', [r.id]);
      if (start) await q('select public.bf_start($1)', [r.id]);
      const match = start ? await one('select id,deadline::text from public.bf_matches where room_id=$1', [r.id]) : null;
      return { id: r.id, match: match?.id, deadline: match?.deadline };
    }
    if (process.env.ARENA_TEST_OFFLINE_HANDOFF) {
      await require('./test-offline-arena-room-handoff.cjs')({ q, one, asUser, tick, room, players });
      return;
    }
    for (const ranked of [false, true]) for (const mode of ['1v1', '2v2', 'battle-royale']) {
      const r = await room(mode, ranked);
      assert.equal(r.deadline, 'infinity');
      await q("update public.bf_seats set last_seen=clock_timestamp()-interval '1 day' where room_id=$1 and not is_bot", [r.id]);
      // Even a stale, finite deadline cannot force a human choice.
      await q("update public.bf_matches set deadline=clock_timestamp()-interval '1 day' where id=$1", [r.match]);
      await tick(r.id);
      assert.equal((await one('select count(*)::int n from public.bf_submissions where match_id=$1 and seat=0', [r.match])).n, 0);
      assert.equal((await one('select bot_controlled from public.bf_seats where room_id=$1 and seat=0', [r.id])).bot_controlled, false);
      const state = await asUser(players[0].id, 'bf_online_state', [r.id]);
      assert.equal(state.match.turn_timed, false);
      assert.equal(state.match.state, 'choosing');
      assert.equal(state.match.turn, 1);
      assert.equal((await one('select count(*)::int n from public.bf_submissions where match_id=$1', [r.match])).n, state.room.capacity - 1);
      await asUser(players[0].id, 'bf_online_action', ['submit', { room_id: r.id, turn: 1, slot: state.self.hand[0].slot }]);
      assert.equal((await one('select state from public.bf_matches where id=$1', [r.match])).state, 'revealing');
      await q("update public.bf_matches set reveal_until=clock_timestamp()-interval '1 second' where id=$1", [r.match]);
      await tick(r.id);
      const next = await one('select turn,state,deadline::text from public.bf_matches where id=$1', [r.match]);
      assert.equal(next.turn, 2); assert.equal(next.state, 'choosing'); assert.equal(next.deadline, 'infinity');
    }
    for (const mode of ['1v1', '2v2', 'battle-royale']) {
      const r = await room(mode, false, 2);
      assert.notEqual(r.deadline, 'infinity');
      await q("update public.bf_matches set deadline=clock_timestamp()-interval '1 second' where id=$1", [r.match]);
      const state = await asUser(players[0].id, 'bf_online_state', [r.id]);
      assert.equal(state.match.turn_timed, true);
      await q('savepoint late_submit');
      let denied = false;
      try { await asUser(players[0].id, 'bf_online_action', ['submit', { room_id: r.id, turn: 1, slot: state.self.hand[0].slot }]); }
      catch (e) { assert.match(e.message, /timer expired/i); denied = true; }
      await q('rollback to savepoint late_submit');
      assert(denied, 'Human multiplayer must still reject expired submissions');
      await tick(r.id);
      assert.equal((await one('select state from public.bf_matches where id=$1', [r.match])).state, 'revealing');
      assert.equal((await one('select count(*)::int n from public.bf_submissions where match_id=$1 and seat in (0,1) and automatic', [r.match])).n, 2);
      await q("update public.bf_matches set reveal_until=clock_timestamp()-interval '1 second' where id=$1", [r.match]);
      await tick(r.id);
      assert.notEqual((await one('select deadline::text from public.bf_matches where id=$1', [r.match])).deadline, 'infinity');
      await q("update public.bf_seats set bot_controlled=true where room_id=$1 and seat=1", [r.id]);
      assert.equal((await asUser(players[0].id, 'bf_online_state', [r.id])).match.turn_timed, true);
    }
    // Existing active games are repaired, but an explicit forfeit's bot takeover remains.
    const repair = await room('1v1', false), forfeited = await room('1v1', false);
    await q("update public.bf_matches set deadline=clock_timestamp() where id=any($1::uuid[])", [[repair.match, forfeited.match]]);
    await q('update public.bf_seats set bot_controlled=true where room_id=$1 and seat=0', [repair.id]);
    await asUser(players[0].id, 'bf_online_forfeit', [forfeited.id]);
    const backfill = migration.slice(end, migration.lastIndexOf('\ncommit;')).split(';').filter(s => s.trim());
    assert.equal(backfill.length, 2);
    for (const sql of backfill) await q(sql + ' and r.id=any($1::uuid[])', [[repair.id, forfeited.id]]);
    assert.equal((await one('select deadline::text from public.bf_matches where id=$1', [repair.match])).deadline, 'infinity');
    assert.equal((await one('select bot_controlled from public.bf_seats where room_id=$1 and seat=0', [repair.id])).bot_controlled, false);
    assert.equal((await one('select bot_controlled from public.bf_seats where room_id=$1 and seat=0', [forfeited.id])).bot_controlled, true);
    await tick(forfeited.id);
    assert.equal((await one('select state from public.bf_matches where id=$1', [forfeited.match])).state, 'revealing');
    // Legacy server-backed solo matches must not auto-finish while a player thinks.
    const solo = await asUser(players[0].id, 'start_match', ['1v1', 'normal', players[0].deck]);
    await q("update public.matches set last_action_at=clock_timestamp()-interval '1 day' where id=$1", [solo.id]);
    let soloTick = await definition('public.bf_solo_tick()');
    soloTick = soloTick.replace('from public.matches where', `from public.matches where owner_id='${players[0].id}'::uuid and`)
      .replace('4823159022::bigint', '9823159022::bigint');
    await q(soloTick);
    await q('select public.bf_solo_tick()');
    assert.equal((await one('select status from public.matches where id=$1', [solo.id])).status, 'active');
    console.log('PASS rolled-back SQL: idempotent migration; ranked/casual Duel, 2v2 and Free-for-all wait indefinitely for humans; no idle takeover; late choices accepted; later turns untimed; bot and reveal progression preserved; human multiplayer deadlines/timeouts preserved; disconnected humans still count as humans; existing games repaired without undoing forfeits; legacy solo inactivity does not finish a game.');
  } finally {
    await q('rollback').catch(() => {});
    await db.end();
  }
}
main().catch(e => { console.error(e.message, e.where || e.stack); process.exitCode = 1; });
