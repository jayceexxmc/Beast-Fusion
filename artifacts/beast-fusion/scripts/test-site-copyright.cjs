// Disposable signed-in player; does not change shared settings or grant rewards.
const fs = require('node:fs');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { createClient } = require('../node_modules/@supabase/supabase-js');
const { browserTab } = require('./browser-test-tools.cjs');
const options = { auth: { persistSession: false } };
const admin = createClient(process.env.VITE_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, options);
let uid, target, browser;
async function run() {
  const email = `footer-${crypto.randomBytes(8).toString('hex')}@example.test`;
  const password = crypto.randomBytes(24).toString('base64url');
  const created = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { username: 'FooterQA' + crypto.randomBytes(3).toString('hex') } });
  if (created.error) throw created.error;
  uid = created.data.user.id;
  const player = createClient(process.env.VITE_SUPABASE_URL, process.env.VITE_SUPABASE_ANON_KEY, options);
  const login = await player.auth.signInWithPassword({ email, password });
  if (login.error) throw login.error;
  const init = await player.rpc('initialize_profile');
  if (init.error) throw init.error;
  target = await (await fetch('http://127.0.0.1:9235/json/new?about:blank', { method: 'PUT' })).json();
  browser = await browserTab(target.id, 9235);
  await browser.cmd('Storage.clearDataForOrigin', { origin: 'http://127.0.0.1', storageTypes: 'all' });
  await browser.navigate('/login');
  await browser.wait('!!document.querySelector("[data-testid=input-email]")');
  await browser.fill('[data-testid=input-email]', email);
  await browser.fill('[data-testid=input-password]', password);
  await browser.click('[data-testid=button-auth-submit]');
  await browser.wait('!!document.querySelector("[data-testid=site-copyright]")');
  await browser.navigate('/announcements');
  await browser.wait('!!document.querySelector("[data-testid=site-copyright]")');
  // The shell footer mounts before asynchronous posts expand the page above it.
  await browser.sleep(1500);
  await browser.evaluate('document.fonts.ready.then(()=>true)');
  fs.mkdirSync('generated-artifacts/copyright-qa', { recursive: true });
  for (const [width, height] of [[390, 844], [1440, 1000]]) {
    await browser.cmd('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 700 });
    for (const theme of ['light', 'dark']) {
      await browser.evaluate(`document.documentElement.dataset.theme='${theme}';document.querySelector('[data-testid=site-copyright]').scrollIntoView({block:'center',behavior:'instant'})`);
      await browser.sleep(400);
      const result = await browser.evaluate(`(()=>{
        const e=document.querySelector('[data-testid=site-copyright]'),r=e.getBoundingClientRect(),nav=document.querySelector('.mobile-nav'),n=nav.getBoundingClientRect();
        return {text:e.textContent,left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:innerWidth,
          visibleBottom:getComputedStyle(nav).display==='none'?innerHeight:n.top,updates:!!document.querySelector('[data-testid=link-site-updates]')};
      })()`);
      assert(result.text.includes('Original copyrightable content © 2026 Joel Crespo.'));
      assert(!result.text.includes('All rights reserved'));
      assert(result.text.includes('Beast Fusion · Crespo Family Games'));
      assert(result.text.includes('Third-party content remains subject to its respective licenses.'));
      const shot = await browser.cmd('Page.captureScreenshot', { format: 'jpeg', quality: 80 });
      fs.writeFileSync(`generated-artifacts/copyright-qa/footer-${width}-${theme}.jpg`, Buffer.from(shot.data, 'base64'));
      assert(result.left >= 0 && result.right <= result.width, 'Footer fits viewport');
      assert(result.top >= 0 && result.bottom <= result.visibleBottom + 2, 'Footer fully visible above navigation: ' + JSON.stringify(result));
      assert(result.updates, 'Update link preserved');
    }
  }
  console.log('Copyright footer passed: exact notice, update link, phone/desktop widths, light/dark themes, and no mobile navigation obstruction.');
}
run().catch(error => { console.error(error.message); process.exitCode = 1; }).finally(async () => {
  browser?.close();
  if (target) await fetch('http://127.0.0.1:9235/json/close/' + target.id);
  if (uid) {
    const deleted = await admin.auth.admin.deleteUser(uid);
    if (deleted.error) { console.error('Disposable player cleanup failed'); process.exitCode = 1; }
  }
});
