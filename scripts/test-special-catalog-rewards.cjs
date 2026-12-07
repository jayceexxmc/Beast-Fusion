// Real canonical settlement under one rollback-only fixture transaction.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const root = path.resolve(__dirname, '..');
const api = require(path.resolve(process.argv[2]));
const pg = fs.readdirSync(root + '/node_modules/.pnpm').find(n => n.startsWith('pg@'));
const { Client } = require(root + `/node_modules/.pnpm/${pg}/node_modules/pg`);
const user = '78000000-0000-4000-8000-000000000080';

async function main() {
  const url = new URL(process.env.DIRECT_DATABASE_URL);
  if (url.port === '6543') throw Error('Use the session administration connection.');
  for (const key of ['sslmode','sslrootcert','sslcert','sslkey']) url.searchParams.delete(key);
  const db = new Client({ connectionString: url.toString(),
    ssl: { rejectUnauthorized: true, ca: fs.readFileSync('/tmp/supabase-ca.crt','utf8') } });
  await db.connect();
  try {
    await db.query('begin');
    const fixture = fs.readFileSync(root + '/artifacts/beast-fusion/supabase/tests/reward_pool_account_exclusions.sql','utf8');
    await db.query(fixture.slice(fixture.indexOf('-- Clone only'),
      fixture.indexOf('create or replace function pg_temp.assert_large_collection_pack')));
    await db.query("select set_config('request.jwt.claim.sub',$1,true),set_config('bf.golden_roll_suppressed','',true)",[user]);
    const raw = (await db.query('select public.bf_catalog_memory_snapshot_extended() value')).rows[0].value;
    const catalog = api.buildMemoryCatalog({ ...raw.base, ...raw.special });
    const recipient = (await db.query('select public.bf_catalog_recipient($1) value',[user])).rows[0].value;
    const fusion = [...catalog.packsByKey.values()].find(p => p.fusion_only);
    const candidates = api.packCandidates(catalog, fusion, recipient);
    const originalFusions = (await db.query(`select *,false duplicate from public.bf_crate_fusion_candidates($1,$2,false)
      union all select *,true duplicate from public.bf_crate_fusion_candidates($1,$2,true)`,[user,fusion.key])).rows;
    const norm = rows => rows.map(r => JSON.stringify([r.discovery_identity,r.card_id,r.rarity,r.weight,r.duplicate])).sort();
    assert.deepEqual(norm(candidates), norm(originalFusions));
    for (const pack of catalog.packs) {
      const expected = (await db.query('select public.bf_crate_config_before_memory($1) value',[pack.key])).rows[0].value;
      const actual = api.specialPackOffer(catalog, pack, recipient);
      for (const field of ['available','cost','card_count','guaranteed_new_cards','guaranteed_duplicate_cards',
        'unowned_count','duplicate_capacity','duplicate_chance']) {
        assert.deepEqual(actual[field], expected[field], `${pack.key}: ${field}`);
      }
    }
    console.log('PASS exact special-pack offers and Fusion candidate weights.');

    // Fail hard if any canonical broad animal/Fusion pool is consulted while
    // cached drawing or on-demand card delivery is enabled.
    for (const [signature, result] of [
      ['bf_crate_candidate_pool(uuid,text)','table(catalog_id uuid,card_id uuid,rarity text,weight integer,duplicate boolean)'],
      ['bf_crate_fusion_candidates(uuid,text,boolean)','table(discovery_identity text,card_id uuid,rarity text,weight integer)'],
      ['bf_illustrated_reward_pool(uuid)','setof public.bf_animal_catalog'],
      ['bf_level_card_pool(uuid,text)','setof public.bf_crate_animal_pool'],
    ]) {
      const definition = (await db.query('select pg_get_functiondef($1::regprocedure) definition',['public.'+signature])).rows[0].definition;
      const marker = definition.match(/AS (\$[^$]*\$)/)[1];
      const before = definition.slice(0,definition.indexOf('AS '+marker));
      await db.query(before.replace(/LANGUAGE\s+sql/i,'LANGUAGE plpgsql') +
        `AS $$ begin raise exception 'Forbidden SQL catalog selection';end $$`);
    }
    const oracle = await api.initializeCatalogOracle(db, catalog, 'special-pack-regression', recipient);
    await db.query(`insert into public.bf_graded_card_pack_inventory
      (purchase_request_id,user_id,grade_target,purchased_quantity,remaining_quantity) values($1,$2,7,1,1)`,[randomUUID(),user]);
    for (const key of ['cosmetic','variant_pack','graded_card',fusion.key]) {
      await db.query(`insert into public.bf_crate_inventory(user_id,crate_key,quantity) values($1,$2,1)
        on conflict(user_id,crate_key) do update set quantity=1`,[user,key]);
      const request = randomUUID();
      const start = Date.now();
      const result = ['graded_card', fusion.key].includes(key)
        ? await api.executeMemoryPackTransaction(db, {
          user, request, key, catalog,
          prepared: { revision: catalog.revision, signature: recipient && (await db.query(
            'select md5(public.bf_catalog_recipient($1)::text) signature', [user])).rows[0].signature, recipient },
          offer: api.packMemoryOffer(catalog, catalog.packsByKey.get(key), recipient),
          seed: Buffer.from(`special-${key}-seed`).toString('hex').slice(0, 64).padEnd(64, '0'),
        })
        : (await oracle.query('select public.bf_open_crate_inventory_item($1,$2,false) value',[request,key])).rows[0].value;
      assert.ok(result.opening?.id, `${key} opening missing`);
      if(key==='graded_card') assert.equal(result.opening.cards.length,1);
      if(key===fusion.key) assert.equal(result.opening.cards.length,fusion.card_count);
      const before = (await db.query('select sum(copies)::integer n from public.cards where owner_id=$1',[user])).rows[0].n;
       const replay = ['graded_card', fusion.key].includes(key)
        ? await api.executeMemoryPackTransaction(db, {
          user, request, key, catalog,
          prepared: { revision: catalog.revision, signature: recipient && (await db.query(
            'select md5(public.bf_catalog_recipient($1)::text) signature', [user])).rows[0].signature, recipient },
          offer: api.packMemoryOffer(catalog, catalog.packsByKey.get(key), recipient),
          seed: Buffer.from(`special-${key}-seed`).toString('hex').slice(0, 64).padEnd(64, '0'),
        })
        : (await oracle.query('select public.bf_open_crate_inventory_item($1,$2,false) value',[request,key])).rows[0].value;
      assert.equal(replay.opening.id,result.opening.id);
      assert.equal((await db.query('select sum(copies)::integer n from public.cards where owner_id=$1',[user])).rows[0].n,before);
      console.log(`PASS ${key===fusion.key?'Fusion':key} opening/replay ${Date.now()-start}ms.`);
    }
    for(const fn of ['bf_preload_recent_purchased_crates(1)','bf_preload_recent_care_level_rewards(1)',
      'bf_preload_next_purchased_crate(null)','bf_preload_next_unpurchased_crate()']) {
      assert.equal((await db.query(`select public.${fn} value`)).rows[0].value.disabled,true);
    }
    assert.equal((await db.query('select has_function_privilege($1,$2,$3) allowed',
      ['authenticated','public.bf_catalog_oracle_choice(text,uuid,jsonb)','EXECUTE'])).rows[0].allowed,false);
    console.log('PASS preload producers disabled; server-only reward decisions protected.');
  } finally {
    await db.query('rollback').catch(()=>{});
    await db.end();
  }
  console.log('All fixtures and random rewards rolled back.');
}
main().catch(error => { console.error('FAIL',error.code??'',error.message);process.exitCode=1; });
