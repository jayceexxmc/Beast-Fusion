// Exercise actual raid SQL in a transaction-local schema; never seed real players/raids.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const pkg = fs.readdirSync(path.join(root, 'node_modules/.pnpm')).find(n => n.startsWith('pg@'));
const { Client } = require(path.join(root, 'node_modules/.pnpm', pkg, 'node_modules/pg'));
const schema = 'raid_bonus_test_' + crypto.randomBytes(6).toString('hex');
const before = "timestamptz '2026-10-14 12:30:00+00'";
const after = "timestamptz '2026-10-14 14:30:00+00'";
function remap(sql) {
  return sql.replace(/\bpublic\./g, schema + '.')
    .replace(/SET search_path TO 'public'/g, `SET search_path TO '${schema}'`)
    .replace(/search_path=public,pg_temp/g, `search_path=${schema},pg_temp`)
    .replace(/clock_timestamp\(\)/g, before);
}
async function main() {
  const url = new URL(process.env.SUPABASE_DATABASE_URL);
  for (const key of ['sslmode', 'sslrootcert', 'sslcert', 'sslkey']) url.searchParams.delete(key);
  const db = new Client({ connectionString: url.toString(), ssl: {
    rejectUnauthorized: true, ca: fs.readFileSync('/tmp/supabase-ca.crt', 'utf8'),
  } });
  await db.connect();
  try {
    await db.query('begin');
    await db.query(`create schema ${schema}`);
    for (const table of ['cards', 'bf_companions', 'bf_starter_species', 'bf_shared_defaults',
      'bf_raid_events', 'bf_raid_participants', 'bf_raid_rates', 'bf_raid_ticks', 'bf_card_variants',
      'bf_room_raids', 'bf_room_raid_members', 'bf_room_raid_rates', 'bf_room_raid_taps',
      'bf_room_raid_ticks', 'bf_room_raid_injuries']) {
      await db.query(`create table ${schema}.${table} (like public.${table} including all)`);
    }
    const names = ['bf_raid_damage', 'bf_raid_pet', 'bf_room_raid_pet', 'bf_raid_rate_changed',
      'bf_room_raid_rate_changed', 'bf_raid_advance', 'bf_room_raid_advance'];
    for (const name of names) {
      const f = await db.query("select pg_get_functiondef(oid) as body from pg_proc where pronamespace='public'::regnamespace and proname=$1", [name]);
      if (f.rows.length) await db.query(remap(f.rows[0].body));
    }
    await db.query(`create function ${schema}.bf_random_int(integer) returns integer language sql immutable as 'select 0'`);
    const user = crypto.randomUUID(), card = crypto.randomUUID(), event = crypto.randomUUID(), room = crypto.randomUUID();
    await db.query(`insert into ${schema}.cards(id,owner_id,name,category,rarity,element,power,copies)
      values($1,$2,'Mythical test animal','Animal','mythical','Earth',1,1)`, [card,user]);
    await db.query(`insert into ${schema}.bf_companions(card_id,user_id,level) values($1,$2,3)`, [card,user]);
    const oldPet = { id: card, name: 'Mythical test animal', category: 'Animal', level: 3, elements: ['Earth'], rate: 6, image_path: null };
    await db.query(`insert into ${schema}.bf_raid_events(id,starts_at,ends_at,boss,last_tick_at,status,boosted_element,calendar_timezone)
      values($1,'2026-10-12 00:00+00','2026-10-19 00:00+00','{}','2026-10-14 11:00+00','published','Earth','UTC')`, [event]);
    await db.query(`insert into ${schema}.bf_raid_participants(event_id,user_id,card_id,pet,joined_at)
      values($1,$2,$3,$4,'2026-10-14 10:00+00')`, [event,user,card,oldPet]);
    await db.query(`insert into ${schema}.bf_raid_rates(event_id,user_id,effective_at,pet)
      values($1,$2,'2026-10-14 10:00+00',$3)`, [event,user,oldPet]);
    const config = { boosted_elements: ['Earth'], injury_odds: { fatigued: 0, injured: 0, wounded: 0 } };
    await db.query(`insert into ${schema}.bf_room_raids(id,template_id,title,raid,visibility,code,base_hp,max_hp,last_tick_at)
      values($1,$2,'Test room',$3,'private','ABCDEF',1000000,1000000,'2026-10-14 11:00+00')`, [room,crypto.randomUUID(),config]);
    await db.query(`insert into ${schema}.bf_room_raid_members(room_id,user_id,card_id,pet,enrolled_at,reserved)
      values($1,$2,$3,$4,'2026-10-14 10:00+00',true)`, [room,user,card,oldPet]);
    await db.query(`insert into ${schema}.bf_room_raid_rates(room_id,user_id,effective_at,pet,active)
      values($1,$2,'2026-10-14 10:00+00',$3,true)`, [room,user,oldPet]);
    await db.query(`insert into ${schema}.bf_room_raid_taps(room_id,user_id,hour_at,taps)
      values($1,$2,'2026-10-14 11:00+00',3),($1,$2,'2026-10-14 12:00+00',5)`, [room,user]);
    const migration = remap(fs.readFileSync(path.join(root, 'artifacts/beast-fusion/supabase/migrations/203_mythical_animal_raid_damage.sql'), 'utf8')
      .replace(/^begin;\s*$/m, '').replace(/^commit;\s*$/m, ''));
    await db.query(migration);
    // A rerun does not append another bonus or compound the rate.
    await db.query(migration);
    assert.equal((await db.query(`select count(*)::integer n from ${schema}.bf_raid_rates`)).rows[0].n, 2);
    assert.equal((await db.query(`select count(*)::integer n from ${schema}.bf_room_raid_rates`)).rows[0].n, 2);
    const pet = (await db.query(`select ${schema}.bf_raid_pet($1,$2,'Earth') pet`, [card,user])).rows[0].pet;
    assert.equal(pet.rate, 9); assert.equal(pet.damage_multiplier, 1.5);
    for (const [category, rarity, bonus] of [['Animal','mythical',1.5], ['Animal','mythic',1.5],
      ['Animal','legendary',1], ['Animal','common',1], ['Fusion','mythical',1]]) {
      for (const taps of [1,3,10,100]) for (const boosts of [0,1,2,3]) {
        const base = taps * 3 * 2 ** boosts;
        const r = await db.query(`select ${schema}.bf_raid_damage($1,$2)::text amount`, [base,{ category,rarity }]);
        assert.equal(Number(r.rows[0].amount), Math.floor(base * bonus));
      }
    }
    for (const name of ['bf_raid_advance', 'bf_room_raid_advance']) {
      const f = await db.query('select pg_get_functiondef(oid) body from pg_proc where pronamespace=$1::regnamespace and proname=$2', [schema,name]);
      await db.query(f.rows[0].body.replaceAll(before,after));
      await db.query(`select ${schema}.${name}()`);
      await db.query(`select ${schema}.${name}()`); // Duplicate calls must not add strikes.
    }
    const weekly = (await db.query(`select damage::integer d from ${schema}.bf_raid_ticks order by tick_at`)).rows.map(r => r.d);
    const roomHits = (await db.query(`select damage::integer d from ${schema}.bf_room_raid_ticks order by tick_at`)).rows.map(r => r.d);
    assert.deepEqual(weekly, [6,9,9]);
    assert.deepEqual(roomHits, [18,45,90]);
    // Rarity/category edits create future snapshots and do not rewrite old strikes.
    await db.query(`update ${schema}.cards set category='Fusion' where id=$1`, [card]);
    const changed = (await db.query(`select pet from ${schema}.bf_raid_participants`)).rows[0].pet;
    assert.equal(changed.damage_multiplier, 1); assert.equal(changed.rate, 6);
    assert.equal((await db.query(`select total_damage::integer d from ${schema}.bf_raid_events`)).rows[0].d, 24);
    assert.equal((await db.query(`select total_damage::integer d from ${schema}.bf_room_raids`)).rows[0].d, 153);
    console.log('PASS: multiplier matrix, both real raid workers, manual/automatic hits, history cutover, reruns, category changes; no live player data changed.');
  } finally {
    await db.query('rollback').catch(() => {});
    await db.end();
  }
}
main().catch(e => { console.error('Raid bonus verification failed:', e.code || '', e.message); process.exitCode = 1; });
