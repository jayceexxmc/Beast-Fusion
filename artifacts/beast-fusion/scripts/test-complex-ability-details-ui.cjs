// Isolated real-component checks for full hand ability text and choice prompts.
const assert = require('node:assert/strict');
const { browserTab } = require('./browser-test-tools.cjs');
const path = '/__complex_ability_details_component_test';
const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body>
<div id="root"></div><script type="module">
import '/src/index.css'; import '/src/pages/complex-match.css';
import RefreshRuntime from '/@react-refresh'; RefreshRuntime.injectIntoGlobalHook(window);
window.$RefreshReg$=()=>{}; window.$RefreshSig$=()=>type=>type; window.__vite_plugin_react_preamble_installed__=true;
const [{default:React},{default:ReactDOM},{ComplexAbilityDetailsDialog}] = await Promise.all([
  import('/node_modules/.vite/deps/react.js'),import('/node_modules/.vite/deps/react-dom_client.js'),
  import('/src/components/complex-ability-details-dialog.tsx')]);
const root=ReactDOM.createRoot(document.getElementById('root'));
window.abilityText=Array.from({length:24},(_,index)=>
  'When this card is revealed, resolve the full ability instruction for step '+(index+1)+'.').join('\\n\\n')
  +'\\n\\nFinal instruction: choose which side receives the Egg.';
window.selectedSide='self';
window.renderAbility=(open=false)=>root.render(React.createElement(React.Fragment,null,
  React.createElement('main',{className:'complex-match is-immersive',style:{minHeight:'100dvh'}},
    React.createElement('button',{id:'read-ability',className:'complex-ability-details-trigger',onClick:()=>window.renderAbility(true)},'Read ability')),
  React.createElement(ComplexAbilityDetailsDialog,{
    open,onOpenChange:(next)=>window.renderAbility(next),abilityName:'Brooder',cardName:'Merganser',
    description:window.abilityText,choice:{label:'Choose which side gets the Egg',value:window.selectedSide,
      ariaLabel:'Choose Egg side',onChange:(value)=>{window.selectedSide=value;},
      options:[{value:'self',label:'Your side'},{value:'opponent',label:'Opponent side'}]}
  })));
window.renderAbility(false);
</script></body></html>`;

async function main() {
  const target = await (await fetch('http://127.0.0.1:9228/json/new?about:blank', { method: 'PUT' })).json();
  const tab = await browserTab(target.id);
  const errors = [];
  tab.onEvent(event => {
    if (event.method === 'Runtime.exceptionThrown') {
      errors.push(event.params.exceptionDetails.exception?.description ?? event.params.exceptionDetails.text);
    }
  });
  tab.route(async event => {
    if (new URL(event.request.url).pathname === path) {
      await tab.cmd('Fetch.fulfillRequest', {
        requestId: event.requestId, responseCode: 200,
        responseHeaders: [{ name: 'Content-Type', value: 'text/html' }],
        body: Buffer.from(html).toString('base64'),
      });
    } else await tab.cmd('Fetch.continueRequest', { requestId: event.requestId });
  });
  await tab.cmd('Fetch.enable', { patterns: [{ urlPattern: `*${path}` }] });
  const fits = () => tab.evaluate(`(()=>{const d=document.querySelector('[data-testid="dialog-complex-ability-details"]');
    if(!d)return {fits:false,missing:true};const r=d.getBoundingClientRect();return {fits:r.top>=0&&r.bottom<=innerHeight&&r.left>=0&&r.right<=innerWidth&&d.scrollWidth<=d.clientWidth,
      top:r.top,bottom:r.bottom,left:r.left,right:r.right,innerHeight,innerWidth,scrollWidth:d.scrollWidth,clientWidth:d.clientWidth,clientHeight:d.clientHeight,scrollHeight:d.scrollHeight};})()`);
  try {
    await tab.cmd('Emulation.setDeviceMetricsOverride', { width: 402, height: 874, deviceScaleFactor: 1, mobile: true });
    await tab.navigate(path);
    await tab.wait(`!!document.querySelector('#read-ability')`);
    assert.match(await tab.evaluate(`document.querySelector('#read-ability').textContent`), /Read ability/);
    await tab.click('#read-ability');
    await tab.wait(`!!document.querySelector('[data-testid="dialog-complex-ability-details"]')`);
    await tab.wait(`getComputedStyle(document.querySelector('[data-testid="dialog-complex-ability-details"]')).opacity==='1'`);
    const phoneBounds = await fits();
    assert.equal(phoneBounds.fits, true, `Phone dialog must fit the viewport: ${JSON.stringify(phoneBounds)}`);
    assert.ok((await tab.evaluate(`document.querySelector('[data-testid="text-complex-ability-details"]').textContent`)).includes('Final instruction'));
    assert.equal(await tab.evaluate(`document.querySelector('[data-testid="select-complex-ability-side-details"]').value`), 'self');
    assert.equal(await tab.evaluate(`(()=>{const d=document.querySelector('[data-testid="dialog-complex-ability-details"]');return d.scrollHeight>d.clientHeight})()`), true,
      'Long ability text must scroll inside the dialog');
    const point = await tab.evaluate(`(()=>{const d=document.querySelector('[data-testid="dialog-complex-ability-details"]'),r=d.getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height*.7}})()`);
    await tab.cmd('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
    await tab.cmd('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ ...point, id: 0 }] });
    for (let step = 1; step <= 12; step++) {
      await tab.cmd('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: point.x, y: point.y - step * 16, id: 0 }] });
      await tab.sleep(15);
    }
    await tab.cmd('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await tab.wait(`document.querySelector('[data-testid="dialog-complex-ability-details"]').scrollTop>30`);
    await tab.evaluate(`(()=>{const select=document.querySelector('[data-testid="select-complex-ability-side-details"]');select.value='opponent';select.dispatchEvent(new Event('change',{bubbles:true}));})()`);
    await tab.wait(`window.selectedSide==='opponent'`);
    await tab.evaluate(`window.renderAbility(false)`);
    await tab.cmd('Emulation.setDeviceMetricsOverride', { width: 844, height: 390, deviceScaleFactor: 1, mobile: true });
    await tab.evaluate(`window.renderAbility(true)`);
    await tab.wait(`!!document.querySelector('[data-testid="dialog-complex-ability-details"]')`);
    await tab.wait(`getComputedStyle(document.querySelector('[data-testid="dialog-complex-ability-details"]')).opacity==='1'`);
    const landscapeBounds = await fits();
    assert.equal(landscapeBounds.fits, true, `Short landscape dialog must fit the viewport: ${JSON.stringify(landscapeBounds)}`);
    await tab.evaluate(`(()=>{const d=document.querySelector('[data-testid="dialog-complex-ability-details"]');d.scrollTop=d.scrollHeight;})()`);
    assert.equal(await tab.evaluate(`(()=>{const d=document.querySelector('[data-testid="dialog-complex-ability-details"]'),s=document.querySelector('[data-testid="select-complex-ability-side-details"]'),dr=d.getBoundingClientRect(),sr=s.getBoundingClientRect();return sr.bottom<=dr.bottom+1})()`), true,
      'Choice prompt must be reachable at the end of the full text');
    assert.equal(errors.length, 0, errors.join('\\n'));
    console.log('PASS: full ability text and prompt scroll with touch; modal and choice fit phone and short landscape viewports.');
  } finally {
    tab.close();
    await fetch(`http://127.0.0.1:9228/json/close/${target.id}`);
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
