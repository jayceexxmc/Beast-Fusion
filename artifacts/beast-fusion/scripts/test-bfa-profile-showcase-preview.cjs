const assert = require('node:assert/strict');
const { browserTab } = require('./browser-test-tools.cjs');

const path = '/__bfa_profile_showcase_preview_test';
const entries = [
  {
    grade_copy_id: 'grade-copy-pomsky',
    grade: 10,
    card: { name: 'Pomsky', species: 'Dog', art_seed: 731, element: 'earth', category: 'Animal', crop_x: 50, crop_y: 50 },
    crop: { x: 50, y: 50, zoom: 1 },
  },
  {
    grade_copy_id: 'grade-copy-fox',
    grade: 8,
    card: { name: 'Arctic Fox', species: 'Fox', art_seed: 932, element: 'ice', category: 'Animal', crop_x: 50, crop_y: 50 },
    crop: { x: 50, y: 50, zoom: 1 },
  },
];
const html = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body><div id="root"></div><script type="module">
import '/src/index.css';
import RefreshRuntime from '/@react-refresh'; RefreshRuntime.injectIntoGlobalHook(window);
window.$RefreshReg$=()=>{}; window.$RefreshSig$=()=>type=>type; window.__vite_plugin_react_preamble_installed__=true;
const [{default:React},{default:ReactDOM},{PublicBfaProfileShowcase}]=await Promise.all([
  import('/node_modules/.vite/deps/react.js'),
  import('/node_modules/.vite/deps/react-dom_client.js'),
  import('/src/components/bfa-profile-showcase.tsx'),
]);
const entries=${JSON.stringify(entries)};
const root=ReactDOM.createRoot(document.getElementById('root'));
root.render(React.createElement(React.Fragment,null,
  React.createElement('article',{'data-testid':'ordinary-profile-card'},'Ordinary profile showcase card'),
  React.createElement(PublicBfaProfileShowcase,{entries}),
));
</script></body></html>`;

async function trustedClick(tab, selector) {
  await tab.wait(`!!document.querySelector(${JSON.stringify(selector)})`);
  const rect = await tab.evaluate(`(()=>{const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()`);
  await tab.cmd('Input.dispatchMouseEvent', { type: 'mouseMoved', x: rect.x, y: rect.y });
  await tab.cmd('Input.dispatchMouseEvent', { type: 'mousePressed', x: rect.x, y: rect.y, button: 'left', clickCount: 1 });
  await tab.cmd('Input.dispatchMouseEvent', { type: 'mouseReleased', x: rect.x, y: rect.y, button: 'left', clickCount: 1 });
}

async function inspectViewport(tab, width, height) {
  await tab.cmd('Emulation.setDeviceMetricsOverride', {
    width, height, deviceScaleFactor: 1, mobile: width < 700,
  });
  await tab.wait(`document.querySelectorAll('.profile-bfa-preview-trigger').length===2`);
  const state = await tab.evaluate(`(()=>{
    const trigger=document.querySelector('[data-testid="button-profile-bfa-preview-grade-copy-pomsky"]');
    const seal=trigger?.querySelector('.bfa-grade-seal');
    const ordinary=document.querySelector('[data-testid="ordinary-profile-card"]');
    const r=seal?.getBoundingClientRect();
    return {
      width:window.innerWidth,
      trigger:!!trigger,
      ordinaryVisible:!!ordinary&&ordinary.textContent.includes('Ordinary profile showcase card'),
      ordinaryNotWrapped:!!ordinary&&!ordinary.closest('.profile-bfa-preview-trigger'),
      sealWidth:r?.width??0,
      sealHeight:r?.height??0,
      sealRatio:r?.height&&r.width?r.height/r.width:0,
    };
  })()`);
  assert(state.trigger, 'The BFA showcase card must have a preview button.');
  assert(state.ordinaryVisible && state.ordinaryNotWrapped, 'An ordinary profile card must remain outside the BFA preview.');
  assert(state.sealWidth > 100 && state.sealWidth <= 160, `The BFA seal should stay readable at ${width}px.`);
  assert(Math.abs(state.sealRatio - (1024 / 683)) < 0.02, 'The profile seal must keep the same proportions as the Inbox seal.');

  await trustedClick(tab, '[data-testid="button-profile-bfa-preview-grade-copy-pomsky"]');
  await tab.wait(`(()=>{const d=document.querySelector('[data-testid="dialog-profile-bfa-preview-grade-copy-pomsky"]');return d?.getAttribute('data-state')==='open'&&!!d.querySelector('.bfa-grade-seal--large')})()`);
  await tab.sleep(300);
  const dialog = await tab.evaluate(`(()=>{
    const d=document.querySelector('[data-testid="dialog-profile-bfa-preview-grade-copy-pomsky"]');
    const r=d.getBoundingClientRect();
    const seal=d.querySelector('.bfa-grade-seal--large');
    const s=seal.getBoundingClientRect();
    return {
      left:r.left, top:r.top, right:r.right, bottom:r.bottom,
      width:window.innerWidth, height:window.innerHeight,
      hasAccessibleName:!!d.getAttribute('aria-labelledby'),
      title:d.querySelector('h2')?.textContent?.trim(),
      largeWidth:s.width, largeHeight:s.height,
      largeRatio:s.height/s.width,
      ordinaryStillVisible:!!document.querySelector('[data-testid="ordinary-profile-card"]'),
    };
  })()`);
  assert(dialog.left >= 0 && dialog.top >= 0 && dialog.right <= width && dialog.bottom <= height,
    `The enlarged preview must fit the ${width}x${height} viewport: ${JSON.stringify(dialog)}`);
  assert(dialog.hasAccessibleName && dialog.title === 'Pomsky', 'The enlarged preview must have an accessible title.');
  assert(dialog.largeWidth > state.sealWidth, 'The opened BFA seal must be larger than the rail card.');
  assert(Math.abs(dialog.largeRatio - (1024 / 683)) < 0.02, 'The enlarged BFA seal must retain its proportions.');
  assert(dialog.ordinaryStillVisible, 'Opening a BFA preview must not affect ordinary profile cards.');

  await tab.cmd('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await tab.cmd('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await tab.wait(`!document.querySelector('[data-testid="dialog-profile-bfa-preview-grade-copy-pomsky"]')`);
  const focused = await tab.evaluate(`document.activeElement?.getAttribute('data-testid')`);
  assert.equal(focused, 'button-profile-bfa-preview-grade-copy-pomsky', 'Closing the preview should restore focus to its launcher.');
}

async function main() {
  const target = await (await fetch('http://127.0.0.1:9228/json/new?about:blank', { method: 'PUT' })).json();
  const tab = await browserTab(target.id);
  const errors = [];
  tab.onEvent(event => {
    if (event.method === 'Runtime.exceptionThrown') errors.push(event.params.exceptionDetails.exception?.description ?? event.params.exceptionDetails.text);
  });
  tab.route(async event => {
    if (new URL(event.request.url).pathname === path) {
      await tab.cmd('Fetch.fulfillRequest', {
        requestId: event.requestId,
        responseCode: 200,
        responseHeaders: [{ name: 'Content-Type', value: 'text/html' }],
        body: Buffer.from(html).toString('base64'),
      });
    } else await tab.cmd('Fetch.continueRequest', { requestId: event.requestId });
  });
  await tab.cmd('Fetch.enable', { patterns: [{ urlPattern: `*${path}` }] });
  try {
    await tab.navigate(path);
    await tab.wait(`!!document.querySelector('[data-testid="button-profile-bfa-preview-grade-copy-pomsky"]')`);
    await inspectViewport(tab, 390, 844);
    await inspectViewport(tab, 1280, 900);
    assert.deepEqual(errors, []);
    console.log('Passed: BFA profile cards enlarge accessibly at phone and desktop sizes, retain Inbox proportions, and leave ordinary showcase content unchanged.');
  } finally {
    await tab.close();
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
