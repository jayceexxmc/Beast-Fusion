// Verify the Care snapshot fast path in a rollback-only Supabase schema clone.
// No production account, pet state, wallet, or reward data is modified.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const pkgs = path.resolve(__dirname, '../../../node_modules/.pnpm');
const { Client } = require(`${pkgs}/${fs.readdirSync(pkgs).find((name) => name.startsWith('pg@'))}/node_modules/pg`);

async function main() {
  const url = new URL(process.env.SUPABASE_DATABASE_URL);
  for (const key of ['sslmode', 'sslrootcert', 'sslcert', 'sslkey']) url.searchParams.delete(key);
  const db = new Client({
    connectionString: url.toString(),
    ssl: { rejectUnauthorized: true, ca: fs.readFileSync('/tmp/supabase-ca.crt', 'utf8') },
  });
  const schema = `care_tick_qa_${crypto.randomBytes(5).toString('hex')}`;
  const userId = crypto.randomUUID();
  const firstPet = crypto.randomUUID();
  const secondPet = crypto.randomUUID();
  const rewrite = (sql) => sql
    .replaceAll('public.', `${schema}.`)
    .replaceAll("SET search_path TO 'public', 'pg_temp'", `SET search_path TO '${schema}', 'pg_temp'`)
    .replaceAll('SET search_path = public, pg_temp', `SET search_path = ${schema}, pg_temp`);

  await db.connect();
  try {
    await db.query('begin');
    await db.query(`create schema ${schema}`);
    for (const table of ['bf_wallets', 'bf_care_wallets', 'bf_care_active', 'bf_companions', 'bf_care_pet_slots', 'cards']) {
      await db.query(`create table ${schema}.${table} (like public.${table} including all)`);
    }
    await db.query(`
      create table ${schema}.qa_tick_calls (id bigint generated always as identity);
      create function ${schema}.bf_care_level_odds() returns jsonb language sql immutable as $$ select '[]'::jsonb $$;
      create function ${schema}.bf_card_cosmetics(uuid) returns jsonb language sql immutable as $$ select '{}'::jsonb $$;
      create function ${schema}.bf_care_xp_needed(bigint) returns bigint language sql immutable as $$ select 200::bigint $$;
      create function ${schema}.bf_exploration_rewards(integer) returns jsonb language sql immutable as $$ select '{}'::jsonb $$;
    `);

    const tickBeforeSlots = (await db.query(
      "select pg_get_functiondef('public.bf_care_tick_before_pet_slots()'::regprocedure) definition",
    )).rows[0].definition;
    const tick = (await db.query(
      "select pg_get_functiondef('public.bf_care_tick()'::regprocedure) definition",
    )).rows[0].definition
      .replace('CREATE OR REPLACE FUNCTION public.bf_care_tick()', `CREATE OR REPLACE FUNCTION ${schema}.bf_care_tick_real()`);
    await db.query(rewrite(tickBeforeSlots));
    await db.query(rewrite(tick));
    await db.query(`
      create function ${schema}.bf_care_tick() returns void
      language plpgsql security definer set search_path=${schema},pg_temp
      as $$ begin
        insert into ${schema}.qa_tick_calls default values;
        perform ${schema}.bf_care_tick_real();
      end $$;
    `);

    let migration = fs.readFileSync(
      path.join(__dirname, '../supabase/migrations/599_care_state_skip_unneeded_tick.sql'),
      'utf8',
    )
      .replace(/^begin;\s*/i, '')
      .replace(/notify pgrst,\s*'reload schema';/i, '')
      .replace(/commit;\s*$/i, '');
    migration = rewrite(migration);
    await db.query(migration);

    await db.query("select set_config('request.jwt.claim.sub',$1,true)", [userId]);
    let state = (await db.query(`select ${schema}.bf_care_state_pre_activities() state`)).rows[0].state;
    assert.equal(state.food, 5, 'initialization returns the default Care wallet state');
    assert.equal((await db.query(`select count(*)::int n from ${schema}.qa_tick_calls`)).rows[0].n, 1,
      'first state read initializes rows through the tick');

    const abilityId = (await db.query(
      'select id from public.bf_complex_ability_catalog order by id limit 1',
    )).rows[0]?.id;
    assert(abilityId, 'A current ability is available for the synthetic cards');
    await db.query(`insert into ${schema}.cards(id,owner_id,name,element,power,category,rarity,complex_ability_id)
      values ($1,$3,'QA Lynx','Earth',1,'Animal','common',$4),($2,$3,'QA Otter','Water',1,'Animal','common',$4)`,
    [firstPet, secondPet, userId, abilityId]);
    await db.query(`insert into ${schema}.bf_companions(card_id,user_id,xp,last_tick,hunger,hunger_updated_at)
      values ($1,$3,25,clock_timestamp(),100,clock_timestamp()),($2,$3,0,clock_timestamp(),100,clock_timestamp())`,
    [firstPet, secondPet, userId]);
    await db.query(`update ${schema}.bf_care_active set card_id=$1 where user_id=$2`, [firstPet, userId]);
    await db.query(`insert into ${schema}.bf_care_pet_slots(user_id,card_id,slot_number)
      values ($1,$2,1),($1,$3,2)`, [userId, firstPet, secondPet]);

    await db.query(`delete from ${schema}.qa_tick_calls`);
    state = (await db.query(`select ${schema}.bf_care_state_pre_activities() state`)).rows[0].state;
    assert.equal(state.progress.xp, 25, 'recent pet progress remains unchanged');
    assert.equal((await db.query(`select count(*)::int n from ${schema}.qa_tick_calls`)).rows[0].n, 0,
      'routine state reads skip the mutating tick');

    await db.query(`update ${schema}.bf_companions set last_tick=clock_timestamp()-interval '2 hours'
      where card_id in ($1,$2)`, [firstPet, secondPet]);
    await db.query(`delete from ${schema}.qa_tick_calls`);
    state = (await db.query(`select ${schema}.bf_care_state_pre_activities() state`)).rows[0].state;
    assert.equal(state.progress.xp, 45, 'active pet still receives two hours of passive XP');
    assert.equal(Number((await db.query(
      `select xp from ${schema}.bf_companions where card_id=$1`, [secondPet],
    )).rows[0].xp), 20, 'assigned pet still receives two hours of passive XP');
    assert.equal((await db.query(`select count(*)::int n from ${schema}.qa_tick_calls`)).rows[0].n, 1,
      'an overdue active pet triggers exactly one tick');

    await db.query(`update ${schema}.bf_companions
      set last_tick=clock_timestamp(), hunger=100,
          hunger_updated_at=clock_timestamp()-interval '2 hours'
      where card_id=$1`, [secondPet]);
    await db.query(`delete from ${schema}.qa_tick_calls`);
    await db.query(`select ${schema}.bf_care_state_pre_activities()`);
    const secondary = (await db.query(
      `select xp,hunger from ${schema}.bf_companions where card_id=$1`, [secondPet],
    )).rows[0];
    assert.equal(Number(secondary.xp), 20, 'hunger-only tick leaves recent pet XP unchanged');
    assert.equal(secondary.hunger, 80, 'assigned pet hunger still decays by elapsed hours');
    assert.equal((await db.query(`select count(*)::int n from ${schema}.qa_tick_calls`)).rows[0].n, 1,
      'overdue slot updates trigger exactly one tick');

    console.log('PASS Care snapshot skips the locked tick for current state and still initializes/accrues overdue pet XP and hunger.');
  } finally {
    await db.query('rollback').catch(() => {});
    await db.end();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
