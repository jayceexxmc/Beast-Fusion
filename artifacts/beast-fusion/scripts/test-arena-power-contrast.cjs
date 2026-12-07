// Real ArenaCard components in an isolated read-only fixture, not a player match.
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
      const { ArenaCard } = await import('/src/pages/online.tsx');
      const rarities = ['common', 'uncommon', 'rare', 'epic', 'legendary', 'mythical', 'variant'];
      const cards = rarities.map((rarity, index) => ({
        name: rarity + ' contrast card', element: 'Earth', power: index === 6 ? 10 : index,
        rarity: rarity === 'variant' ? 'mythical' : rarity,
        ...(rarity === 'variant' ? { variant_id: 'qa-variant' } : {}),
        category: 'Animal', image_path: null,
        cosmetics: { border: 'chainmail', name_color: 'rainbow' },
      }));
      window.powerErrors = [];
      window.addEventListener('error', event => powerErrors.push(event.message));
      const host = document.createElement('main');
      host.style.cssText = 'max-width:1100px;margin:auto;padding:16px';
      document.body.replaceChildren(host);
      const root = createRoot(host);
      window.renderPowerCards = reveal => root.render(React.createElement('section', { className: 'bt-arena' },
        React.createElement('h2', null, 'Arena power readability'),
        React.createElement('div', {
          className: 'bt-hand' + (reveal ? ' reveal n7' : ''),
          style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(125px,1fr))', gap: 12 },
        }, ...cards.map((card, index) => React.createElement(ArenaCard, {
          key: index, card, selected: index === 2, testId: 'power-card-' + rarities[index],
          footer: React.createElement('strong', null, '2 pts'),
          ...(!reveal ? { onClick: () => undefined } : {}),
        }))),
      ));
      renderPowerCards(false);
    })()`);
    await browser.wait("document.querySelectorAll('.bt-card-pow').length === 7");
    fs.mkdirSync('generated-artifacts/arena-power', { recursive: true });
    for (const theme of ['light', 'dark']) {
      await browser.evaluate(`document.documentElement.dataset.theme = '${theme}'`);
      for (const width of [390, 1280]) {
        await browser.cmd('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 600 });
        for (const reveal of [false, true]) {
          await browser.evaluate(`renderPowerCards(${reveal})`);
          await browser.wait("Array.from(document.querySelectorAll('.bt-card')).every(c => Math.abs(c.getBoundingClientRect().width - c.offsetWidth) < 1)");
          const styles = await browser.evaluate(`Array.from(document.querySelectorAll('.bt-card-pow')).map(element => {
            const s = getComputedStyle(element);
            return { value: element.textContent, color: s.color, fill: s.webkitTextFillColor,
              stroke: s.webkitTextStrokeColor, order: s.paintOrder, background: s.backgroundColor };
          })`);
          assert.equal(styles.length, 7);
          for (const style of styles) {
            assert.equal(style.color, 'rgb(255, 255, 255)', JSON.stringify({ theme, width, reveal, style }));
            assert.equal(style.fill, 'rgb(255, 255, 255)');
            assert.equal(style.stroke, 'rgb(0, 0, 0)');
            assert.equal(style.order, 'stroke');
            assert.equal(style.background, 'rgba(0, 0, 0, 0)', 'No pale badge returning in dark mode');
          }
          if (!reveal) {
            await browser.evaluate('window.scrollTo(0,0)');
            const shot = await browser.cmd('Page.captureScreenshot', { format: 'jpeg', quality: 90 });
            fs.writeFileSync(`generated-artifacts/arena-power/${theme}-${width}.jpg`, Buffer.from(shot.data, 'base64'));
          }
        }
      }
    }
    await browser.evaluate('renderPowerCards(false)');
    await browser.wait("!!document.querySelector('[data-testid=power-card-variant] button') || document.querySelector('[data-testid=power-card-variant]')?.tagName === 'BUTTON'");
    const clip = await browser.evaluate(`(() => {
      const element = document.querySelector('[data-testid=power-card-variant] .bt-card-stats');
      element.scrollIntoView({ block: 'center' });
      const r = element.getBoundingClientRect();
      return { x: r.left + scrollX, y: r.top + scrollY, width: r.width, height: r.height, scale: 4 };
    })()`);
    const closeup = await browser.cmd('Page.captureScreenshot', { format: 'png', clip });
    fs.writeFileSync('generated-artifacts/arena-power/white-fill-closeup.png', Buffer.from(closeup.data, 'base64'));
    assert.deepEqual(await browser.evaluate('powerErrors'), []);
    console.log('PASS white Arena power fill and black stroke-first outline: every rarity/variant, selected card, custom cosmetics, hand/reveal, light/dark, phone/desktop.');
  } finally {
    browser?.close();
    if (target) await fetch(`http://127.0.0.1:${port}/json/close/${target.id}`);
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
