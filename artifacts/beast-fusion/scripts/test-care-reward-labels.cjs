// Live Care state and private account fixtures; no shared economy settings changed.
const assert = require('node:assert/strict'), crypto = require('node:crypto'), fs = require('node:fs');
const { createClient } = require('../node_modules/@supabase/supabase-js');
const { browserTab, sleep } = require('./browser-test-tools.cjs');
const opts = { auth: { persistSession: false } };
const admin = createClient(process.env.VITE_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, opts);
let uid, browser, target;
async function check() {
  await browser.evaluate("document.querySelectorAll('.page-wrap.care details').forEach(e=>e.open=true)");
  const rewards = await browser.evaluate("[...document.querySelectorAll('[data-care-reward-info]')].map(e=>e.textContent)");
  assert(rewards.length >= 6, 'Feed, exploration, sparring, cleaning, breeding and levels all list possible rewards');
  assert(rewards.every(text => !/[%\d×+]|odds|chance/i.test(text)), 'Reward previews must contain names only');
  const copy = await browser.evaluate("document.querySelector('.page-wrap.care').innerText");
  assert(!/%|reward odds|card odds/i.test(copy), 'No reward percentages or odds headings remain');
  assert.equal(await browser.evaluate("document.querySelectorAll('.page-wrap.care a[href=\"/odds\"]').length"), 0);
  assert(copy.includes('Coins') && copy.includes('Animal cards') && copy.includes('Food') && copy.includes('Account XP') && copy.includes('Pet XP'));
}
async function run() {
  try {
    const email = `care-copy-${crypto.randomBytes(8).toString('hex')}@example.test`, password = crypto.randomBytes(24).toString('base64url');
    const created = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { username: 'CareCopy' + crypto.randomBytes(3).toString('hex') } });
    if (created.error) throw created.error; uid = created.data.user.id;
    const player = createClient(process.env.VITE_SUPABASE_URL, process.env.VITE_SUPABASE_ANON_KEY, opts);
    const login = await player.auth.signInWithPassword({ email, password }); if (login.error) throw login.error;
    const init = await player.rpc('initialize_profile'); if (init.error) throw init.error;
    const cards = await player.from('cards').select('id').eq('owner_id', uid).eq('category', 'Animal').limit(1);
    if (cards.error) throw cards.error;
    const selected = await player.rpc('bf_care_action', { p_action: 'select', p_payload: { card_id: cards.data[0].id, request_id: crypto.randomUUID() } });
    if (selected.error) throw selected.error;
    target = await (await fetch('http://127.0.0.1:9235/json/new?about:blank', { method: 'PUT' })).json();
    browser = await browserTab(target.id, 9235);
    await browser.cmd('Storage.clearDataForOrigin', { origin: 'http://127.0.0.1', storageTypes: 'all' });
    await browser.navigate('/login'); await browser.wait("!!document.querySelector('[data-testid=input-email]')");
    await browser.fill('[data-testid=input-email]', email); await browser.fill('[data-testid=input-password]', password);
    await browser.click('[data-testid=button-auth-submit]'); await browser.wait("!!document.querySelector('[data-testid=link-mobile-care-den]')");
    await browser.navigate('/minigames/care'); await browser.wait("!!document.querySelector('[data-testid=button-clean]')");
    await check();
    await browser.click('[data-testid=button-prepare-breed]');
    await browser.wait("!!document.querySelector('[data-testid=text-breeding-summary]')");
    await check();
    const quote = await browser.evaluate("document.querySelector('[data-testid=text-breeding-summary]').innerText");
    assert(/\d+ food required/.test(quote), 'Quoted costs remain visible');
    await browser.click('[data-testid=button-start-explore]');
    await browser.wait("!!document.querySelector('[data-testid=button-finish-explore]')");
    await check();
    await browser.navigate('/minigames/care');
    await browser.wait("!!document.querySelector('[data-testid=button-finish-explore]')");
    await check();
    for (const [width, height] of [[390, 844], [1440, 1000]]) {
      await browser.cmd('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 700 });
      await check();
      const fits = await browser.evaluate("[...document.querySelectorAll('[data-care-reward-info]')].every(e=>e.getBoundingClientRect().left>=0&&e.getBoundingClientRect().right<=innerWidth)");
      assert(fits, 'Reward lists fit viewport');
    }
    await browser.cmd('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    await browser.evaluate("document.querySelector('[data-testid=panel-cleaning]').scrollIntoView({block:'center',behavior:'instant'})");
    await sleep(400);
    const image = await browser.cmd('Page.captureScreenshot', { format: 'jpeg', quality: 80 });
    fs.mkdirSync('generated-artifacts/care-reward-qa', { recursive: true });
    fs.writeFileSync('generated-artifacts/care-reward-qa/possible-rewards.jpg', Buffer.from(image.data, 'base64'));
    console.log('Care reward previews passed: names only for all six activities, no percentages/amounts or odds links, pending breeding costs retained, phone/desktop bounds verified.');
  } finally {
    browser?.close();
    if (target) await fetch(`http://127.0.0.1:9235/json/close/${target.id}`).catch(() => {});
    if (uid) { const result = await admin.auth.admin.deleteUser(uid); if (result.error) throw result.error; }
  }
}
run().catch(error => { console.error(error.message); process.exitCode = 1; });
