// Run with an isolated Chromium debugging endpoint on COSMETIC_TEST_CDP_PORT.
// This checks real CSS and public rendering helpers without signing in.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { browserTab, sleep } = require('./browser-test-tools.cjs');

const root = path.resolve(__dirname, '..');
const secondExpansion = process.argv.includes('--second');
const styles = require(secondExpansion
  ? '../src/lib/card-cosmetic-expansion-two.json'
  : '../src/lib/card-cosmetic-expansion.json');
const expectedTotal = secondExpansion ? 90 : 80;
const expectedBorders = 50;
const expectedFooters = secondExpansion ? 40 : 30;
const expectedAnimatedBorders = secondExpansion ? 25 : 20;
const expectedAnimatedFooters = 20;
const port = Number(process.env.COSMETIC_TEST_CDP_PORT || 9230);
const app = process.env.COSMETIC_TEST_APP_URL || 'http://127.0.0.1:19859';

async function main() {
  assert.equal(styles.length, expectedTotal);
  assert.equal(new Set(styles.map(style => style.key)).size, expectedTotal, 'unique keys');
  assert.equal(new Set(styles.map(style => style.name)).size, expectedTotal, 'unique names');
  if (secondExpansion) {
    const previous = require('../src/lib/card-cosmetic-expansion.json');
    for (const style of styles) {
      assert.ok(!previous.some(old => old.key === style.key || old.name === style.name), `${style.key} is new`);
    }
  }
  for (const [kind, total, animated] of [['border', expectedBorders, expectedAnimatedBorders], ['footer_color', expectedFooters, expectedAnimatedFooters]]) {
    const entries = styles.filter(style => style.kind === kind);
    assert.equal(entries.length, total, `${kind} total`);
    assert.equal(entries.filter(style => style.animated).length, animated, `${kind} animated`);
  }
  const migration = fs.readFileSync(path.join(root, 'supabase/migrations',
    secondExpansion ? '601_more_card_cosmetics.sql' : '600_card_cosmetic_expansion.sql'), 'utf8');
  for (const style of styles) {
    assert.match(style.key, /^[a-z][a-z0-9-]+$/);
    assert.equal(typeof style.animated, 'boolean');
    assert.ok(migration.includes(`'${style.key}'`), `${style.key} is persisted`);
  }

  const version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
  const socket = new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  let sequence = 0;
  const pending = new Map();
  socket.onmessage = event => {
    const response = JSON.parse(event.data);
    if (!response.id) return;
    const waiter = pending.get(response.id);
    pending.delete(response.id);
    if (response.error) waiter.reject(new Error(response.error.message));
    else waiter.resolve(response.result);
  };
  const command = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++sequence;
    pending.set(id, { resolve, reject });
    socket.send(JSON.stringify({ id, method, params }));
  });
  let context;
  let browser;
  try {
    context = (await command('Target.createBrowserContext')).browserContextId;
    const { targetId } = await command('Target.createTarget', { url: 'about:blank', browserContextId: context });
    browser = await browserTab(targetId, port);
    await browser.cmd('Page.navigate', { url: app });
    await browser.wait("document.readyState === 'complete'");
    await browser.evaluate(`import('/src/components/cosmetics.tsx').then(module => { window.cosmeticsModule = module; return true; })`);
    const registered = await browser.evaluate(`(${JSON.stringify(styles)}).map(style => ({
      key: style.key,
      animated: window.cosmeticsModule.isAnimatedStyle(style.kind, style.key),
      className: style.kind === 'border'
        ? window.cosmeticsModule.borderClass({ border: style.key })
        : window.cosmeticsModule.footerClass({ footer_color: style.key }),
      locked: style.kind === 'footer_color'
        ? window.cosmeticsModule.footerClass({ footer_color: style.key }, true) : null
    }))`);
    for (let index = 0; index < styles.length; index++) {
      assert.equal(registered[index].animated, styles[index].animated, `${styles[index].key} animation label`);
      if (styles[index].kind === 'footer_color') assert.equal(registered[index].locked, '', 'finish locks remain intact');
    }
    const cssFiles = ['cosmetics.css', 'cosmetics-borders.css', 'cosmetics-duo.css', 'cosmetics-expansion.css'];
    if (secondExpansion) cssFiles.push('cosmetics-expansion-two.css');
    const css = cssFiles
      .map(file => fs.readFileSync(path.join(root, 'src/components', file), 'utf8')).join('\n');
    const cards = styles.map((style, index) =>
      `<article id="style-${index}" data-kind="${style.kind}" class="specimen ${registered[index].className}"><div class="card-copy">Animal name<br>Ability and attribution</div></article>`
    ).join('');
    await browser.evaluate(`document.documentElement.dataset.motionEffects = 'full';
      document.body.innerHTML = ${JSON.stringify(`<style>${css}
        body{display:grid;grid-template-columns:repeat(auto-fill,140px);gap:16px;background:#121b18;padding:16px}
        article{width:140px;height:190px;border-radius:16px;background:#294439;box-sizing:border-box}
        .card-copy{position:absolute;inset:auto 0 0;padding:16px 8px;border-radius:0 0 16px 16px}
      </style>${cards}`)};`);
    const sample = () => browser.evaluate(`Array.from(document.querySelectorAll('article')).map(element => {
      const border = element.dataset.kind === 'border';
      const target = border ? element : element.querySelector('.card-copy');
      const style = getComputedStyle(target, border ? '::after' : null);
      const transform = getComputedStyle(element).transform;
      return {background:style.backgroundImage, color:style.backgroundColor, animation:style.animationName,
        frame:[style.backgroundPosition,style.backgroundSize,style.filter,style.opacity,style.boxShadow,style.backgroundImage].join('|'),
        still:transform === 'none' || new DOMMatrix(transform).isIdentity,
        width:element.getBoundingClientRect().width};
    })`);
    await browser.evaluate('document.getAnimations().forEach(animation => { animation.pause(); animation.currentTime = 0; })');
    const before = await sample();
    // Avoid symmetric phases of pulsing animations producing the same frame.
    await browser.evaluate('document.getAnimations().forEach(animation => { animation.currentTime = 1234; })');
    const after = await sample();
    for (let index = 0; index < styles.length; index++) {
      const expected = styles[index];
      assert.notEqual(after[index].background, 'none', `${expected.key} has visible art`);
      assert.equal(after[index].still, true, `${expected.key} keeps artwork still`);
      assert.equal(after[index].width, 140, `${expected.key} keeps card size`);
      if (expected.animated) {
        assert.notEqual(after[index].animation, 'none', `${expected.key} animates`);
        assert.notEqual(before[index].frame, after[index].frame, `${expected.key} changes visibly over time`);
      } else assert.equal(after[index].animation, 'none', `${expected.key} stays static`);
    }
    assert.equal(new Set(after.filter((_, index) => styles[index].kind === 'border').map(style => style.background)).size, expectedBorders, 'distinct border patterns');
    assert.equal(new Set(after.filter((_, index) => styles[index].kind === 'footer_color').map(style => style.background)).size, expectedFooters, 'distinct footer patterns');
    await browser.evaluate("document.documentElement.dataset.motionEffects = 'reduced'");
    await sleep(50);
    const reduced = await sample();
    for (let index = 0; index < styles.length; index++) {
      assert.equal(reduced[index].animation, 'none', `${styles[index].key} respects reduced motion`);
      if (styles[index].kind === 'border') assert.notEqual(reduced[index].background, 'none');
      else assert.notEqual(reduced[index].color, 'rgba(0, 0, 0, 0)');
    }
    console.log(`PASS: ${expectedTotal} distinct styles, ${expectedAnimatedBorders + expectedAnimatedFooters} real animations, static reduced-motion fallbacks, finish locks, and unchanged card geometry.`);
  } finally {
    browser?.close();
    if (context) await command('Target.disposeBrowserContext', { browserContextId: context });
    socket.close();
  }
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
