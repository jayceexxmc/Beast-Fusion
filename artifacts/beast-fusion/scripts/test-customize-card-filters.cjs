const assert = require('node:assert/strict');
const fs = require('node:fs');
const { browserTab } = require('./browser-test-tools.cjs');

async function main() {
  let browser;
  let target;
  try {
    target = await (await fetch('http://127.0.0.1:9235/json/new?about:blank', { method: 'PUT' })).json();
    browser = await browserTab(target.id, 9235);
    await browser.navigate('/login');
    await browser.wait("!!document.querySelector('#root input[type=password]')");
    await browser.evaluate(`(async () => {
      const React = (await import('/node_modules/.vite/deps/react.js')).default;
      const dom = await import('/node_modules/.vite/deps/react-dom_client.js');
      const { createRoot } = dom.default ?? dom;
      const { requireDb } = await import('/src/lib/beast-db.ts');
      const { CosmeticsStudio } = await import('/src/components/cosmetics-studio.tsx');
      await import('/src/components/cosmetics.css');
      const definitions = [
        ['c1', 'Zebra', 'common', '2026-10-01'],
        ['c2', 'Alpaca', 'rare', '2026-10-05'],
        ['c3', 'Bear', 'legendary', '2026-10-03'],
        ['c4', 'Moose', 'rare', '2026-09-30'],
        ['c5', 'Otter', 'mythical', '2026-10-04'],
        ['c6', 'Gecko', undefined, 'invalid-date'],
      ];
      const cards = definitions.map(([id, name, rarity, created_at]) => ({
        id, name, rarity, created_at, owner_id: 'qa', image_path: null,
        element: 'Earth', power: 3, category: 'Animal', description: null,
        recipe: null, copies: 1, crop_x: null, crop_y: null,
      }));
      const style = { key: 'chainmail', name: 'Chainmail', kind: 'border', symbol: 'chain' };
      const wardrobe = { catalog: [style], items: [
        { ...style, id: 'qa-chainmail', card_id: null, acquired_at: '2026-10-01' },
      ] };
      window.customizeQa = { cards, reads: 0, moves: [], notices: [], errors: [], refreshes: 0 };
      window.addEventListener('error', e => customizeQa.errors.push(e.message));
      window.addEventListener('unhandledrejection', e => customizeQa.errors.push(String(e.reason)));
      requireDb().rpc = async (name, args) => {
        if (name === 'bf_cosmetics_state') {
          customizeQa.reads++;
          return { data: structuredClone(wardrobe), error: null };
        }
        if (name === 'bf_cosmetic_move') {
          customizeQa.moves.push(args);
          wardrobe.items[0].card_id = args.p_card;
          return { data: structuredClone(wardrobe), error: null };
        }
        throw new Error('Unexpected fixture request: ' + name);
      };
      const host = document.createElement('main');
      host.style.cssText = 'max-width:1180px;margin:auto;padding:16px';
      document.body.replaceChildren(host);
      const root = createRoot(host);
      const render = () => root.render(React.createElement(CosmeticsStudio, {
        cards: customizeQa.cards, initialCardId: 'c1',
        refresh: () => customizeQa.refreshes++,
        notify: text => customizeQa.notices.push(text),
      }));
      customizeQa.addCard = () => {
        customizeQa.cards = [...customizeQa.cards, { ...cards[0], id: 'c7', name: 'Aardvark', created_at: '2026-10-06' }];
        render();
      };
      render();
    })()`);
    const ids = () => browser.evaluate("Array.from(document.querySelectorAll('.cz-pick')).map(e => e.dataset.testid.replace('button-cz-card-', ''))");
    const select = async (testId, value) => {
      await browser.evaluate(`(() => {
        const element = document.querySelector('[data-testid=${testId}]');
        element.value = ${JSON.stringify(value)};
        element.dispatchEvent(new Event('change', { bubbles: true }));
      })()`);
      await browser.evaluate('new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))');
    };
    await browser.wait("!!document.querySelector('[data-testid=select-cz-rarity]')");
    assert.deepEqual(await ids(), ['c2', 'c5', 'c3', 'c1', 'c4', 'c6'], 'Recent acquisition order, malformed dates last');
    assert.equal(await browser.evaluate("document.querySelector('[data-testid=button-cz-card-c1]').getAttribute('aria-pressed')"), 'true', 'Deep-linked selection survives sorting');
    await select('select-cz-sort', 'name');
    assert.deepEqual(await ids(), ['c2', 'c3', 'c6', 'c4', 'c5', 'c1']);
    await select('select-cz-sort', 'name_desc');
    assert.deepEqual(await ids(), ['c1', 'c5', 'c4', 'c6', 'c3', 'c2']);
    await select('select-cz-sort', 'rarity');
    assert.deepEqual(await ids(), ['c5', 'c3', 'c2', 'c4', 'c6', 'c1']);
    await select('select-cz-rarity', 'common');
    assert.deepEqual(await ids(), ['c6', 'c1'], 'Missing rarity follows existing common normalization');
    await select('select-cz-rarity', 'rare');
    assert.deepEqual(await ids(), ['c2', 'c4']);
    assert.equal(await browser.evaluate("document.querySelector('[data-testid=card-cz-preview]').textContent.includes('Zebra')"), true, 'Filters never silently change the equip target');
    assert.equal(await browser.evaluate('customizeQa.moves.length'), 0, 'Filtering never equips or removes cosmetics');
    await browser.click('[data-testid=button-cz-card-c2]');
    await browser.click('[data-testid=button-cz-choose-border]');
    await browser.wait("document.querySelector('[data-testid=category-border]')?.open");
    await browser.click('[data-testid=button-equip-chainmail]');
    await browser.wait("!!document.querySelector('[data-testid=button-unequip-chainmail]')");
    assert.deepEqual(await browser.evaluate('customizeQa.moves[0]'), { p_item: 'qa-chainmail', p_card: 'c2' });
    await browser.fill('[data-testid=input-cz-search]', 'oOS');
    await browser.wait("document.querySelectorAll('.cz-pick').length === 1");
    assert.deepEqual(await ids(), ['c4'], 'Search combines with rarity and ignores letter case');
    await browser.click('[data-testid=button-cz-card-c4]');
    await browser.click('[data-testid=button-equip-chainmail]');
    await browser.wait('customizeQa.moves.length === 2');
    await browser.wait("document.querySelector('[data-testid=text-cz-message]')?.textContent.includes('equipped on Moose')");
    assert.deepEqual(await browser.evaluate('customizeQa.moves[1]'), { p_item: 'qa-chainmail', p_card: 'c4' });
    await select('select-cz-rarity', 'epic');
    await browser.wait("!!document.querySelector('[data-testid=button-cz-reset-filters]')");
    await browser.click('[data-testid=button-cz-reset-filters]');
    await browser.wait("document.querySelectorAll('.cz-pick').length === 6");
    await select('select-cz-sort', 'newest');
    await browser.evaluate('customizeQa.addCard()');
    await browser.wait("document.querySelectorAll('.cz-pick').length === 7");
    assert.equal((await ids())[0], 'c7', 'New collection props update recent sorting');
    assert.equal(await browser.evaluate("document.querySelector('[data-testid=button-cz-card-c4]').getAttribute('aria-pressed')"), 'true');
    assert.equal(await browser.evaluate('customizeQa.reads'), 1, 'Filters and sorting require no additional database calls');
    assert.deepEqual(await browser.evaluate('customizeQa.cards.slice(0,6).map(c => c.id)'), ['c1', 'c2', 'c3', 'c4', 'c5', 'c6'], 'Sorting does not mutate collection props');
    fs.mkdirSync('generated-artifacts/customize-filters', { recursive: true });
    for (const width of [390, 1280]) {
      await browser.cmd('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 600 });
      await browser.evaluate('window.scrollTo(0,0);new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))');
      assert(await browser.evaluate('document.documentElement.scrollWidth <= innerWidth + 1'), 'No horizontal page overflow');
      assert(await browser.evaluate("Array.from(document.querySelectorAll('.cz-card-controls select')).every(e => {const r=e.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth})"));
      const shot = await browser.cmd('Page.captureScreenshot', { format: 'jpeg', quality: 85 });
      fs.writeFileSync(`generated-artifacts/customize-filters/${width}.jpg`, Buffer.from(shot.data, 'base64'));
    }
    assert.deepEqual(await browser.evaluate('customizeQa.errors'), []);
    console.log('PASS Customize filters: rarity, recent, alphabetical both directions, rarity order, combined search, empty/reset, selection safety, equip/move, refreshed cards, zero extra reads, mobile/desktop fit.');
  } catch (error) {
    if (browser) console.error(await browser.evaluate('JSON.stringify({text:document.body.innerText.slice(0,1200),qa:window.customizeQa})'));
    throw error;
  } finally {
    browser?.close();
    if (target) await fetch(`http://127.0.0.1:9235/json/close/${target.id}`);
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
