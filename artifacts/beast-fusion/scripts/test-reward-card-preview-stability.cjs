const assert = require('node:assert/strict');
const { browserTab } = require('./browser-test-tools.cjs');

const path = '/__reward_card_preview_stability_test';
const html = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body><div id="root"></div><script type="module">
import '/src/index.css';
import '/src/components/card-rarity-frames.css';
import RefreshRuntime from '/@react-refresh'; RefreshRuntime.injectIntoGlobalHook(window);
window.$RefreshReg$=()=>{}; window.$RefreshSig$=()=>type=>type; window.__vite_plugin_react_preamble_installed__=true;
const [{default:React},{default:ReactDOM},{RewardCardPreview},{SpecimenCard}]=await Promise.all([
  import('/node_modules/.vite/deps/react.js'),
  import('/node_modules/.vite/deps/react-dom_client.js'),
  import('/src/components/reward-card-preview.tsx'),
  import('/src/components/specimen-card.tsx'),
]);
const item={id:'preview-mythic-fixture',name:'Mythic Frame Fixture',element:'Earth',power:7,rarity:'mythical',category:'Animal',art_seed:413,copies:1};
const root=ReactDOM.createRoot(document.getElementById('root'));
const small=React.createElement(SpecimenCard,{item,testId:'small-preview-card',alwaysShowEffects:true});
const large=React.createElement(SpecimenCard,{item,testId:'large-preview-card',alwaysShowEffects:true,showMythicSweep:false});
root.render(React.createElement(RewardCardPreview,{
  item,
  largePreview:large,
  showComplexAbilityFooter:true,
  testId:'button-preview-mythic',
  children:small,
}));
</script></body></html>`;

async function inspectPreview(tab, expectedAnimation) {
  await tab.wait(`(()=>{const dialog=document.querySelector('[data-testid="dialog-reward-card-preview"]');return dialog?.getAttribute('data-state')==='open'&&!!dialog.querySelector('.reward-card-preview-large .specimen')})()`);
  await tab.sleep(180);
  const state=await tab.evaluate(`(()=>{
    const dialog=document.querySelector('[data-testid="dialog-reward-card-preview"]');
    const card=dialog?.querySelector('.reward-card-preview-large .specimen.rarity-mythical');
    if(!dialog||!card) return null;
    const frame=getComputedStyle(card,'::after');
    const art=card.querySelector('.creature-art');
    const artRect=art?.getBoundingClientRect();
    return {
      dialogState:dialog.getAttribute('data-state'),
      dialogAnimation:getComputedStyle(dialog).animationName,
      frameContent:frame.content,
      frameBackground:frame.backgroundImage,
      frameAnimation:frame.animationName,
      effectsVisible:card.getAttribute('data-card-effects-visible'),
      cardWidth:card.getBoundingClientRect().width,
      artWidth:artRect?.width??0,
      artHeight:artRect?.height??0,
    };
  })()`);
  assert(state, 'The enlarged card should remain mounted while the preview is open.');
  assert.equal(state.dialogState,'open');
  assert.equal(state.dialogAnimation,expectedAnimation,'The dialog should use the stable opacity-only transition.');
  assert.notEqual(state.frameContent,'none','The Mythic rarity border must remain visible.');
  assert.match(state.frameBackground,/conic-gradient/i,'The full rainbow rarity styling must remain visible.');
  assert.equal(state.frameAnimation,'none','The enlarged frame must not rotate through a composited scale transition.');
  assert.equal(state.effectsVisible,'true','Card effects must be visible immediately in the enlarged preview.');
  assert(state.cardWidth>0&&state.artWidth>0&&state.artHeight>0,'The enlarged card and its artwork must stay visible.');
}

async function main() {
  const target=await (await fetch('http://127.0.0.1:9228/json/new?about:blank',{method:'PUT'})).json();
  const tab=await browserTab(target.id);
  const errors=[];
  tab.onEvent(event=>{
    if(event.method==='Runtime.exceptionThrown') errors.push(event.params.exceptionDetails.exception?.description??event.params.exceptionDetails.text);
  });
  tab.route(async event=>{
    if(new URL(event.request.url).pathname===path) {
      await tab.cmd('Fetch.fulfillRequest',{
        requestId:event.requestId,
        responseCode:200,
        responseHeaders:[{name:'Content-Type',value:'text/html'}],
        body:Buffer.from(html).toString('base64'),
      });
    } else await tab.cmd('Fetch.continueRequest',{requestId:event.requestId});
  });
  await tab.cmd('Fetch.enable',{patterns:[{urlPattern:`*${path}`}]});
  try {
    await tab.navigate(path);
    await tab.wait(`!!document.querySelector('[data-testid="button-preview-mythic"]')`);
    await tab.click('[data-testid="button-preview-mythic"]');
    await inspectPreview(tab,'reward-card-preview-fade-in');

    await tab.click('.reward-card-preview-back');
    await tab.wait(`!document.querySelector('[data-testid="dialog-reward-card-preview"]')`);
    await tab.click('[data-testid="button-preview-mythic"]');
    await inspectPreview(tab,'reward-card-preview-fade-in');

    await tab.click('.reward-card-preview-back');
    await tab.wait(`!document.querySelector('[data-testid="dialog-reward-card-preview"]')`);
    await tab.evaluate(`document.documentElement.setAttribute('data-motion-effects','reduced')`);
    await tab.click('[data-testid="button-preview-mythic"]');
    await inspectPreview(tab,'none');
    assert.deepEqual(errors,[]);
    console.log('Passed: Mythic preview remains stable through quick open, close, reopen, and reduced-motion transitions.');
  } finally {
    await tab.close();
  }
}

main().catch(error=>{
  console.error(error);
  process.exitCode=1;
});
