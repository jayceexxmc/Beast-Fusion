const fs = require('fs'), path = require('path'), crypto = require('crypto'), assert = require('assert/strict');
const root = path.resolve(__dirname, '../../..');
const { Client } = require(path.resolve(root, 'node_modules/.pnpm', fs.readdirSync(root + '/node_modules/.pnpm').find((n) => n.startsWith('pg@')), 'node_modules/pg'));

async function main() {
  const db = new Client({ connectionString: process.env.SUPABASE_DATABASE_URL, ssl: { ca: fs.readFileSync('/tmp/supabase-ca.crt', 'utf8'), rejectUnauthorized: true } });
  const q = (sql, values) => db.query(sql, values);
  const call = async (uid, sql, values = []) => {
    await q('savepoint role_call');
    try {
      await q('set local role authenticated');
      await q("select set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claim.role','authenticated',true)", [uid]);
      const result = await q(sql, values);
      await q('reset role');
      await q('release savepoint role_call');
      return result;
    } catch (error) {
      await q('rollback to savepoint role_call');
      await q('release savepoint role_call');
      throw error;
    }
  };
  const deny = async (fn, text) => {
    await q('savepoint expected_denial');
    try { await fn(); assert.fail('Expected denial: ' + text); }
    catch (error) { assert.match(error.message, text); }
    finally { await q('rollback to savepoint expected_denial'); await q('release savepoint expected_denial'); }
  };
  try {
    await db.connect();
    await q('begin');
    const admin = crypto.randomUUID(), buyer = crypto.randomUUID(), customKey = 'custom_' + crypto.randomUUID().replaceAll('-', '');
    for (const [id, tag] of [[admin, 'crateadmin'], [buyer, 'cratebuyer']]) {
      await q("insert into auth.users(id,aud,role,email,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) values($1,'authenticated','authenticated',$2,now(),'{}','{}')", [id, tag + id + '@example.test']);
    }
    await q('insert into public.bf_admin_users(user_id) values($1)', [admin]);
    const initial = (await call(admin, 'select public.bf_admin_crate_catalog() x')).rows[0].x.crates;
    assert(initial.length >= 8, 'all existing crates remain in the admin catalog');
    const wild = initial.find((c) => c.key === 'wild');
    const fusion = initial.find((c) => c.key === 'fusion');
    const epic = initial.find((c) => c.key === 'enchanted');
    const mythic = initial.find((c) => c.key === 'mythic');
    const mythicPlus = initial.find((c) => c.key === 'mythic_plus');
    assert.equal(wild.offer.cost, 100);
    assert.equal(wild.offer.card_count, 3);
    assert.equal(wild.duplicate_chance, 30);
    assert.equal(fusion.offer.card_count, 5);
    assert.equal(fusion.guaranteed_duplicate_cards, 5);
    assert.equal(fusion.guaranteed_new_cards, 0);
    assert.equal(epic.duplicate_chance, 20);
    assert.equal(mythic.duplicate_chance, 10);
    assert.equal(mythicPlus.offer.reward_only, true);
    assert.equal(mythicPlus.offer.available, false);
    const publicOdds = (await call(buyer, 'select public.bf_reward_odds() x')).rows[0].x;
    const publishedWild = publicOdds.crates.find((c) => c.key === 'wild');
    assert.equal(publishedWild.card_count, 3, 'the odds guide reads the same catalog configuration as crate purchases');
    assert.equal(publishedWild.food_min, 1);
    assert.equal(publishedWild.food_max, 10);

    await deny(() => call(buyer, 'select public.bf_admin_crate_catalog()'), /Administrator/i);
    await deny(() => call(buyer, 'select public.bf_admin_save_crate($1)', [JSON.stringify({})]), /Administrator/i);
    await deny(() => call(buyer, "insert into public.bf_crate_types(key,name,cost_multiplier,fixed_cost) values('spoof','Spoof',1,1)"), /permission denied/i);
    await deny(() => call(buyer, "select public.bf_crate_config('wild')"), /permission denied/i);

    const custom = {
      key: customKey, name: 'Test crate ' + customKey.slice(-6), element: 'Water', cost: 10, card_count: 1,
      guaranteed_new_cards: 1, guaranteed_duplicate_cards: 0, duplicate_chance: 0, bonus_copy_chance: 0,
      rarity_weights: null, food_min: 4, food_max: 4, fusion_cell_chance: 100, coins_min: 7, coins_max: 7,
      image_path: null, enabled: true,
    };
    let adminResult = (await call(admin, 'select public.bf_admin_save_crate($1) x', [JSON.stringify(custom)])).rows[0].x;
    let saved = adminResult.crates.find((c) => c.key === customKey);
    assert(saved, 'admin create persists a server-generated catalog entry');
    assert.equal(saved.offer.name, custom.name);
    assert.equal(saved.offer.cost, 10);
    assert.equal(saved.offer.card_count, 1);
    assert.equal(saved.offer.guaranteed_new_cards, 1);
    assert.equal(saved.offer.fusion_cell_chance, 100);
    const publicState = (await call(buyer, 'select public.bf_economy_state() x')).rows[0].x;
    const playerOffer = publicState.crates.find((c) => c.key === customKey);
    assert.equal(playerOffer.name, custom.name);
    assert.equal(playerOffer.cost, 10);
    assert.equal(playerOffer.food_min, 4);
    const artPath = (await q("select name from storage.objects where bucket_id='catalog-art' and name like 'catalog/%' and metadata->>'mimetype' in ('image/png','image/jpeg','image/webp') and (metadata->>'size')::bigint between 1 and 8388608 order by name limit 1")).rows[0]?.name ?? null;
    const updated = { ...custom, name: custom.name + ' Updated', cost: 12, image_path: artPath };
    adminResult = (await call(admin, 'select public.bf_admin_save_crate($1) x', [JSON.stringify(updated)])).rows[0].x;
    saved = adminResult.crates.find((c) => c.key === customKey);
    assert.equal(saved.offer.name, updated.name, 'editing a crate updates the shared name');
    assert.equal(saved.offer.cost, 12, 'editing a crate updates its price');
    assert.equal(saved.image_path, artPath, 'shared crate artwork references a validated catalog-art object');
    await deny(() => call(admin, 'select public.bf_admin_save_crate($1)', [JSON.stringify({ ...updated, name: wild.name.toUpperCase() })]), /already uses this name/i);
    await deny(() => call(admin, 'select public.bf_admin_save_crate($1)', [JSON.stringify({ ...updated, rarity_weights: [8000, 500, 500, 500, 400, 100] })]), /Rarity weights must total/i);

    await q('insert into public.bf_wallets(user_id,balance) values($1,100) on conflict(user_id) do update set balance=excluded.balance', [buyer]);
    await q('insert into public.bf_care_wallets(user_id) values($1) on conflict(user_id) do nothing', [buyer]);
    const startingCare = (await q('select food,fusion_cells from public.bf_care_wallets where user_id=$1', [buyer])).rows[0];
    const requestId = crypto.randomUUID();
    let purchase = (await call(buyer, 'select public.bf_buy_crates($1,1,$2) x', [requestId, customKey])).rows[0].x;
    assert.equal(purchase.opening.crate_key, customKey);
    assert.equal(purchase.opening.crate_name, updated.name);
    assert.equal(purchase.opening.crate_image_path, artPath);
    assert.equal(purchase.opening.food, 4);
    assert.equal(purchase.opening.fusion_cells, 1);
    assert.equal(purchase.opening.bonus_coins, 7);
    assert.equal(purchase.opening.cards.length, 1);
    let balances = (await q('select w.balance,c.food,c.fusion_cells from public.bf_wallets w join public.bf_care_wallets c using(user_id) where w.user_id=$1', [buyer])).rows[0];
    assert.equal(Number(balances.balance), 95, 'crate price is charged once and coin rewards are credited');
    assert.equal(balances.food, startingCare.food + 4, 'configured crate food is added to the existing care balance');
    assert.equal(balances.fusion_cells, startingCare.fusion_cells + 1, 'configured Fusion Cell rewards are added to the existing balance');
    const replay = (await call(buyer, 'select public.bf_buy_crates($1,1,$2) x', [requestId, customKey])).rows[0].x;
    assert.equal(replay.opening.id, purchase.opening.id);
    const afterReplay = (await q('select balance from public.bf_wallets where user_id=$1', [buyer])).rows[0];
    assert.equal(Number(afterReplay.balance), 95, 'retrying an idempotent purchase never duplicates bonus coins');

    await call(admin, 'select public.bf_admin_save_crate($1)', [JSON.stringify({ ...updated, name: updated.name + ' Later' })]);
    const historic = (await call(buyer, 'select public.bf_economy_state() x')).rows[0].x.openings.find((o) => o.id === purchase.opening.id);
    assert.equal(historic.crate_name, updated.name, 'later catalog edits do not rename earlier opening receipts');
    assert.equal(historic.crate_image_path, artPath, 'earlier opening receipts retain their artwork reference');

    await call(admin, 'select public.bf_admin_crate_archive($1,false)', [customKey]);
    const archived = (await call(admin, 'select public.bf_admin_crate_catalog() x')).rows[0].x.crates.find((c) => c.key === customKey);
    assert.equal(archived.enabled, false);
    assert.equal(archived.offer.available, false);
    await call(admin, 'select public.bf_admin_crate_archive($1,true)', [customKey]);
    const access = (await call(buyer, "select has_function_privilege('authenticated','public.bf_admin_crate_catalog()','execute') a,has_function_privilege('authenticated','public.bf_admin_save_crate(jsonb)','execute') b,has_table_privilege('authenticated','public.bf_crate_types','insert') c")).rows[0];
    assert(access.a && access.b && !access.c, 'admin CRUD is via checked RPCs, never client table writes');
    console.log('PASS crate editor admin access; legacy odds and Fusion Crate guarantees; reward-only Mythic+ behavior; create/update validation; rarity totals; shared art and immutable name/art receipt snapshots; purchase rewards and currency; archival; exactly-once purchase retry.');
  } finally {
    await q('rollback').catch(() => {});
    await db.end();
  }
}
main().catch((error) => { console.error(error.stack || error); process.exitCode = 1; });
