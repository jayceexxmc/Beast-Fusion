// Exercises migration 266 in an isolated, rollback-only schema on the Supabase
// connection. It never changes real player inventory or card data.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const pkgs = path.resolve(__dirname, '../../../node_modules/.pnpm');
const { Client } = require(pkgs + '/' + fs.readdirSync(pkgs).find(n => n.startsWith('pg@')) + '/node_modules/pg');

async function main() {
  const url = new URL(process.env.SUPABASE_DATABASE_URL);
  for (const key of ['sslmode', 'sslrootcert', 'sslcert', 'sslkey']) url.searchParams.delete(key);
  const db = new Client({
    connectionString: url.toString(),
    ssl: { rejectUnauthorized: true, ca: fs.readFileSync('/tmp/supabase-ca.crt', 'utf8') },
  });
  const schema = 'player_rewards_qa_' + crypto.randomBytes(5).toString('hex');
  const uid = crypto.randomUUID();
  const otherUser = crypto.randomUUID();
  const trophyId = crypto.randomUUID();
  const rewardCardId = crypto.randomUUID();
  const ordinaryFusionId = crypto.randomUUID();
  const rewrite = text => text.replaceAll('public.', `${schema}.`);
  await db.connect();
  try {
    await db.query('begin');
    await db.query(`create schema ${schema}`);
    await db.query(`grant usage on schema ${schema} to authenticated, anon`);
    for (const table of ['profiles', 'bf_trophy_catalog', 'bf_player_trophies', 'cards']) {
      await db.query(`create table ${schema}.${table} (like public.${table} including all)`);
    }
    // The disposable schema does not inherit the production tables' RLS policies.
    // Grant only the fixture role the minimum inventory access needed to exercise
    // the authenticated RPC calls; the whole transaction is rolled back below.
    await db.query(`grant select,update on ${schema}.cards to authenticated;
      grant select on ${schema}.bf_trophy_catalog to authenticated;
      grant select,update on ${schema}.bf_player_trophies to authenticated`);
    await db.query(`insert into ${schema}.profiles(id,username) values($1,'qa_reward_owner'),($2,'qa_other_owner')`, [uid, otherUser]);
    await db.query(`insert into ${schema}.bf_trophy_catalog(id,name,image_path,active)
      values($1,'QA Test Trophy','catalog/qa.png',true)`, [trophyId]);
    await db.query(`insert into ${schema}.bf_player_trophies(user_id,trophy_id,quantity,invaluable_quantity)
      values($1,$2,11,0)`, [uid, trophyId]);
    await db.query(`insert into ${schema}.cards(id,owner_id,name,element,power,category,rarity,recipe)
      values
      ($1,$3,'Mythic Reward Fusion','Air',10,'Fusion','mythical',
        '{"reward":"blessed","ingredients":[{"identity":"animal:air","name":"Air Animal"},{"identity":"animal:earth","name":"Earth Animal"},{"identity":"animal:water","name":"Water Animal"}]}'),
      ($2,$3,'Player Fusion','Earth',8,'Fusion','rare','{"parents":[]}')`,
    [rewardCardId, ordinaryFusionId, uid]);

    const migrationFile = path.join(__dirname, '../supabase/migrations/266_trophy_crafting_and_reward_fusion_renames.sql');
    const migration = rewrite(fs.readFileSync(migrationFile, 'utf8')).replace(/^begin;\s*/i, '').replace(/commit;\s*$/i, '');
    await db.query(migration);
    await db.query(migration);

    await db.query(`select set_config('request.jwt.claim.sub',$1,true)`, [uid]);
    await db.query('set local role authenticated');

    const nameState = (await db.query(`select ${schema}.bf_reward_fusion_rename_state($1) value`, [rewardCardId])).rows[0].value;
    assert.equal(nameState.eligible, true);
    assert.equal(nameState.available, true);
    const recipeBefore = (await db.query(`select recipe from ${schema}.cards where id=$1`, [rewardCardId])).rows[0].recipe;
    const renameRequest = crypto.randomUUID();
    const renamed = (await db.query(`select ${schema}.bf_reward_fusion_rename($1,$2,$3) value`,
      [rewardCardId, 'Stormglass Guardian', renameRequest])).rows[0].value;
    assert.equal(renamed.name, 'Stormglass Guardian');
    assert.equal(renamed.name_change_used, true);
    const replay = (await db.query(`select ${schema}.bf_reward_fusion_rename($1,$2,$3) value`,
      [rewardCardId, 'Stormglass Guardian', renameRequest])).rows[0].value;
    assert.equal(replay.already_applied, true, 'Same request is safe to retry');
    const nameStateAfter = (await db.query(`select ${schema}.bf_reward_fusion_rename_state($1) value`, [rewardCardId])).rows[0].value;
    assert.equal(nameStateAfter.available, false);
    assert.deepEqual((await db.query(`select recipe from ${schema}.cards where id=$1`, [rewardCardId])).rows[0].recipe, recipeBefore,
      'Renaming does not change the random three-card recipe');
    assert.equal((await db.query(`select name from ${schema}.cards where id=$1`, [rewardCardId])).rows[0].name, 'Stormglass Guardian');
    await db.query('savepoint duplicate_rename');
    await assert.rejects(
      () => db.query(`select ${schema}.bf_reward_fusion_rename($1,'Another Name',$2)`, [rewardCardId, crypto.randomUUID()]),
      /has already used its one-time name change/,
    );
    await db.query('rollback to savepoint duplicate_rename');
    await db.query('release savepoint duplicate_rename');
    assert.equal((await db.query(`select ${schema}.bf_reward_fusion_rename_state($1) value`, [ordinaryFusionId])).rows[0].value.eligible, false,
      'Ordinary fusions do not get the reward-only rename');

    const craftRequest = crypto.randomUUID();
    const beforeCraft = (await db.query(`select quantity,invaluable_quantity from ${schema}.bf_player_trophies where user_id=$1 and trophy_id=$2`, [uid, trophyId])).rows[0];
    const craft = (await db.query(`select ${schema}.bf_trophy_craft_invaluable($1,$2) value`, [trophyId, craftRequest])).rows[0].value;
    assert.equal(craft.quantity, 2, 'Ten duplicates are consumed while retaining one Standard copy');
    assert.equal(craft.standard_quantity, 1);
    assert.equal(craft.invaluable_quantity, 1);
    const craftReplay = (await db.query(`select ${schema}.bf_trophy_craft_invaluable($1,$2) value`, [trophyId, craftRequest])).rows[0].value;
    assert.equal(craftReplay.already_applied, true, 'Craft retries do not consume inventory twice');
    assert.deepEqual(
      (await db.query(`select quantity,invaluable_quantity from ${schema}.bf_player_trophies where user_id=$1 and trophy_id=$2`, [uid, trophyId])).rows[0],
      { quantity: 2, invaluable_quantity: 1 },
    );
    assert.equal(beforeCraft.quantity, 11);
    await db.query('savepoint insufficient_craft');
    await assert.rejects(
      () => db.query(`select ${schema}.bf_trophy_craft_invaluable($1,$2)`, [trophyId, crypto.randomUUID()]),
      /10 additional standard duplicates are required/,
    );
    await db.query('rollback to savepoint insufficient_craft');
    await db.query('release savepoint insufficient_craft');

    await db.query('reset role');
    assert.equal((await db.query(`select has_function_privilege('anon','${schema}.bf_trophy_craft_invaluable(uuid,uuid)','execute') allowed`)).rows[0].allowed, false);
    assert.equal((await db.query(`select has_function_privilege('anon','${schema}.bf_reward_fusion_rename(uuid,text,uuid)','execute') allowed`)).rows[0].allowed, false);
    console.log('PASS: migration repeatability; consume 10 duplicates while retaining a Standard trophy; rare inventory counts; safe retries; one-time reward-fusion rename; recipe unchanged; ineligible cards and anonymous permissions.');
  } finally {
    await db.query('rollback').catch(() => {});
    await db.end();
  }
}

main().catch(error => {
  console.error(error.code || '', String(error.message).replace(/postgres(?:ql)?:\/\/\S+/g, '[redacted]'));
  if (error.where) console.error(String(error.where).replace(/postgres(?:ql)?:\/\/\S+/g, '[redacted]'));
  process.exitCode = 1;
});
