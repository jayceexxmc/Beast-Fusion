// Rollback-only integration verification. Never commits fixtures or rewards.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const api = require(path.resolve(process.argv[2]));
const pkg = fs.readdirSync(root + '/node_modules/.pnpm').find(name => name.startsWith('pg@'));
const { Client } = require(root + `/node_modules/.pnpm/${pkg}/node_modules/pg`);
const user = '78000000-0000-4000-8000-000000000080';
// Snapshot metadata/DDL is installed first in its own short transaction, so a
// long rollback-only test never holds trigger-DDL locks on live reward tables.
const normalize = rows => rows.map(row => JSON.stringify({
  catalog_id: row.catalog_id, card_id: row.card_id, rarity: row.rarity,
  weight: row.weight, duplicate: row.duplicate,
})).sort();

async function main() {
  const url = new URL(process.env.DIRECT_DATABASE_URL);
  if (url.port === '6543') throw new Error('Use the session administration connection.');
  for (const key of ['sslmode', 'sslrootcert', 'sslcert', 'sslkey']) url.searchParams.delete(key);
  const db = new Client({ connectionString: url.toString(), connectionTimeoutMillis: 10000,
    ssl: { rejectUnauthorized: true, ca: fs.readFileSync('/tmp/supabase-ca.crt', 'utf8') } });
  await db.connect();
  try {
    await db.query('begin');
    const required = (await db.query(`select to_regprocedure('public.bf_catalog_memory_snapshot_compact()') compact,
      to_regprocedure('public.bf_catalog_memory_snapshot_extended()') extended,
      to_regprocedure('public.bf_catalog_memory_open(uuid,uuid,text,bigint,text,jsonb,jsonb,text)') open`)).rows[0];
    assert.ok(required.compact && required.extended && required.open, 'Cached catalog migrations are not applied.');
    const fixture = fs.readFileSync(`${root}/artifacts/beast-fusion/supabase/tests/reward_pool_account_exclusions.sql`, 'utf8');
    const start = fixture.indexOf('-- Clone only');
    const end = fixture.indexOf('create or replace function pg_temp.assert_large_collection_pack');
    assert.ok(start > 0 && end > start);
    await db.query(fixture.slice(start, end));
    await db.query("select set_config('bf.golden_roll_suppressed','',true)");
    const largest = (await db.query(`select owner_id from public.cards
      where source_catalog_id is not null and category='Animal'
      group by owner_id order by count(*) desc limit 1`)).rows[0].owner_id;
    let comparisons = 0;
    if (!process.argv.includes('--draw-only') && !process.argv.includes('--skip-pools')) {
    for (const artOnly of [true, false]) {
      await db.query('update public.bf_catalog_presentation set art_only=$1 where singleton', [artOnly]);
      const raw = (await db.query('select public.bf_catalog_memory_snapshot_compact() value')).rows[0].value;
      const catalog = api.buildMemoryCatalog(raw);
      for (const owner of [null, largest, user]) {
        await db.query("select set_config('request.jwt.claim.sub',$1,true),set_config('bf.reward_user_id','',true)", [owner ?? '']);
        const recipient = (await db.query('select public.bf_catalog_recipient($1) value', [owner])).rows[0].value;
        for (const key of ['wild', 'air', 'mythic', 'enchanted', 'fusion']) {
          const expected = (await db.query('select * from public.bf_crate_candidate_pool($1,$2)', [owner, key])).rows;
          const actual = api.packCandidates(catalog, catalog.packsByKey.get(key), recipient);
          assert.deepEqual(normalize(actual), normalize(expected), `Candidate mismatch for ${key}`);
          comparisons++;
          const original = (await db.query('select public.bf_crate_config_before_memory($1) value', [key])).rows[0].value;
          const offer = api.packMemoryOffer(catalog, catalog.packsByKey.get(key), recipient);
          for (const field of ['cost', 'card_count', 'guaranteed_new_cards', 'guaranteed_duplicate_cards',
            'duplicate_chance', 'enabled', 'available', 'unowned_count', 'owned_duplicate_count', 'duplicate_capacity']) {
            assert.deepEqual(offer[field], original[field], `Offer field ${field} differs for ${key}`);
          }
        }
      }
    }
    console.log(`PASS: ${comparisons} complete candidate/weight and offer comparisons across account and art settings.`);
    }
    await db.query('update public.bf_catalog_presentation set art_only=true where singleton');
    await db.query("select set_config('request.jwt.claim.sub',$1,true)", [user]);
    const catalog = api.buildMemoryCatalog((await db.query('select public.bf_catalog_memory_snapshot_compact() value')).rows[0].value);
    if (!process.argv.includes('--draw-only')) {
    for (const kind of ['animal', 'fusion', 'starter']) for (const sort of kind === 'animal' ? ['name', 'newest', 'newest_art'] : ['name']) {
      for (const page of [0, 2]) {
        const args = { p_kind: kind, p_page: page, p_search: '', p_retired: false,
          p_element: null, p_rarity: null, p_sort: sort };
        // The fixture is not an admin. Compare the exact public RPC under a
        // transaction-local admin identity already present, never grant admin.
        const admin = (await db.query('select user_id from public.bf_admin_users limit 1')).rows[0]?.user_id;
        assert.ok(admin, 'Administrator fixture identity is required for read-only equivalence.');
        await db.query("select set_config('request.jwt.claim.sub',$1,true)", [admin]);
        const expected = (await db.query('select public.bf_admin_catalog_filtered_sorted($1,$2,$3,$4,$5,$6,$7) value',
          [kind, '', page, false, null, null, sort])).rows[0].value;
        assert.deepEqual(api.memoryAdminPage(catalog, args, ''), expected, `Admin ${kind}/${sort}/${page} mismatch`);
      }
    }
    console.log('PASS: admin pages, sort/null ordering, totals and numbered page jumps match the existing RPC.');
    }
    await db.query("select set_config('request.jwt.claim.sub',$1,true)", [user]);
    const extended = (await db.query('select public.bf_catalog_memory_snapshot_extended() value')).rows[0].value;
    const rewardCatalog = api.buildMemoryCatalog({ ...extended.base, ...extended.special });
    const pack = rewardCatalog.packsByKey.get('wild');
    const prepared = (await db.query('select public.bf_catalog_memory_prepare($1) value', [user])).rows[0].value;
    const offer = api.packMemoryOffer(rewardCatalog, pack, prepared.recipient);
    const request = require('node:crypto').randomUUID();
    const seed = 'ab'.repeat(32);
    await api.initializeCatalogOracle(db, rewardCatalog, seed, prepared.recipient);
    const started = Date.now();
    const scansBefore = (await db.query(`select seq_scan from pg_stat_xact_user_tables
      where relid='public.bf_animal_catalog'::regclass`)).rows[0].seq_scan;
    await db.query("set local statement_timeout='8s'");
    const xpBefore = BigInt((await db.query('select total_xp from public.profiles where id=$1', [user])).rows[0].total_xp);
    // Global selection helpers must never be reached on the cached path.
    await db.query(`create or replace function public.bf_crate_candidate_pool(p_user uuid,p_key text)
      returns table(catalog_id uuid,card_id uuid,rarity text,weight integer,duplicate boolean)
      language plpgsql stable security definer set search_path=public,pg_temp as $body$
      begin raise exception 'Unexpected catalog candidate scan during cached opening';end $body$`);
    const openingStarted = Date.now();
    const result = await api.executeMemoryPackTransaction(db, {
      user, request, key: 'wild', catalog: rewardCatalog, prepared, offer, seed,
    });
    const openingMs = Date.now() - openingStarted;
    assert.ok(result?.opening?.cards?.length, 'Opening never completed');
    const xpAfter = BigInt((await db.query('select total_xp from public.profiles where id=$1', [user])).rows[0].total_xp);
    assert.equal(BigInt(result.opening.account_xp), xpAfter - xpBefore, 'Receipt XP changed');
    const before = (await db.query('select sum(copies) n from public.cards where owner_id=$1', [user])).rows[0].n;
    const retryPrepared = (await db.query('select public.bf_catalog_memory_prepare($1) value', [user])).rows[0].value;
    await api.initializeCatalogOracle(db, rewardCatalog, seed, retryPrepared.recipient);
    const retryStarted = Date.now();
    const retry = await api.executeMemoryPackTransaction(db, {
      user, request, key: 'wild', catalog: rewardCatalog, prepared: retryPrepared,
      offer: api.packMemoryOffer(rewardCatalog, pack, retryPrepared.recipient), seed,
    });
    const retryMs = Date.now() - retryStarted;
    assert.equal(retry.opening.id, result.opening.id);
    assert.deepEqual(retry.opening.cards, result.opening.cards);
    assert.equal(retry.change.already_applied, true);
    assert.equal((await db.query('select sum(copies) n from public.cards where owner_id=$1', [user])).rows[0].n, before);
    assert.equal((await db.query("select quantity from public.bf_crate_inventory where user_id=$1 and crate_key='wild'", [user])).rows[0].quantity, 2);
    assert.equal((await db.query("select has_function_privilege('authenticated','public.bf_catalog_memory_open(uuid,uuid,text,bigint,text,jsonb,jsonb,text)','EXECUTE') allowed")).rows[0].allowed, false);
    const scansAfter = (await db.query(`select seq_scan from pg_stat_xact_user_tables
      where relid='public.bf_animal_catalog'::regclass`)).rows[0].seq_scan;
    assert.equal(scansAfter, scansBefore, 'Pack opening performed a catalog sequential scan');
    console.log(`PASS: ${prepared.recipient.owned.length}-card collection: opening ${openingMs}ms; replay ${retryMs}ms; full verification ${Date.now() - started}ms. One debit/receipt; no catalog selection SQL or sequential scans; private settlement inaccessible to players.`);
    const revision = (await db.query('select revision from public.bf_catalog_memory_revision')).rows[0].revision;
    await db.query('update public.bf_animal_catalog set name=name where false');
    assert.equal((await db.query('select revision from public.bf_catalog_memory_revision')).rows[0].revision, revision);
    await db.query('update public.bf_animal_catalog set name=name where id=(select id from public.bf_animal_catalog limit 1)');
    assert.ok(BigInt((await db.query('select revision from public.bf_catalog_memory_revision')).rows[0].revision) > BigInt(revision));
    console.log('PASS: real catalog writes invalidate caches; no-op writes do not.');
  } finally {
    await db.query('rollback').catch(() => {});
    await db.end();
  }
  console.log('All database changes, fixtures and test rewards rolled back.');
}
main().catch(error => {
  console.error('Catalog integration failed:', error.code ?? 'ASSERTION',
    error.message);
  process.exitCode = 1;
});
