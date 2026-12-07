const assert = require('node:assert/strict');
const { browserTab } = require('./browser-test-tools.cjs');
const port = Number(process.env.BROWSER_PORT || 9235);
const ineligibleIds = ['fusion-card','one-copy','graded-only','variant-card','golden-card','monochrome-card'];
const expectedInventoryIds = [
  ...Array.from({ length: 25 }, (_, index) => `animal-${index + 1}`),
  ...ineligibleIds,
];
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
      const { FusionIngredientPicker } = await import('/src/components/fusion-ingredient-picker.tsx');
      const make = (id, name, category, options = {}) => ({
        id, name, category, element: options.element ?? 'Air', rarity: options.rarity ?? 'common',
        power: options.power ?? 4, copies: options.copies ?? 3, secondary_element: null,
        tertiary_element: null, graded_copies: options.graded_copies ?? [],
        variant_id: options.variant_id, standalone_variant_id: null,
        is_golden: options.is_golden ?? false, is_monochrome: options.is_monochrome ?? false,
        owner_id: 'fixture', image_path: null, description: null, recipe: null,
        crop_x: 50, crop_y: 50, created_at: options.created_at ?? '2026-10-01T12:00:00Z',
      });
      const eligible = Array.from({ length: 25 }, (_, index) => {
        const number = index + 1;
        return make('animal-' + number, 'Animal ' + String(number).padStart(2, '0'), 'Animal', {
          element: ['Air', 'Water', 'Earth'][number % 3],
          rarity: number % 3 === 0 ? 'rare' : number % 3 === 1 ? 'common' : 'uncommon',
          power: number % 10, copies: 2 + (number % 4),
          created_at: new Date(Date.UTC(2026, 0, number)).toISOString(),
        });
      });
      const ineligible = [
        make('fusion-card', 'Fusion card', 'Fusion'),
        make('one-copy', 'One copy', 'Animal', { copies: 1 }),
        make('graded-only', 'Graded copies only', 'Animal', { copies: 3, graded_copies: [{ id: 'grade-1' }, { id: 'grade-2' }] }),
        make('variant-card', 'Variant', 'Animal', { variant_id: 'variant-1' }),
        make('golden-card', 'Golden', 'Animal', { is_golden: true }),
        make('monochrome-card', 'Monochrome', 'Animal', { is_monochrome: true }),
      ];
      const cards = [...eligible, ...ineligible];
      window.fusionQa = { cards, requests: 0, errors: [], changes: [], mounts: 0 };
      window.addEventListener('error', event => fusionQa.errors.push(event.message));
      window.addEventListener('unhandledrejection', event => fusionQa.errors.push(String(event.reason)));
      requireDb().rpc = async () => { fusionQa.requests++; throw new Error('Ingredient browsing must not call the database'); };
      function Harness({ disabled, empty }) {
        const [selected, setSelected] = React.useState(['','','']);
        return React.createElement('section', { className: 'panel fusion-lab-console' },
          React.createElement('h2', null, 'Choose the ingredients'),
          React.createElement(FusionIngredientPicker, { cards: empty ? [] : cards, selected, disabled,
            onChange: (slot, id) => { fusionQa.changes.push({ slot, id });setSelected(old => old.map((value,index) => index === slot ? id : value)); } }),
          React.createElement('output', { 'data-testid': 'selected-ingredients' }, JSON.stringify(selected)));
      }
      const host = document.createElement('main');
      host.className = 'page-wrap fusion-lab-page fusion-lab-redesigned';
      host.style.cssText = 'max-width:800px;margin:auto;padding:16px;min-height:100vh';
      document.body.replaceChildren(host);
      const root = createRoot(host);
      fusionQa.draw = (disabled = false, empty = false) => root.render(React.createElement(Harness, { key: ++fusionQa.mounts, disabled, empty }));
      fusionQa.draw();
    })()`);
    const ids = () => browser.evaluate(`Array.from(document.querySelectorAll('[data-testid^="button-select-fusion-ingredient-"]')).map(button => button.dataset.testid.replace('button-select-fusion-ingredient-',''))`);
    const change = async (testId, value) => {
      await browser.evaluate(`(() => {
        const el = document.querySelector('[data-testid="${testId}"]');
        Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(el, ${JSON.stringify(value)});
        el.dispatchEvent(new Event('change', { bubbles: true }));
      })()`);
      await browser.evaluate('new Promise(resolve => requestAnimationFrame(resolve))');
    };
    const openSlot = async slot => {
      await browser.click(`[data-testid=button-fusion-ingredient-${slot}]`);
      await browser.wait("!!document.querySelector('[data-testid=dialog-fusion-ingredient-picker]')");
    };
    const closePicker = async () => browser.click('[data-testid=button-fusion-picker-back]');
    await openSlot('first');
    await browser.wait("!!document.querySelector('[data-testid=list-fusion-ingredient-cards]')");
    assert.match(await browser.evaluate("document.querySelector('[data-testid=text-fusion-ingredient-count]').textContent"), /^25 animals/);
    assert.deepEqual(await ids(), Array.from({ length: 20 }, (_, index) => `animal-${25 - index}`), 'First page sorts newest first');
    assert(!(await ids()).some(id => ineligibleIds.includes(id)), 'Fusion, graded, variant and finished cards are excluded');
    await browser.click('[data-testid=button-fusion-ingredient-next]');
    await browser.wait("document.querySelector('[aria-label=\"Fusion ingredient pages\"] span')?.textContent.includes('Page 2 of 2')");
    assert.deepEqual(await ids(), ['animal-5','animal-4','animal-3','animal-2','animal-1'], 'Second page contains the remaining animals');
    await browser.click('[data-testid=button-fusion-ingredient-previous]');
    await browser.wait("document.querySelector('[aria-label=\"Fusion ingredient pages\"] span')?.textContent.includes('Page 1 of 2')");
    await change('select-fusion-ingredient-sort', 'name');
    assert.deepEqual(await ids(), Array.from({ length: 20 }, (_, index) => `animal-${index + 1}`), 'Name sorting is preserved');
    await closePicker();
    await openSlot('first');
    await browser.fill('[data-testid=input-fusion-ingredient-search]', '  ANIMAL 25  ');
    await browser.wait("document.querySelectorAll('[data-testid^=\"button-select-fusion-ingredient-\"]').length === 1");
    assert.deepEqual(await ids(), ['animal-25'], 'Search trims and ignores case');
    await browser.click('[data-testid=button-select-fusion-ingredient-animal-25]');
    await browser.wait("document.querySelector('[data-testid=selected-ingredients]').textContent === '[\"animal-25\",\"\",\"\"]'");
    assert.equal(await browser.evaluate("document.querySelector('[data-testid=selected-ingredients]').textContent"), '["animal-25","",""]');
    await openSlot('second');
    await browser.wait("!!document.querySelector('[data-testid=empty-fusion-ingredients]')");
    await browser.click('.fusion-ingredient-picker-status .btn.ghost');
    await browser.wait("!!document.querySelector('[data-testid=list-fusion-ingredient-cards]')");
    assert(!(await ids()).includes('animal-25'), 'Other slots cannot reuse a selected animal');
    await browser.click('[data-testid=button-select-fusion-ingredient-animal-1]');
    await browser.wait("document.querySelector('[data-testid=selected-ingredients]').textContent === '[\"animal-25\",\"animal-1\",\"\"]'");
    assert.equal(await browser.evaluate("document.querySelector('[data-testid=selected-ingredients]').textContent"), '["animal-25","animal-1",""]');
    await openSlot('first');
    await change('select-fusion-ingredient-rarity', 'rare');
    assert((await ids()).includes('animal-25'), 'The current choice remains visible outside filters');
    await closePicker();
    await openSlot('third');
    await browser.click('.fusion-ingredient-picker-status .btn.ghost');
    await browser.fill('[data-testid=input-fusion-ingredient-search]', 'ANIMAL 02');
    await browser.wait("document.querySelectorAll('[data-testid^=\"button-select-fusion-ingredient-\"]').length === 1");
    assert.deepEqual(await ids(), ['animal-2'], 'Search works after moving between recipe slots');
    await browser.click('[data-testid=button-select-fusion-ingredient-animal-2]');
    await browser.wait("document.querySelector('[data-testid=selected-ingredients]').textContent === '[\"animal-25\",\"animal-1\",\"animal-2\"]'");
    assert.equal(await browser.evaluate("document.querySelector('[data-testid=selected-ingredients]').textContent"), '["animal-25","animal-1","animal-2"]');
    await browser.click('[data-testid=button-clear-fusion-ingredient-third]');
    await openSlot('third');
    await browser.fill('[data-testid=input-fusion-ingredient-search]', 'no match');
    await browser.wait("!!document.querySelector('[data-testid=empty-fusion-ingredients]')");
    assert.equal(await browser.evaluate("document.querySelector('[data-testid=empty-fusion-ingredients]').textContent"), 'No creatures match these filters. Change or clear them; your selected ingredients are kept.');
    await closePicker();
    for (const width of [390, 1280]) {
      await browser.cmd('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 600 });
      assert(await browser.evaluate('document.documentElement.scrollWidth <= innerWidth + 1'), 'No horizontal overflow');
    }
    assert.equal(await browser.evaluate('fusionQa.requests'), 0);
    assert.deepEqual(await browser.evaluate('fusionQa.cards.map(card => card.id)'), expectedInventoryIds, 'Sorting never mutates collection order');
    await browser.evaluate('fusionQa.draw(true)');
    await browser.wait("!!document.querySelector('fieldset:disabled')");
    assert(await browser.evaluate("document.querySelector('[data-testid=button-fusion-ingredient-first]').matches(':disabled')"), 'Crafting locks browsing and selection');
    await browser.evaluate('fusionQa.draw(false,true)');
    await browser.click('[data-testid=button-fusion-ingredient-first]');
    await browser.wait("!!document.querySelector('[data-testid=empty-fusion-ingredients]')");
    assert.deepEqual(await browser.evaluate('fusionQa.errors'), []);
    console.log('PASS: Animal-only eligibility, search and sort, paging, retained current selection, no duplicate selections, no RPCs, disabled and empty states, mobile/desktop.');
  } finally {
    browser?.close();
    if (target) await fetch(`http://127.0.0.1:${port}/json/close/${target.id}`).catch(() => {});
  }
})().catch(error => { console.error(error);process.exitCode = 1; });
