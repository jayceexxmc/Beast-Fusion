// All schema and fixture writes are rolled back; no real player data is used.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '../../..');
const pgDir = fs.readdirSync(root + '/node_modules/.pnpm').find(n => n.startsWith('pg@'));
const { Client } = require(root + `/node_modules/.pnpm/${pgDir}/node_modules/pg`);

async function main() {
  const db = new Client({
    connectionString: process.env.SUPABASE_DATABASE_URL,
    ssl: { ca: fs.readFileSync('/tmp/supabase-ca.crt', 'utf8'), rejectUnauthorized: true },
  });
  let checks = 0;
  const verify = (actual, expected, label) => { assert.deepEqual(actual, expected, label); checks++; };
  try {
    await db.connect();
    await db.query('begin');
    const ready = (await db.query("select exists(select 1 from information_schema.columns where table_schema='public' and table_name='bf_companions' and column_name='nickname') ready")).rows[0].ready;
    if (!ready) {
      const migration = fs.readFileSync(path.join(__dirname, '../supabase/migrations/095_care_batch_feed_nicknames.sql'), 'utf8')
        .replace(/^begin;\s*/, '').replace(/commit;\s*$/, '');
      await db.query(migration);
    }
    const uid = crypto.randomUUID(), other = crypto.randomUUID();
    await db.query("insert into auth.users(id,email,raw_user_meta_data,created_at,updated_at) values($1,$2,$3::jsonb,clock_timestamp(),clock_timestamp())", [
      uid, `care-qa-${uid}@example.invalid`, JSON.stringify({ username: `CareQA${uid.replaceAll('-', '').slice(0, 8)}` }),
    ]);
    await db.query("select set_config('request.jwt.claim.sub',$1,true)", [uid]);
    await db.query("insert into public.profiles(id,username) values($1,$2) on conflict(id) do nothing", [uid, `CareQA${uid.replaceAll('-', '').slice(0, 8)}`]);
    const card = (await db.query("insert into public.cards(owner_id,name,element,power,category) values($1,'Care QA Animal','Earth',4,'Animal') returning id", [uid])).rows[0].id;
    const action = async (name, payload) => (await db.query('select public.bf_care_action($1,$2::jsonb) value', [name, JSON.stringify(payload)])).rows[0].value;
    await action('select', { card_id: card, request_id: crypto.randomUUID() });
    const reset = async (level = 10, xp = 0, food = 500) => {
      await db.query('update public.bf_companions set level=$2,xp=$3,last_tick=clock_timestamp() where card_id=$1', [card, level, xp]);
      await db.query('update public.bf_care_wallets set food=$2 where user_id=$1', [uid, food]);
    };
    const rejected = async (callback, pattern) => {
      await db.query('savepoint invalid_action');
      let caught;
      try { await callback(); } catch (error) { caught = error; }
      await db.query('rollback to savepoint invalid_action');
      await db.query('release savepoint invalid_action');
      assert.ok(caught && pattern.test(caught.message), `Expected rejection matching ${pattern}`);
      checks++;
    };
    const accountXp = (await db.query('select total_xp from public.profiles where id=$1', [uid])).rows[0].total_xp;
    for (const [quantity, xp] of [[1, 20], [5, 110], [10, 240], [20, 520]]) {
      await reset();
      const result = await action('feed', { quantity, request_id: crypto.randomUUID() });
      verify(result.event.xp_change, xp, `${quantity} food grants the correct pet XP`);
      verify(result.state.food, 500 - quantity, `${quantity} food costs exactly that many meals`);
    }
    await reset(10, 0, 50);
    const req = crypto.randomUUID();
    await action('feed', { quantity: 5, request_id: req });
    const duplicate = await action('feed', { quantity: 5, request_id: req });
    verify(duplicate.state.food, 45, 'retry charges food once');
    verify(duplicate.state.progress.xp, 110, 'retry grants pet XP once');
    await rejected(() => action('feed', { quantity: 2, request_id: crypto.randomUUID() }), /Choose 1, 5, 10, 20/);
    await reset(1, 195, 50);
    const almostFull = await action('feed', { quantity: 'max', request_id: crypto.randomUUID() });
    verify(almostFull.event.quantity, 1, 'Max allows the final partial meal');
    verify(almostFull.event.xp_change, 5, 'final meal caps at remaining XP');
    verify(almostFull.state.food, 49, 'Max preserves unused food');
    verify(almostFull.state.progress.ready, true, 'manual level claim remains required');
    await rejected(() => action('feed', { quantity: 1, request_id: crypto.randomUUID() }), /Claim this level-up/);
    await reset(1, 95, 50);
    const atTier = await action('feed', { quantity: 'max', request_id: crypto.randomUUID() });
    verify(atTier.event.quantity, 5, 'Max handles the 5-meal bonus boundary');
    verify(atTier.event.xp_change, 105, 'tier bonus stops at the cap');
    await reset(10, 0, 8);
    const affordable = await action('feed', { quantity: 'max', request_id: crypto.randomUUID() });
    verify(affordable.event.quantity, 8, 'Max handles food below its target quantity');
    verify(affordable.event.xp_change, 176, 'Max applies the bonus matching actual quantity');
    verify(affordable.state.food, 0, 'affordable Max consumes the available food');
    await reset(1, 195, 50);
    await rejected(() => action('feed', { quantity: 5, request_id: crypto.randomUUID() }), /waste food/);
    await reset(10, 0, 4);
    await rejected(() => action('feed', { quantity: 5, request_id: crypto.randomUUID() }), /enough food/);
    verify((await db.query('select total_xp from public.profiles where id=$1', [uid])).rows[0].total_xp, accountXp, 'feeding does not grant account XP');
    verify((await db.query('select power from public.cards where id=$1', [card])).rows[0].power, 4, 'feeding leaves Power unchanged');
    const nickname = async (value) => (await db.query('select public.bf_care_pet_nickname($1,$2) value', [card, value])).rows[0].value;
    verify((await nickname('  Pebble  ')).nickname, 'Pebble', 'nickname is trimmed and persisted');
    verify((await db.query('select public.bf_care_pet_nicknames() value')).rows[0].value[card], 'Pebble', 'collection nickname lookup returns the owned pet');
    verify((await db.query('select name from public.cards where id=$1', [card])).rows[0].name, 'Care QA Animal', 'nickname preserves the original card name');
    await rejected(() => nickname('x'.repeat(25)), /1–24/);
    await rejected(() => nickname('bad\nname'), /line breaks/);
    await db.query("select set_config('request.jwt.claim.sub',$1,true)", [other]);
    verify((await db.query('select public.bf_care_pet_nicknames() value')).rows[0].value, {}, 'other accounts cannot read the nickname');
    await rejected(() => nickname('Stolen'), /your Care Den pets/);
    await db.query("select set_config('request.jwt.claim.sub',$1,true)", [uid]);
    verify((await nickname(null)).nickname, null, 'player can remove the nickname');
    verify((await db.query('select public.bf_care_pet_nicknames() value')).rows[0].value, {}, 'removed nicknames disappear from collection lookup');
    verify((await db.query("select has_function_privilege('anon','public.bf_care_pet_nickname(uuid,text)','execute') allowed")).rows[0].allowed, false, 'anonymous nickname edits are not permitted');
    console.log(`PASS: ${checks} Care Den batch-feed and nickname checks; fixtures and schema rolled back.`);
  } finally {
    await db.query('rollback').catch(() => {});
    await db.end();
  }
}
main().catch(error => {
  console.error(error.message);
  if (error.internalQuery) console.error(error.internalQuery);
  if (error.where) console.error(error.where.slice(-350));
  if (error.position) console.error(`SQL position: ${error.position}`);
  process.exitCode = 1;
});
