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
      const { BestiaryPage } = await import('/src/pages/bestiary.tsx');
      const { SpecimenCard } = await import('/src/components/specimen-card.tsx');
      const image = 'data:image/svg+xml;base64,' + btoa('<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240"><rect width="240" height="240" fill="#345f4b"/><path d="M20 190L85 65l60 100 30-50 45 75" fill="#cad798"/><circle cx="190" cy="45" r="20" fill="#efd983"/></svg>');
      const make = (id, name, rarity, category = 'Animal') => ({ id, identity: 'animal:' + id, name, category, element: 'Earth', power: 8,
        rarity, shared_image_path: id + '.jpg', recipe: null, mythical_founder_username: null });
      const entries = [make('short','Carnotaurus','mythical'), make('long','Caterpillar','mythical'),
        make('common','Field Mouse','common'), make('fusion','A Very Long Mythical Fusion Name','mythical','Fusion')];
      entries[3].recipe = { ingredients: [{ identity: 'a', name: 'Mountain Tortoise' }, { identity: 'b', name: 'Water Dragon' }, { identity: 'c', name: 'Golden Eagle' }] };
      entries[3].fusion_founder_username = 'First Explorer';
      entries[3].fusion_discovered_at = '2026-10-01T12:00:00Z';
      window.bestiaryQa = { errors: [] };
      window.addEventListener('error', event => bestiaryQa.errors.push(event.message));
      window.addEventListener('unhandledrejection', event => bestiaryQa.errors.push(String(event.reason)));
      requireDb().rpc = async name => {
        if (name === 'bf_bestiary') return { data: { entries, total: entries.length, kind: 'animal' }, error: null };
        if (name === 'bf_commons_art_credits') return { data: { 'animal:long': {
          artist: 'Wildlife Photographer', license_name: 'Creative Commons Attribution-ShareAlike 4.0',
          source_provider: 'commons', source_page_url: 'https://example.test/photograph', license_url: 'https://example.test/license',
        } }, error: null };
        throw new Error('Unexpected fixture RPC: ' + name);
      };
      requireDb().storage.from = () => ({ createSignedUrl: async () => ({ data: { signedUrl: image }, error: null }) });
      const host = document.createElement('main');
      host.style.cssText = 'max-width:1100px;margin:auto';
      document.body.replaceChildren(host);
      const root = createRoot(host);
      root.render(React.createElement(React.Fragment, null,
        React.createElement(BestiaryPage, { cards: [] }),
        React.createElement('section', { id: 'outside-bestiary' }, React.createElement('h2', null, 'Shared card regression'),
          React.createElement('div', { className: 'card-grid' },
            React.createElement(SpecimenCard, { item: entries[0], testId: 'outside-short' }),
            React.createElement(SpecimenCard, { item: entries[1], credits: 'A longer shared card caption '.repeat(12), testId: 'outside-long' })))));
    })()`);
    await browser.wait("document.querySelectorAll('.bestiary-page .specimen').length === 4 && !!document.querySelector('[data-testid=text-art-credit-long]') && document.querySelector('[data-testid=img-art-short]')?.naturalWidth > 0");
    fs.mkdirSync('generated-artifacts/bestiary-footers', { recursive: true });
    for (const theme of ['dark', 'light']) for (const width of [390, 1280]) {
      await browser.cmd('Emulation.setDeviceMetricsOverride', { width, height: 960, deviceScaleFactor: 1, mobile: width < 600 });
      await browser.evaluate(`document.documentElement.dataset.theme='${theme}';window.scrollTo(0,0);new Promise(r=>setTimeout(r,500))`);
      const state = await browser.evaluate(`(() => {
        const cards = Array.from(document.querySelectorAll('.bestiary-page .specimen'));
        return { cards: cards.map(card => {
          const body = card.querySelector('.card-copy');
          const last = body.lastElementChild;
          return { id: card.dataset.testid, tail: card.getBoundingClientRect().bottom-body.getBoundingClientRect().bottom,
            height: card.getBoundingClientRect().height, padding: parseFloat(getComputedStyle(body).paddingBottom),
            innerTail: body.getBoundingClientRect().bottom-last.getBoundingClientRect().bottom,
            artHeight: card.querySelector('.creature-art').getBoundingClientRect().height,
            effects: !!card.querySelector('.cfx'), fit: getComputedStyle(card.querySelector('img')).objectFit };
        }), credit: getComputedStyle(document.querySelector('[data-testid=text-art-credit-long]')).color,
        otherCredits: Array.from(document.querySelectorAll('.bestiary-page .bst-credit, .bestiary-page .bst-credit svg, .bestiary-page .bst-credit time')).map(node=>getComputedStyle(node).color),
        links: Array.from(document.querySelectorAll('[data-testid=text-art-credit-long] a')).map(a=>({href:a.href,color:getComputedStyle(a).color})),
        emptyCreditDisplay: getComputedStyle(document.querySelector('[data-testid=card-catalog-common] .specimen-credits')).display,
        overflow: document.documentElement.scrollWidth > innerWidth + 1,
        outsideTail: (()=>{const c=document.querySelector('[data-testid=outside-short]');return c.getBoundingClientRect().bottom-c.querySelector('.card-copy').getBoundingClientRect().bottom;})() };
      })()`);
      for (const card of state.cards) {
        assert(card.tail <= 2, `${theme}/${width}/${card.id}: no stretched empty frame (${card.tail}px)`);
        if (card.id !== 'card-catalog-common') assert(card.innerTail <= card.padding + 2, 'No hidden/oversized footer padding');
        assert(card.artHeight > 100);
        assert.equal(card.fit, 'cover', 'Saved art fitting is unchanged');
      }
      assert(state.cards[1].height > state.cards[0].height + 25, 'Long attribution is retained without stretching its neighbor');
      assert.equal(state.emptyCreditDisplay, 'none', 'No empty divider for a card without credits');
      assert.equal(state.links.length, 2, 'Keep both required attribution links');
      assert(state.links.every(link => link.color === state.credit), 'Credit links inherit readable theme-aware text');
      assert(state.otherCredits.every(color => color === state.credit), 'Unclaimed/founder credits, dates and icons also use the readable Mythical palette');
      const channels = state.credit.match(/\d+/g).slice(0,3).map(Number);
      assert(channels.every(channel => theme === 'dark' ? channel > 150 : channel < 150), `${theme} credit contrast`);
      assert.equal(state.overflow, false);
      assert(state.outsideTail > 20, 'Bestiary-only fix does not change other shared card layouts');
      await browser.evaluate("document.querySelector('[data-testid=card-catalog-short]').scrollIntoView({block:'start'});new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))");
      const shot = await browser.cmd('Page.captureScreenshot', { format: 'jpeg', quality: 85 });
      fs.writeFileSync(`generated-artifacts/bestiary-footers/${theme}-${width}.jpg`, Buffer.from(shot.data, 'base64'));
    }
    assert.deepEqual(await browser.evaluate('bestiaryQa.errors'), []);
    console.log('PASS Bestiary: natural card footers, unequal attribution lengths, Mythical/Fusion/common cards, empty credits, source/license links and dark/light readability, preserved art fitting, scoped shared-card behavior, mobile/desktop.');
  } finally {
    browser?.close();
    if (target) await fetch(`http://127.0.0.1:${port}/json/close/${target.id}`).catch(() => {});
  }
})().catch(error => { console.error(error);process.exitCode = 1; });
