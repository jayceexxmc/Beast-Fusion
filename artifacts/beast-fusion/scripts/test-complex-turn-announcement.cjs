// Real banner component/timer checks without signing in or bypassing app auth.
const assert = require('node:assert/strict');
const { browserTab } = require('./browser-test-tools.cjs');
const path = '/__complex_turn_announcement_test';
const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div>
<script type="module">
import '/src/index.css'; import '/src/pages/complex-match.css';
import RefreshRuntime from '/@react-refresh'; RefreshRuntime.injectIntoGlobalHook(window);
window.$RefreshReg$=()=>{}; window.$RefreshSig$=()=>type=>type; window.__vite_plugin_react_preamble_installed__=true;
const [{default:React},{default:ReactDOM},{ComplexTurnAnnouncement,COMPLEX_TURN_ANNOUNCEMENT_MS}]=await Promise.all([
import('/node_modules/.vite/deps/react.js'),import('/node_modules/.vite/deps/react-dom_client.js'),import('/src/components/complex-turn-announcement.tsx')]);
const root=ReactDOM.createRoot(document.getElementById('root'));
window.props={matchId:'match-a',turn:3,phase:'planning',resolving:false,skipFx:false};
window.duration=COMPLEX_TURN_ANNOUNCEMENT_MS;
window.renderBanner=(changes={})=>{window.props={...window.props,...changes};root.render(React.createElement(React.StrictMode,null,React.createElement(ComplexTurnAnnouncement,window.props)))};
window.unmountBanner=()=>root.render(null);
window.renderBanner();
</script></body></html>`;
const selector = '[data-testid="complex-turn-announcement"]';

async function main() {
  const target = await (await fetch('http://127.0.0.1:9228/json/new?about:blank', { method: 'PUT' })).json();
  const tab = await browserTab(target.id);
  const errors = [];
  tab.onEvent(event => { if (event.method === 'Runtime.exceptionThrown') errors.push(event.params.exceptionDetails.exception?.description ?? event.params.exceptionDetails.text); });
  tab.route(async event => {
    if (new URL(event.request.url).pathname === path) {
      await tab.cmd('Fetch.fulfillRequest', { requestId: event.requestId, responseCode: 200,
        responseHeaders: [{ name: 'Content-Type', value: 'text/html; charset=utf-8' }], body: Buffer.from(html).toString('base64') });
    } else await tab.cmd('Fetch.continueRequest', { requestId: event.requestId });
  });
  await tab.cmd('Fetch.enable', { patterns: [{ urlPattern: `*${path}` }] });
  const shown = () => tab.evaluate(`!!document.querySelector(${JSON.stringify(selector)})`);
  const render = async props => { await tab.evaluate(`window.renderBanner(${JSON.stringify(props)})`); await tab.sleep(50); };
  try {
    await tab.navigate(path);
    await tab.wait(`typeof window.renderBanner==='function'`);
    await tab.sleep(75);
    assert.equal(await shown(), false, 'No banner on initial load');
    await render({ turn: 4 });
    assert.equal(await shown(), true);
    await render({ resolving: true });
    assert.equal(await shown(), false, 'Starting effects removes an active banner immediately');
    await render({ turn: 5, resolving: true });
    for (let i = 0; i < 8; i++) {
      await render({});
      await tab.sleep(150);
      assert.equal(await shown(), false, 'Polling/long effect playback must not restore the banner');
    }
    await render({ resolving: false });
    assert.equal(await shown(), true, 'The next turn is announced only after all effects finish');
    assert.equal(await tab.evaluate(`document.querySelector(${JSON.stringify(selector)}).textContent`), 'Turn 5');
    for (let i = 0; i < 7; i++) { await render({}); await tab.sleep(150); }
    assert.equal(await shown(), false, 'Polling must not restart the expiry timer');
    await render({ turn: 6, skipFx: true });
    assert.equal(await shown(), false);
    await render({ skipFx: false });
    assert.equal(await shown(), false, 'Turning FX back on must not replay a skipped turn banner');
    await render({ turn: 7 });
    assert.equal(await shown(), true);
    await render({ phase: 'complete' });
    assert.equal(await shown(), false, 'No banner over the final-board/result effects');
    await render({ matchId: 'match-b', turn: 1, phase: 'planning' });
    assert.equal(await shown(), false, 'Switching matches clears the prior announcement');
    await tab.cmd('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    await render({ turn: 2 });
    assert.equal(await shown(), true);
    assert.equal(await tab.evaluate(`getComputedStyle(document.querySelector(${JSON.stringify(selector)})).animationName`), 'none');
    assert.equal(await tab.evaluate(`(()=>{const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();return Math.abs((r.left+r.right)/2-innerWidth/2)<2})()`), true, 'A nonanimated banner remains centered');
    await tab.sleep((await tab.evaluate('window.duration')) + 100);
    assert.equal(await shown(), false, 'Expiry must work even when CSS animations are disabled');
    await render({ turn: 3 });
    assert.equal(await shown(), true);
    await tab.evaluate('window.unmountBanner()');
    await tab.sleep(50);
    await tab.sleep((await tab.evaluate('window.duration')) + 50);
    assert.equal(await shown(), false);
    assert.equal(errors.length, 0, errors.join('\n'));
    console.log('PASS: immediate dismissal for resolution; no overlap during long playback/polling; next-turn timing; finite expiry with reduced motion; Skip FX; final board; match switch; timer cleanup.');
  } finally {
    tab.close();
    await fetch(`http://127.0.0.1:9228/json/close/${target.id}`);
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
