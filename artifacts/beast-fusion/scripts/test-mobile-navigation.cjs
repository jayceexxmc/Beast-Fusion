// Actual mobile ordering and icon components in an isolated browser context.
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const { browserTab } = require('./browser-test-tools.cjs');

(async () => {
  const source = fs.readFileSync(path.resolve(__dirname, '../src/App.tsx'), 'utf8');
  const navSource = source.match(/const navItems[^=]*=\s*(\[[\s\S]*?\n\]);/)[1];
  const items = [...navSource.matchAll(/\{ href: '([^']+)', label: '([^']+)', icon: (\w+) \}/g)]
    .map(([, href, label, icon]) => ({ href, label, icon }));
  const primary = JSON.parse(source.match(/const mobilePrimaryHrefs = ([^\n]+);/)[1].replaceAll("'", '"'));
  const orderSource = source.match(/function getMobileNavItems\([\s\S]*?\n\}/)[0].replace('items: typeof navItems', 'items');
  const order = new Function('mobilePrimaryHrefs', `${orderSource}; return getMobileNavItems;`)(primary);
  const ordered = order(items);
  assert.equal(ordered[3].href, '/bible');
  assert.equal(ordered[10].href, '/minigames/care');
  assert.equal(ordered[9].href, '/bestiary');
  assert.equal(new Set(ordered.map(i => i.href)).size, items.length);
  assert.equal(order([...items, { href: '/admin' }]).at(-1).href, '/admin');
  assert.deepEqual(primary, ['/', '/collection', '/play', '/bible', '/minigames', '/shop', '/fusion']);

  const meta = await (await fetch('http://localhost:9235/json/version')).json();
  const socket = new WebSocket(meta.webSocketDebuggerUrl);
  await new Promise(r => socket.onopen = r);
  let next = 0; const waiting = new Map();
  const cmd = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++next; waiting.set(id, { resolve, reject }); socket.send(JSON.stringify({ id, method, params }));
  });
  socket.onmessage = event => { const message = JSON.parse(event.data); if (message.id) {
    const task = waiting.get(message.id); waiting.delete(message.id);
    message.error ? task.reject(Error(message.error.message)) : task.resolve(message.result);
  } };
  let b; const { browserContextId } = await cmd('Target.createBrowserContext');
  try {
    const { targetId } = await cmd('Target.createTarget', { url: 'about:blank', browserContextId });
    b = await browserTab(targetId, 9235);
    const errors = [];
    b.onEvent(e => { if (e.method === 'Runtime.exceptionThrown') errors.push(e.params.exceptionDetails.text); });
    b.route(p => b.cmd('Fetch.fulfillRequest', { requestId: p.requestId, responseCode: 200,
      responseHeaders: [{ name: 'Content-Type', value: 'text/html' }],
      body: Buffer.from('<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="fixture"></div></body></html>').toString('base64') }));
    await b.cmd('Fetch.enable', { patterns: [{ urlPattern: '*__navigation_fixture*' }] });
    await b.cmd('Page.navigate', { url: 'http://localhost:19859/__navigation_fixture' });
    await b.wait("!!document.querySelector('#fixture')");
    await b.evaluate(`(async()=>{
      const refresh=await import('/@react-refresh');refresh.default.injectIntoGlobalHook(window);window.$RefreshReg$=()=>{};window.$RefreshSig$=()=>t=>t;window.__vite_plugin_react_preamble_installed__=true;
      const r=await import('/node_modules/.vite/deps/react.js'),React=r.default||r;
      const c=await import('/node_modules/.vite/deps/react-dom_client.js'),icons=await import('/node_modules/.vite/deps/lucide-react.js');
      const {MobileNavigationIcon}=await import('/src/components/mobile-navigation-icon.tsx');
      await import('/src/index.css');await import('/src/dark-theme.css');
      const entries=${JSON.stringify(ordered)},primary=${JSON.stringify(primary)};
      (c.default||c).createRoot(document.querySelector('#fixture')).render(React.createElement('nav',{className:'mobile-nav'},entries.map(({href,label,icon})=>
        React.createElement('a',{key:href,href,'data-mobile-nav-tone':href==='/bible'?'bible':href==='/minigames/care'?'care':undefined,className:primary.includes(href)?'mobile-nav-primary':''},
          React.createElement(MobileNavigationIcon,{href,fallback:icons[icon]}),React.createElement('span',null,href==='/'?'Home':href==='/bible'?'Bible':label)))));
    })()`);
    await b.wait("document.querySelectorAll('.mobile-nav a').length===14");
    assert.equal(await b.evaluate("document.querySelectorAll('.mobile-nav a')[3].getAttribute('href')"), '/bible');
    assert.equal(await b.evaluate("!!document.querySelector('[data-care-heart] + g')"), true, 'Paw must follow the heart so it renders in front');
    assert.equal(await b.evaluate("document.querySelector('[data-care-heart]').getAttribute('fill')"), '#d76498');
    await b.sleep(350);
    fs.writeFileSync('/tmp/mobile-bible-position.jpg', Buffer.from((await b.cmd('Page.captureScreenshot', { format: 'jpeg', quality: 90 })).data, 'base64'));
    await b.evaluate("document.querySelector('.mobile-nav').scrollLeft=10000");
    await b.sleep(350);
    fs.writeFileSync('/tmp/mobile-care-heart.jpg', Buffer.from((await b.cmd('Page.captureScreenshot', { format: 'jpeg', quality: 90 })).data, 'base64'));
    assert.equal(await b.evaluate("(()=>{const r=document.querySelector('[data-care-heart]').getBBox();return r.x>=0&&r.y>=0&&r.x+r.width<=24&&r.y+r.height<=24})()"), true);
    await b.cmd('Emulation.setDeviceMetricsOverride', { width: 320, height: 700, deviceScaleFactor: 1, mobile: true });
    assert.equal(await b.evaluate('document.documentElement.scrollWidth<=innerWidth+1'), true);
    await b.cmd('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
    assert.equal(await b.evaluate("getComputedStyle(document.querySelector('.mobile-nav')).display"), 'none');
    assert.deepEqual(errors, []);
    console.log('PASS: exact Bible/Care Den swap, admin link retained, pink heart behind paw, no clipped artwork/320px overflow, desktop navigation unchanged.');
  } finally { b?.close(); await cmd('Target.disposeBrowserContext', { browserContextId }); socket.close(); }
})().catch(error => { console.error(error); process.exit(1); });
