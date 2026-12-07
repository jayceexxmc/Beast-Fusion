// Schema-only clone and synthetic players; never open a real player's crates.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { testCrateConcurrency } = require('./test-saved-crate-concurrency.cjs');
const root = path.resolve(__dirname, '../../..');
const pgPackage = fs.readdirSync(`${root}/node_modules/.pnpm`).find(name => name.startsWith('pg@'));
const { Client } = require(`${root}/node_modules/.pnpm/${pgPackage}/node_modules/pg`);
const bin = '/nix/store/269nimkimaaivb4z46bjc1rnjv9jpc0l-postgresql-17.6/bin';
const dir = fs.mkdtempSync('/tmp/beast-crate-qa-db-');
const output = `${root}/generated-artifacts/crate-opening-db`;
const port = 55434;
function command(name, args, env = {}) {
  const result = spawnSync(`${bin}/${name}`, args, { encoding: 'utf8', env: { ...process.env, ...env }, maxBuffer: 32 * 1024 * 1024 });
  if (result.status !== 0) throw new Error(`${name} failed (details retained locally, never connection credentials): ${name === 'pg_dump' ? 'schema export failed' : result.stderr.slice(-1000)}`);
  return result.stdout;
}
(async () => {
  const url = new URL(process.env.SUPABASE_DATABASE_URL);
  for (const key of ['sslmode', 'sslrootcert', 'sslcert', 'sslkey']) url.searchParams.delete(key);
  const remote = new Client({ connectionString: url.toString(), ssl: { rejectUnauthorized: true, ca: fs.readFileSync('/tmp/supabase-ca.crt', 'utf8') } });
  let db, started = false;
  fs.mkdirSync(output, { recursive: true });
  try {
    await remote.connect();
    await remote.query('begin read only');
    const roles = (await remote.query("select rolname from pg_roles where rolname !~ '^pg_'")).rows;
    const dump = command('pg_dump', ['--schema-only', '--no-owner', '--no-privileges', '--schema=public', '--schema=auth', '--schema=storage'], {
      PGHOST: url.hostname, PGPORT: url.port || '5432', PGDATABASE: url.pathname.slice(1), PGUSER: decodeURIComponent(url.username),
      PGPASSWORD: decodeURIComponent(url.password), PGSSLMODE: 'verify-full', PGSSLROOTCERT: '/tmp/supabase-ca.crt',
    });
    fs.writeFileSync(`${output}/schema.sql`, dump);
    const referenceTables = ['bf_economy_rules', 'bf_crate_types', 'bf_complex_ability_catalog', 'bf_animal_catalog', 'bf_catalog_presentation', 'bf_starter_species', 'bf_care_rules'];
    const config = {};
    for (const table of referenceTables) {
      if ((await remote.query('select to_regclass($1) name', [`public.${table}`])).rows[0].name) {
        config[table] = (await remote.query(`select to_jsonb(t) row from public.${table} t`)).rows.map(row => row.row);
      }
    }
    config.bf_shared_defaults = (await remote.query("select to_jsonb(t) row from public.bf_shared_defaults t where identity like 'animal:%'")).rows.map(row => row.row);
    await remote.query('rollback');
    await remote.end();
    console.log('Read-only schema and public catalog/configuration export complete.');
    command('initdb', ['-D', dir, '-A', 'trust', '-U', 'runner', '--no-locale', '-E', 'UTF8']);
    command('pg_ctl', ['-D', dir, '-l', `${output}/postgres.log`, '-o', `-F -p ${port} -k /tmp`, '-w', 'start']);
    started = true;
    db = new Client({ host: '/tmp', port, user: 'runner', database: 'postgres' });
    await db.connect();
    for (const { rolname } of roles) if (rolname !== 'runner') await db.query(`create role "${rolname.replaceAll('"', '""')}"`);
    await db.query('create schema extensions; create extension pgcrypto with schema extensions');
    await db.query(dump.replace(/^\\(?:un)?restrict[^\n]*$/gm, '').replaceAll('CREATE SCHEMA public;', 'CREATE SCHEMA IF NOT EXISTS public;'));
    await db.query('set search_path=public,extensions');
    await db.query("set track_functions='all'");
    for (const [table, rows] of Object.entries(config)) if (rows.length) {
      const anonymous = rows.map(row => Object.fromEntries(Object.entries(row).map(([key,value]) =>
        [key, ['updated_by','created_by','reviewer_id'].includes(key) ? null : value])));
      await db.query(`insert into public.${table} select * from jsonb_populate_recordset(null::public.${table},$1::jsonb) on conflict do nothing`, [JSON.stringify(anonymous)]);
    }
    if (process.env.FUSION_PRE_MIGRATION_SQL_TEST) {
      await db.query(fs.readFileSync(process.env.FUSION_PRE_MIGRATION_SQL_TEST, 'utf8'));
      console.log('Prepared synthetic pre-migration fixtures only in disposable local clone.');
    }
    if (!process.env.FUSION_SQL_TEST || process.env.CRATE_MIGRATION) {
      await db.query(fs.readFileSync(process.env.CRATE_MIGRATION || path.join(__dirname, '../supabase/migrations/196_crate_draw_candidate_performance.sql'), 'utf8'));
      console.log('Applied candidate migration only to disposable local clone.');
    }
    if (process.env.FUSION_SQL_TEST) {
      await db.query("select set_config('app.word_rush_test_mode','on',false)");
      db.on('notice', notice => console.log(notice.message));
      await db.query(fs.readFileSync(process.env.FUSION_SQL_TEST, 'utf8'));
      console.log('PASS Fusion database validation in the disposable clone.');
      return;
    }
    await db.query('begin');
    // Establish this suite's own reward contract in the clone. Guaranteed bonuses
    // exercise every reward channel without random extra copies making counts flaky.
    await db.query(`update bf_crate_types set enabled=true,card_count=5,
      guaranteed_new_cards=1,guaranteed_duplicate_cards=0,
      bonus_copy_chance=100,food_min=3,food_max=3,fusion_cell_chance=100,coins_min=7,coins_max=7
      where key='mythic'`);
    const uid = 'f1960000-0000-4000-8000-000000000001';
    await db.query("insert into auth.users(id,email) values($1,'crate-qa@example.test')", [uid]);
    await db.query("select set_config('request.jwt.claim.sub',$1,true)", [uid]);
    await db.query('select public.initialize_profile()');
    await db.query("set local session_replication_role='replica'");
    // Public templates only: no real player's inventory, ownership or copy counts.
    await db.query(`insert into cards(owner_id,name,element,power,category,rarity,source_catalog_id,species,art_seed,copies,discovery_identity)
      select $1,left(name,40),element,power,'Animal',rarity,id,species,art_seed,1,'animal:'||id
      from bf_animal_catalog where rarity='mythical' order by id limit 20`, [uid]);
    await db.query("set local session_replication_role='origin'");
    await db.query("insert into bf_care_wallets(user_id) values($1) on conflict do nothing", [uid]);
    await db.query("insert into bf_crate_inventory(user_id,crate_key,quantity) values($1,'mythic',30) on conflict(user_id,crate_key) do update set quantity=30", [uid]);
    await db.query('select public.bf_economy_state()'); // Create the wallet before measuring coin deltas.
    await db.query('select public.bf_care_tick()');
    await db.query('savepoint seed');
    console.log('Synthetic player initialized using public catalog templates only.');
    for (const count of [1, 10, 11]) {
      await db.query('rollback to savepoint seed');
      const request = `f1960000-0000-4000-8000-${String(count).padStart(12, '0')}`;
      await db.query("set local statement_timeout='8s'");
      const start = Date.now();
      const beforeCalls = Number((await db.query("select calls from pg_stat_xact_user_functions where funcname='bf_crate_candidates'")).rows[0]?.calls ?? 0);
      try {
        const result = (await db.query("select public.bf_open_crate_inventory($1,$2,'mythic') result", [request, count])).rows[0].result;
        const elapsed = Date.now() - start;
        if (result.openings.length !== count) throw new Error('Wrong opening count');
        const stock = (await db.query("select quantity from bf_crate_inventory where user_id=$1 and crate_key='mythic'", [uid])).rows[0].quantity;
        if (stock !== 30 - count) throw new Error('Wrong inventory debit');
        const copies = (await db.query('select sum(copies) n from cards where owner_id=$1', [uid])).rows[0].n;
        const replay = (await db.query("select public.bf_open_crate_inventory($1,$2,'mythic') result", [request, count])).rows[0].result;
        if (!replay.change.already_applied || JSON.stringify(replay.openings) !== JSON.stringify(result.openings)) throw new Error('Replay changed rewards');
        const afterCopies = (await db.query('select sum(copies) n from cards where owner_id=$1', [uid])).rows[0].n;
        if (copies !== afterCopies) throw new Error('Replay granted duplicate cards');
        const calls = Number((await db.query("select calls from pg_stat_xact_user_functions where funcname='bf_crate_candidates'")).rows[0]?.calls ?? 0)-beforeCalls;
        console.log(`PASS ${count} Mythical Crate(s): ${elapsed}ms, ${calls} candidate scans including replay, correct receipts, stock and retry.`);
      } catch (error) {
        console.log(`FAIL ${count} Mythical Crate(s): ${Date.now()-start}ms`, error.code, error.message, error.where);
        throw error;
      }
    }
    await db.query('rollback to savepoint seed');
    await db.query('commit'); // Committed fixtures exist only in the disposable local server.
    await testCrateConcurrency({ db, Client, port, uid });
  } finally {
    await db?.end().catch(() => {});
    await remote.end().catch(() => {});
    if (started) command('pg_ctl', ['-D', dir, '-m', 'immediate', '-w', 'stop']);
    fs.rmSync(dir, { recursive: true, force: true });
  }
})().catch(error => { console.error('Clone verification failed:', error.code || '', error.message, error.where || ''); process.exitCode = 1; });
