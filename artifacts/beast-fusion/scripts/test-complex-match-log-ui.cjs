// Isolated real-component checks; no application authentication bypass.
const assert = require('node:assert/strict');
const { browserTab } = require('./browser-test-tools.cjs');
const path = '/__complex_match_log_component_test';
const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body>
<div id="root"></div><script type="module">
import '/src/index.css'; import '/src/pages/complex-match.css';
import RefreshRuntime from '/@react-refresh'; RefreshRuntime.injectIntoGlobalHook(window);
window.$RefreshReg$=()=>{}; window.$RefreshSig$=()=>type=>type; window.__vite_plugin_react_preamble_installed__=true;
const [{default:React},{default:ReactDOM},{ComplexMatchLogDialog}] = await Promise.all([
import('/node_modules/.vite/deps/react.js'),import('/node_modules/.vite/deps/react-dom_client.js'),
import('/src/components/complex-match-log-dialog.tsx')]);
window.sampleLog=Array.from({length:7},(_,turn)=>({turn:turn+1,title:'Turn '+(turn+1),entries:Array.from({length:12},(_,i)=>({
id:'turn-'+turn+'-'+i,text:'Your Darjeeling Woodpecker played — middle lane, slot 2.',details:[
'Ability: Leech.','Power dice: 4 + 5 + 2.','Your Darjeeling Woodpecker: 11 → 14 Power (+3).',
'Leech: +3 Power.','Opponent’s White Eared-pheasant: 8 → 5 Power (-3).',
'Middle lane totals — You: 14; Opponent: 5.','Long interaction explanation '.repeat(15)]}))}));
const root=ReactDOM.createRoot(document.getElementById('root'));
window.dialogClosed=0;
window.currentMode='standard';
window.renderLog=(overrides={})=>{
if(Object.prototype.hasOwnProperty.call(overrides,'roguelite'))window.currentMode=overrides.roguelite?'roguelite':'standard';
root.render(React.createElement(React.Fragment,null,
React.createElement('main',{className:'complex-match is-immersive is-finished '+(window.currentMode==='roguelite'?'is-roguelite':''),style:{minHeight:'1600px',padding:16}},
React.createElement('button',{id:'open-log',className:'complex-match-log-toggle',onClick:()=>window.renderLog({open:true})},'Log'),
window.currentMode==='standard'&&React.createElement('div',{className:'complex-final-board-heading'},
React.createElement('strong',null,'Final board'),React.createElement('span',null,'Review lane scores and hold any card to inspect its power changes and ability.'),
React.createElement('button',{id:'final-log',className:'btn secondary complex-final-log-button',onClick:()=>window.renderLog({open:true})},'View match log'))),
overrides.open===false?null:React.createElement(ComplexMatchLogDialog,{log:window.sampleLog,fallbackEvents:[],currentTurn:7,
onClose:()=>{window.dialogClosed++;window.renderLog({open:false})},...overrides})));
};
window.renderLog({open:false});
</script></body></html>`;

async function main() {
  const matchPage=require('node:fs').readFileSync(require('node:path').join(__dirname,'../src/pages/complex-match.tsx'),'utf8');
  assert.match(matchPage,/state\.phase === 'complete' && !match\.roguelite/,
    'Rogue Run final boards must omit the duplicate review panel; standard Complex Mode retains its mobile fallback.');
  const target = await (await fetch('http://127.0.0.1:9228/json/new?about:blank', { method: 'PUT' })).json();
  const tab = await browserTab(target.id);
  const errors = [];
  tab.onEvent(event => { if (event.method === 'Runtime.exceptionThrown') errors.push(event.params.exceptionDetails.exception?.description ?? event.params.exceptionDetails.text); });
  tab.route(async event => {
    if (new URL(event.request.url).pathname === path) {
      await tab.cmd('Fetch.fulfillRequest', { requestId: event.requestId, responseCode: 200,
        responseHeaders: [{ name: 'Content-Type', value: 'text/html' }], body: Buffer.from(html).toString('base64') });
    } else await tab.cmd('Fetch.continueRequest', { requestId: event.requestId });
  });
  await tab.cmd('Fetch.enable', { patterns: [{ urlPattern: `*${path}` }] });
  try {
    await tab.navigate(path);
    await tab.wait(`!!document.querySelector('#final-log')`);
    assert.equal(await tab.evaluate(`getComputedStyle(document.querySelector('#open-log')).display`), 'none');
    await tab.evaluate(`document.querySelector('#final-log').focus()`);
    await tab.click('#final-log');
    await tab.wait(`document.querySelectorAll('.cml-turn').length===7`);
    await tab.wait(`getComputedStyle(document.querySelector('.cml-dialog')).opacity==='1'`);
    assert.equal(await tab.evaluate(`document.querySelector('.cml-turn-badge').textContent`), 'Turn 7');
    assert.ok((await tab.evaluate(`document.querySelector('.cml-body').innerText`)).includes('11 → 14 Power (+3)'));
    const fits = () => tab.evaluate(`(()=>{const d=document.querySelector('.cml-dialog'),r=d.getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight&&r.left>=0&&r.right<=innerWidth&&d.scrollWidth<=d.clientWidth})()`);
    assert.equal(await fits(), true, 'Phone modal must stay within viewport');
    assert.equal(await tab.evaluate(`document.querySelector('.cml-body').scrollHeight>document.querySelector('.cml-body').clientHeight`), true);
    assert.equal(await tab.evaluate(`getComputedStyle(document.body).position==='fixed'||getComputedStyle(document.body).overflow==='hidden'`), true);
    const point = await tab.evaluate(`(()=>{const r=document.querySelector('.cml-body').getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height*.7}})()`);
    await tab.cmd('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
    await tab.cmd('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ ...point, id: 0 }] });
    for (let step = 1; step <= 12; step++) {
      await tab.cmd('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: point.x, y: point.y - step * 14, id: 0 }] });
      await tab.sleep(20);
    }
    await tab.cmd('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await tab.wait(`document.querySelector('.cml-body').scrollTop>30`);
    // Check keyboard trapping and close/focus restoration using browser input.
    await tab.evaluate(`document.querySelector('.cml-body').focus()`);
    await tab.cmd('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
    await tab.cmd('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
    assert.equal(await tab.evaluate(`document.activeElement.dataset.testid`), 'button-close-match-log');
    await tab.cmd('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await tab.wait(`!document.querySelector('.cml-dialog')`);
    assert.equal(await tab.evaluate(`document.activeElement.id`), 'final-log');
    assert.notEqual(await tab.evaluate(`getComputedStyle(document.body).position`), 'fixed');
    await tab.evaluate(`window.renderLog({open:true,log:[]})`);
    await tab.wait(`!!document.querySelector('[data-testid="text-match-log-empty"]')`);
    await tab.evaluate(`window.renderLog({open:true,log:undefined,fallbackEvents:['Earlier recorded action']})`);
    await tab.wait(`!!document.querySelector('[data-testid="text-match-log-limited"]')`);
    assert.ok((await tab.evaluate(`document.querySelector('.cml-body').innerText`)).includes('Earlier recorded action'));
    await tab.cmd('Emulation.setDeviceMetricsOverride', { width: 844, height: 390, deviceScaleFactor: 1, mobile: true });
    await tab.evaluate(`window.renderLog()`);
    await tab.sleep(250);
    assert.equal(await fits(), true, 'Landscape modal must stay within viewport');
    assert.notEqual(await tab.evaluate(`getComputedStyle(document.querySelector('#open-log')).display`), 'none');
    await tab.cmd('Emulation.setDeviceMetricsOverride', { width: 1280, height: 850, deviceScaleFactor: 1, mobile: false });
    await tab.sleep(150);
    assert.equal(await fits(), true, 'Desktop modal must stay within viewport');
    await tab.cmd('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    await tab.evaluate(`window.renderLog({open:false,roguelite:true})`);
    await tab.wait(`getComputedStyle(document.querySelector('#open-log')).display!=='none'`);
    assert.equal(await tab.evaluate(`!!document.querySelector('.complex-final-board-heading')`),false,
      'Rogue Run omits the extra final-board section.');
    await tab.click('#open-log');
    await tab.wait(`!!document.querySelector('.cml-dialog')`);
    await tab.click('[data-testid="button-close-match-log"]');
    await tab.wait(`!document.querySelector('.cml-dialog')`);
    assert.equal(await tab.evaluate(`getComputedStyle(document.querySelector('#open-log')).display!=='none'`),true,
      'The Rogue Run header Log remains visible after closing the match log.');
    assert.equal(errors.length, 0, errors.join('\n'));
    console.log('PASS: phone, landscape and desktop bounds; real touch scroll; turn grouping and values; focus trap, Escape and cleanup; empty and legacy history; standard final-board fallback; Rogue Run header Log without duplicate panel.');
  } finally {
    tab.close();
    await fetch(`http://127.0.0.1:9228/json/close/${target.id}`);
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
