// Browser layout smoke check using a short-lived isolated Supabase auth user.
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { createClient } = require('../node_modules/@supabase/supabase-js');
const { browserTab, sleep } = require('./browser-test-tools.cjs');

async function main() {
  const admin = createClient(process.env.VITE_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
  let userId, browser, socket, browserContextId, command;
  try {
    const tag = crypto.randomBytes(6).toString('hex');
    const email = `doku-layout-${tag}@example.test`;
    const password = crypto.randomBytes(24).toString('base64url');
    const created = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { username: `DokuLayout${tag}` } });
    if (created.error) throw created.error;
    userId = created.data.user.id;
    const auth = createClient(process.env.VITE_SUPABASE_URL, process.env.VITE_SUPABASE_ANON_KEY, { auth: { persistSession: false } });
    const signedIn = await auth.auth.signInWithPassword({ email, password });
    if (signedIn.error) throw signedIn.error;
    const initialized = await auth.rpc('initialize_profile');
    if (initialized.error) throw initialized.error;

    const port = Number(process.env.BROWSER_CDP_PORT || 9235);
    const meta = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
    socket = new WebSocket(meta.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
    let seq = 0;
    const pending = new Map();
    socket.onmessage = (event) => {
      const message = JSON.parse(event.data);
      if (!message.id || !pending.has(message.id)) return;
      const callbacks = pending.get(message.id);
      pending.delete(message.id);
      message.error ? callbacks.reject(new Error(message.error.message)) : callbacks.resolve(message.result);
    };
    command = (method, params = {}) => new Promise((resolve, reject) => {
      const id = ++seq;
      pending.set(id, { resolve, reject });
      socket.send(JSON.stringify({ id, method, params }));
    });
    browserContextId = (await command('Target.createBrowserContext')).browserContextId;
    browser = await browserTab((await command('Target.createTarget', { url: 'about:blank', browserContextId })).targetId, port);
    await browser.navigate('/minigames/beastdoku');
    await browser.wait("!!document.querySelector('[data-testid=input-email]')");
    await browser.fill('[data-testid=input-email]', email);
    await browser.fill('[data-testid=input-password]', password);
    await browser.click('[data-testid=button-auth-submit]');
    await browser.wait("!!document.querySelector('[data-testid=button-beastdoku-new]')", 45_000);
    await browser.click('[data-testid=button-beastdoku-new]');
    await browser.wait('document.querySelectorAll("[data-testid^=beastdoku-cell-]").length === 81', 45_000);
    assert.equal(await browser.evaluate("!!document.querySelector('.toast')"), false, 'Starting a puzzle should not leave a toast over the playable grid');
    await require('./test-beastdoku-hints.cjs')(browser);

    for (const [width, height] of [[320, 740], [390, 844], [1440, 900]]) {
      await browser.cmd('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 700 });
      await sleep(250);
      const layout = await browser.evaluate(`(() => {
        const grid = document.querySelector('[role=grid]');
        const rect = grid.getBoundingClientRect();
        const style = getComputedStyle(grid);
        const ancestors = ['.bdk-layout','.gsf-slot','.gsf-shell','.gsf-frame','.gsf-content','.bdk-board-wrap','.bdk-grid']
          .map(selector => { const element=document.querySelector(selector); const r=element?.getBoundingClientRect(); return {selector,box:r&&[r.x,r.y,r.width,r.height],display:element&&getComputedStyle(element).display}; });
        const box=e=>{const r=e?.getBoundingClientRect();return r&&{left:r.left,top:r.top,right:r.right,bottom:r.bottom}};
        const controls=[
          ['grid',box(grid)],['number pad',box(document.querySelector('.bdk-pad'))],
          ['hint',box(document.querySelector('[data-testid=button-beastdoku-hint]'))],
          ['progress bar',box(document.querySelector('.bdk-progress .bdk-bar'))],
          ['submit',box(document.querySelector('[data-testid=button-beastdoku-complete]'))],
        ].filter(([,r])=>r);
        const overlaps=[];
        for(let i=0;i<controls.length;i++)for(let j=i+1;j<controls.length;j++){
          const [a,x]=controls[i],[b,y]=controls[j];
          if(x.left+1<y.right&&y.left+1<x.right&&x.top+1<y.bottom&&y.top+1<x.bottom)overlaps.push(a+' overlaps '+b);
        }
        return { ancestors, controls, overlaps, navDisplay:getComputedStyle(document.querySelector('.mobile-nav')).display,
          cells: grid.querySelectorAll('[role=gridcell]').length, x: rect.x, y: rect.y, right: rect.right, gridWidth: rect.width, gridHeight: rect.height,
          bottom: rect.bottom, viewport: [innerWidth, innerHeight], scrollWidth: document.documentElement.scrollWidth,
          display: style.display, visibility: style.visibility, opacity: style.opacity };
      })()`);
      assert.equal(layout.cells, 81);
      assert.equal(layout.display, 'grid');
      assert.notEqual(layout.visibility, 'hidden');
      assert.ok(Number(layout.opacity) > 0);
      assert.ok(layout.gridWidth >= 280, `Grid is too narrow to see at ${width}px: ${layout.gridWidth}px`);
      assert.ok(layout.gridHeight >= 280 && Math.abs(layout.gridHeight - layout.gridWidth) <= 1, `Grid is too short or distorted at ${width}px`);
      assert.ok(layout.x >= 0 && layout.right <= width + 1, `Grid is horizontally clipped at ${width}px`);
      assert.ok(layout.y < height && layout.bottom > 0, `Grid is outside the viewport at ${width}px`);
      assert.deepEqual(layout.overlaps, [], `Beastdoku grid, number pad, hint and submit controls must not overlap at ${width}px`);
      await require('./test-beastdoku-hints.cjs').checkNoteSizing(browser, 9);
      const notedGrid = await browser.evaluate(`(()=>{const r=document.querySelector('.bdk-grid').getBoundingClientRect();return {width:r.width,height:r.height}})()`);
      assert.ok(Math.abs(notedGrid.width - notedGrid.height) <= 1, `9×9 board must remain square with pencil notes at ${width}px: ${JSON.stringify(notedGrid)}`);
      if (width < 700) {
        assert.equal(layout.navDisplay, 'none', 'The fixed mobile tab should not cover an active Beastdoku puzzle');
        await browser.evaluate("document.querySelector('[data-testid=button-beastdoku-complete]')?.scrollIntoView({block:'end'})");
        await sleep(250);
        const submit = await browser.evaluate(`(()=>{
          const r=document.querySelector('[data-testid=button-beastdoku-complete]').getBoundingClientRect();
          return {top:r.top,bottom:r.bottom,height:innerHeight};
        })()`);
        assert.ok(submit.top >= 0 && submit.bottom <= submit.height + 1, `Beastdoku submit button must scroll fully into view on mobile: ${JSON.stringify(submit)}`);
      }
      console.log(`Visible Beastdoku grid ${width}×${height}: ${JSON.stringify(layout)}`);
      await browser.evaluate("document.querySelector('.bdk-grid').scrollIntoView({block:'start'})");
      await sleep(200);
      require('node:fs').writeFileSync(`/tmp/beastdoku-grid-${width}.png`,
        Buffer.from((await browser.cmd('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
    }
    await browser.evaluate(`(async()=>{
      const {beastdokuStart,beastdokuState}=await import('/src/lib/beastdoku-db.ts');
      const current=await beastdokuState();
      await beastdokuStart('easiest',crypto.randomUUID(),current.puzzle.id);
    })()`);
    await browser.navigate('/minigames/beastdoku');
    await browser.wait("document.querySelectorAll('.bdk-cell').length===36");
    const empty = await browser.evaluate("[...document.querySelectorAll('.bdk-cell')].find(e=>!e.textContent).dataset.testid");
    await browser.evaluate(`document.querySelector('[data-testid="${empty}"]').scrollIntoView({block:'center'})`);
    await browser.click(`[data-testid="${empty}"]`);
    await browser.evaluate("document.querySelector('[data-testid=button-beastdoku-notes]').scrollIntoView({block:'center'})");
    await browser.click('[data-testid=button-beastdoku-notes]');
    for (let n = 1; n <= 6; n++) await browser.click(`[data-testid=beastdoku-number-${n}]`);
    for (const width of [320, 390, 1400]) {
      await browser.cmd('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 700 });
      await require('./test-beastdoku-hints.cjs').checkNoteSizing(browser, 12);
      const notedGrid = await browser.evaluate(`(()=>{const r=document.querySelector('.bdk-grid').getBoundingClientRect();return {width:r.width,height:r.height}})()`);
      assert.ok(Math.abs(notedGrid.width - notedGrid.height) <= 1, `6×6 board must remain square with all six notes at ${width}px: ${JSON.stringify(notedGrid)}`);
      if (width === 390) {
        await browser.evaluate("document.querySelector('.bdk-grid').scrollIntoView({block:'start'})");
        await sleep(200);
        require('node:fs').writeFileSync('/tmp/beastdoku-notes-6.png', Buffer.from((await browser.cmd('Page.captureScreenshot', { format:'png' })).data,'base64'));
      }
    }
    console.log('PASS larger, bolder 9×9 and 6×6 notes fit their cells at phone and desktop widths.');
  } finally {
    browser?.close();
    if (socket && browserContextId) {
      try { await command('Target.disposeBrowserContext', { browserContextId }); } catch {}
    }
    socket?.close();
    if (userId) await admin.auth.admin.deleteUser(userId);
  }
}
main().catch((error) => { console.error(error.message); process.exitCode = 1; });
