// Runs against the approved external Supabase database. All test changes roll back.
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
  const verify = (value, expected, label) => { assert.deepEqual(value, expected, label); checks++; };
  const state = async () => (await db.query('select public.bf_hub_appearance_state() as value')).rows[0].value;
  const save = async (enabled) => (await db.query('select public.bf_admin_hub_appearance($1) as value', [enabled])).rows[0].value;
  const rejected = async (sql, pattern) => {
    await db.query('savepoint rejected');
    let failure;
    try { await db.query(sql); } catch (e) { failure = e; }
    await db.query('rollback to savepoint rejected');
    assert.ok(failure && pattern.test(failure.message), 'Expected access or validation rejection');
    checks++;
  };
  try {
    await db.connect();
    await db.query('begin');
    const admin = (await db.query('select user_id from public.bf_admin_users limit 1')).rows[0]?.user_id;
    assert.ok(admin, 'An existing admin is required to verify the admin RPC');
    const outsider = crypto.randomUUID();
    await db.query("select set_config('request.jwt.claim.sub', $1, true)", [outsider]);
    await db.query('set local role authenticated');
    verify(typeof (await state()).seasonal_hubs, 'boolean', 'Players can read the setting');
    await rejected('select * from public.bf_hub_appearance', /permission denied/);
    await rejected('select public.bf_admin_hub_appearance(false)', /Administrator access required/);
    await db.query('reset role');
    await db.query('set local role anon');
    await rejected('select public.bf_hub_appearance_state()', /permission denied/);
    await rejected('select public.bf_admin_hub_appearance(false)', /permission denied/);
    await db.query('reset role');
    await db.query("select set_config('request.jwt.claim.sub', $1, true)", [admin]);
    await db.query('set local role authenticated');
    verify((await save(false)).seasonal_hubs, false, 'Admin can restore classic appearance');
    await db.query("select set_config('request.jwt.claim.sub', $1, true)", [outsider]);
    verify((await state()).seasonal_hubs, false, 'Another player sees classic appearance');
    await db.query("select set_config('request.jwt.claim.sub', $1, true)", [admin]);
    verify((await save(true)).seasonal_hubs, true, 'Admin can restore seasonal appearance');
    await rejected('select public.bf_admin_hub_appearance(null)', /Choose a valid appearance/);
    await db.query("select set_config('request.jwt.claim.sub', $1, true)", [outsider]);
    verify((await state()).seasonal_hubs, true, 'Another player sees restored seasonal appearance');
    await db.query('reset role');
    verify((await db.query('select updated_by = $1 as audited from public.bf_hub_appearance', [admin])).rows[0].audited, true, 'Admin actor is recorded');
    verify((await db.query('select count(*)::integer as n from public.bf_hub_appearance')).rows[0].n, 1, 'Setting remains a singleton');
    await db.query('rollback');
    console.log(`${checks} hub appearance database checks passed; all test changes rolled back.`);
  } finally {
    await db.query('rollback').catch(() => {});
    await db.end();
  }
}
main().catch(e => { console.error(e.message); process.exitCode = 1; });
