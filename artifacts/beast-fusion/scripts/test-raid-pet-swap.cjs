const assert = require('node:assert/strict');
const fs = require('node:fs');
const { browserTab } = require('./browser-test-tools.cjs');
const port = Number(process.env.BROWSER_PORT || 9235);
(async () => {
  let browser, target;
  try {
    target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json();
    browser = await browserTab(target.id, port);
    await browser.navigate('/login');
    await browser.wait("!!document.querySelector('#root input[type=password]')");
    await browser.evaluate(`(async () => {
      const React = (await import('/node_modules/.vite/deps/react.js')).default;
      const dom = await import('/node_modules/.vite/deps/react-dom_client.js');
      const { createRoot } = dom.default ?? dom;
      const { requireDb } = await import('/src/lib/beast-db.ts');
      const { RaidPage } = await import('/src/pages/raid.tsx');
      const eventId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
      const pets = [
        { id: '11111111-1111-4111-8111-111111111111', name: 'River Otter', category: 'Animal', level: 8, elements: ['Water'], rate: 8, image_path: null },
        { id: '22222222-2222-4222-8222-222222222222', name: 'Cloud Griffin', category: 'Fusion', level: 12, elements: ['Air','Earth'], rate: 24, image_path: null },
      ];
      const me = { user_id: '33333333-3333-4333-8333-333333333333', username: 'Raid Explorer', joined_at: new Date(Date.now()-3600000).toISOString(), pet: pets[0], damage: 321, qualified: true, rank: 1 };
      const state = {
        event: { id: eventId, starts_at: new Date(Date.now()-3600000).toISOString(), ends_at: new Date(Date.now()+86400000).toISOString(),
          status: 'published', boss: { name: 'Mountain Guardian', identity: 'boss', image_path: null },
          prize: { id: 'prize', label: 'Guardian Variant', parent_identity: 'animal:test', parent_name: 'Guardian', image_path: null },
          boosted_element: 'Air', total_damage: 321, last_tick_at: new Date().toISOString(), settled_at: null, syncing: false },
        upcoming: null, server_time: new Date().toISOString(), next_tick_at: new Date(Date.now()+1800000).toISOString(),
        pets, participants: [me], total_participants: 1, page: 0, page_size: 20, top: [me], me,
      };
      window.raidQa = { state, original: structuredClone(state), calls: [], notifications: [], errors: [], fail: false, refreshes: 0, mounts: 0, eventId, pets };
      window.addEventListener('error', e => raidQa.errors.push(e.message));
      window.addEventListener('unhandledrejection', e => raidQa.errors.push(String(e.reason)));
      requireDb().rpc = async (name, args) => {
        if (name === 'bf_raid_state') return { data: structuredClone(raidQa.state), error: null };
        if (name !== 'bf_raid_assign') throw new Error('Unexpected fixture RPC: ' + name);
        raidQa.calls.push(structuredClone(args));
        if (raidQa.fail) return { data: null, error: { message: 'Fixture temporary failure' } };
        if (args.p_event !== eventId || !raidQa.state.pets.some(p => p.id === args.p_card)) throw new Error('Invalid raid assignment');
        raidQa.state.me.pet = structuredClone(raidQa.pets.find(p => p.id === args.p_card));
        return { data: { ok: true }, error: null };
      };
      const host = document.createElement('main');
      host.style.cssText = 'max-width:1100px;margin:auto;padding:12px';
      document.body.replaceChildren(host);
      const root = createRoot(host);
      raidQa.draw = (path = '/raid?event=' + eventId) => {
        history.replaceState(null, '', path);
        window.dispatchEvent(new PopStateEvent('popstate'));
        root.render(React.createElement(RaidPage, { key: ++raidQa.mounts, refresh: () => raidQa.refreshes++,
          notify: (message, tone) => raidQa.notifications.push({ message, tone }) }));
      };
      raidQa.draw();
    })()`);
    await browser.wait("!!document.querySelector('[data-testid=button-raid-swap-pet]')");
    await browser.click('[data-testid=button-raid-swap-pet]');
    assert(await browser.evaluate("document.activeElement?.dataset.testid === 'section-raid-picker'"));
    assert(await browser.evaluate("document.querySelector('[data-testid=\"button-raid-pet-11111111-1111-4111-8111-111111111111\"]').disabled"));
    await browser.click('[data-testid="button-raid-pet-22222222-2222-4222-8222-222222222222"]');
    await browser.wait("document.querySelector('[data-testid=button-raid-assign]')?.textContent.includes('Switch to Cloud Griffin')");
    await browser.click('[data-testid=button-raid-assign]');
    await browser.wait("document.querySelector('[data-testid=row-raid-me]')?.textContent.includes('Cloud Griffin') && !document.querySelector('[data-testid=button-raid-assign]')");
    assert.equal(await browser.evaluate('raidQa.state.me.damage'), 321);
    assert.equal(await browser.evaluate('raidQa.state.me.qualified'), true);
    const call = await browser.evaluate('raidQa.calls[0]');
    assert.equal(call.p_card, '22222222-2222-4222-8222-222222222222');
    assert.match(call.p_request, /^[0-9a-f-]{36}$/);
    assert.equal(await browser.evaluate('raidQa.refreshes'), 1);
    for (const width of [390, 1280]) {
      await browser.cmd('Emulation.setDeviceMetricsOverride', { width, height: 844, deviceScaleFactor: 1, mobile: width < 600 });
      await browser.evaluate("document.querySelector('[data-testid=section-raid-me]').scrollIntoView({block:'start'});new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))");
      assert(await browser.evaluate('document.documentElement.scrollWidth <= innerWidth + 1'));
      fs.mkdirSync('generated-artifacts/raid-pet-swap', { recursive: true });
      const image = await browser.cmd('Page.captureScreenshot', { format: 'jpeg', quality: 85 });
      fs.writeFileSync(`generated-artifacts/raid-pet-swap/${width}.jpg`, Buffer.from(image.data, 'base64'));
    }
    await browser.evaluate('raidQa.draw()');
    await browser.wait("document.querySelector('[data-testid=row-raid-me]')?.textContent.includes('Cloud Griffin')");
    await browser.evaluate('raidQa.fail = true');
    await browser.click('[data-testid="button-raid-pet-11111111-1111-4111-8111-111111111111"]');
    await browser.click('[data-testid=button-raid-assign]');
    await browser.wait("document.querySelector('[role=alert]')?.textContent.includes('Fixture temporary failure')");
    await browser.evaluate('raidQa.fail = false');
    await browser.click('[data-testid=button-raid-assign]');
    await browser.wait("document.querySelector('[data-testid=row-raid-me]')?.textContent.includes('River Otter')");
    assert(await browser.evaluate('raidQa.calls[1].p_request === raidQa.calls[2].p_request'), 'Retry preserves idempotency key');
    await browser.evaluate("raidQa.draw('/raid')");
    await browser.wait("!!document.querySelector('[data-testid=section-raid-picker]')");
    await browser.evaluate("raidQa.state.pets = [raidQa.pets[0]];raidQa.draw()");
    await browser.wait("document.querySelector('[data-testid=section-raid-picker]')?.textContent.includes('Raise another')");
    assert.equal(await browser.evaluate("document.querySelectorAll('[data-testid^=button-raid-pet-]:not(:disabled)').length"), 0);
    await browser.evaluate("raidQa.state = structuredClone(raidQa.original);raidQa.state.me = null;raidQa.draw()");
    await browser.wait("document.querySelector('[data-testid=section-raid-picker]')?.textContent.includes('Choose a pet')");
    assert.equal(await browser.evaluate("!!document.querySelector('[data-testid=button-raid-swap-pet]')"), false);
    for (const phase of ['settled', 'closed', 'upcoming', 'mismatched-link']) {
      await browser.evaluate(`raidQa.state = structuredClone(raidQa.original);
        if ('${phase}' === 'settled') { raidQa.state.event.status = 'settled';raidQa.state.me = null; }
        if ('${phase}' === 'closed') raidQa.state.event.ends_at = new Date(Date.now()-60000).toISOString();
        if ('${phase}' === 'upcoming') raidQa.state.event.starts_at = new Date(Date.now()+3600000).toISOString();
        raidQa.draw('${phase === 'mismatched-link' ? '/raid?event=bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' : '/raid'}');`);
      await browser.wait("!!document.querySelector('[data-testid=section-raid-me]')");
      assert.equal(await browser.evaluate("!!document.querySelector('[data-testid=section-raid-picker], [data-testid=button-raid-swap-pet]')"), false, phase);
    }
    assert.deepEqual(await browser.evaluate('raidQa.errors'), []);
    console.log('PASS: live direct-link and current raids allow swaps; active pet/confirmation/refresh, damage and qualification preserved in the UI contract, reload, retry key, first enrollment, only-current-pet state, closed/upcoming/settled/mismatched routes, mobile and desktop.');
  } finally {
    browser?.close();
    if (target) await fetch(`http://127.0.0.1:${port}/json/close/${target.id}`).catch(() => {});
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
