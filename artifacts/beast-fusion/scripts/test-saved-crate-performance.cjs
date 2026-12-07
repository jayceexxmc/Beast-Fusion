// Exercises the actual authenticated role and eight-second RPC budget.
// All fixture cards, crate rolls and shared discovery effects are rolled back.
const fs = require('node:fs'), crypto = require('node:crypto'), assert = require('node:assert/strict');
const root = require('node:path').resolve(__dirname, '../../..');
const dir = fs.readdirSync(root + '/node_modules/.pnpm').find(n => n.startsWith('pg@'));
const { Client } = require(root + `/node_modules/.pnpm/${dir}/node_modules/pg`);
async function main() {
  const url = new URL(process.env.SUPABASE_DATABASE_URL);
  for (const key of ['sslmode', 'sslrootcert', 'sslcert', 'sslkey']) url.searchParams.delete(key);
  const db = new Client({ connectionString: url.toString(), ssl: { rejectUnauthorized: true, ca: fs.readFileSync('/tmp/supabase-ca.crt', 'utf8') } });
  const timings = [];
  await db.connect();
  try {
    await db.query('begin');
    await db.query("set local lock_timeout='3s'");
    const originalCandidates = (await db.query("select prosrc from pg_proc where oid='public.bf_crate_candidates(uuid,text,boolean)'::regprocedure")).rows[0].prosrc
      .replace(/\bp_user\b/g, '$1::uuid').replace(/\bp_key\b/g, '$2::text').replace(/\bp_duplicate\b/g, '$3::boolean');
    if (process.argv.includes('--candidate')) {
      // Preview only: schema definitions and loot both disappear at final rollback.
      const migration = fs.readFileSync(root + '/artifacts/beast-fusion/supabase/migrations/185_saved_crate_batch_state_performance.sql', 'utf8');
      await db.query(migration.replace(/^begin;\s*/, '').replace(/commit;\s*$/, ''));
    }
    const uid = crypto.randomUUID();
    await db.query("insert into auth.users(id,email,raw_user_meta_data) values($1,$2,jsonb_build_object('username',$3::text))", [uid, uid + '@example.test', 'CratePerf' + uid.slice(0, 8)]);
    await db.query("select set_config('request.jwt.claim.sub',$1,true)", [uid]);
    await db.query('select public.initialize_profile()');
    await db.query(`insert into public.cards(owner_id,name,element,power,category,rarity,source_catalog_id,species,art_seed)
      select $1,a.name,a.element,0,'Animal',a.rarity,a.id,a.species,a.art_seed
      from public.bf_crate_animal_pool a
      where not exists(select 1 from public.cards c where c.owner_id=$1 and c.source_catalog_id=a.id)
        and length(trim(a.name)) between 1 and 40
      order by a.id limit $2`, [uid, process.argv.includes('--large') ? 200 : 70]);
    await db.query("insert into public.bf_crate_inventory(user_id,crate_key,quantity) values($1,'wild',11)", [uid]);
    const collection = (await db.query('select count(*)::integer n from public.cards where owner_id=$1', [uid])).rows[0].n;
    const keys = (await db.query('select key from public.bf_crate_types order by key')).rows.map(row => row.key);
    for (const key of keys) for (const duplicate of [false, true]) {
      const expected = (await db.query(originalCandidates, [uid, key, duplicate])).rows.map(row => JSON.stringify(row)).sort();
      const actual = (await db.query('select * from public.bf_crate_candidates($1,$2,$3)', [uid, key, duplicate])).rows.map(row => JSON.stringify(row)).sort();
      assert.deepEqual(actual, expected, `Eligibility and rarity weights must remain identical for ${key}, duplicates=${duplicate}`);
    }
    await db.query('set local role authenticated');
    await db.query("set local statement_timeout='8s'");
    for (const count of [0, 1, 5, 11]) {
      await db.query('savepoint opening_case');
      const start = Date.now();
      try {
        const request = crypto.randomUUID();
        const result = count === 0
          ? (await db.query('select public.bf_economy_state() r')).rows[0].r
          : (await db.query("select public.bf_open_crate_inventory($1,$2,'wild') r", [request, count])).rows[0].r;
        const elapsed = Date.now() - start;
        if (count) {
          assert.equal(result.openings.length, count);
          assert.equal(result.state.crate_inventory.wild ?? 0, 11 - count);
          assert.equal(result.state.crate_purchase_bonus.free, 1);
          assert.notEqual(result.state.balance, undefined, 'Final state must not remain deferred');
          const flags = (await db.query("select current_setting('bf.defer_crate_state',true) deferred,current_setting('bf.inventory_crate_open',true) inventory")).rows[0];
          assert.notEqual(flags.deferred, uid);
          assert.notEqual(flags.inventory, uid);
          const retry = (await db.query("select public.bf_open_crate_inventory($1,$2,'wild') r", [request, count])).rows[0].r;
          assert.equal(retry.change.already_applied, true);
          assert.deepEqual(retry.openings, result.openings);
          assert.equal(retry.state.crate_inventory.wild ?? 0, 11 - count);
        }
        timings.push({ operation: count ? `open ${count}` : 'economy state', milliseconds: elapsed, success: true });
      } catch (error) {
        timings.push({ operation: count ? `open ${count}` : 'economy state', milliseconds: Date.now() - start, success: false, code: error.code || 'assertion', error: error.message });
      }
      await db.query('rollback to savepoint opening_case');
    }
    console.log(JSON.stringify({ collectionSize: collection, role: 'authenticated', timeout: '8 seconds', timings }, null, 2));
    if (!process.argv.includes('--baseline')) assert(timings.every(item => item.success), 'Saved-crate RPCs must finish within the unchanged production timeout');
  } finally {
    await db.query('rollback'); await db.end();
    console.log('All performance fixtures and random reward effects rolled back.');
  }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
