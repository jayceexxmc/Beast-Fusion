const assert = require('node:assert/strict');
const { browserTab } = require('./browser-test-tools.cjs');

const path = '/__card_finish_reward_notice_test';
const html = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body><div id="root"></div><script type="module">
import '/src/index.css'; import '/src/pages/economy.css';
import RefreshRuntime from '/@react-refresh'; RefreshRuntime.injectIntoGlobalHook(window);
window.$RefreshReg$=()=>{}; window.$RefreshSig$=()=>type=>type; window.__vite_plugin_react_preamble_installed__=true;
const [{default:React},{default:ReactDOM},{CardFinishRewardNotice},{RewardCardPreview},{SpecimenCard}]=await Promise.all([
  import('/node_modules/.vite/deps/react.js'),
  import('/node_modules/.vite/deps/react-dom_client.js'),
  import('/src/components/card-finish-reward-notice.tsx'),
  import('/src/components/reward-card-preview.tsx'),
  import('/src/components/specimen-card.tsx'),
]);
const root=ReactDOM.createRoot(document.getElementById('root'));
const golden={id:'golden-fakimal',name:'Golden Fakimal',element:'Earth',power:4,rarity:'rare',category:'Fakimal',is_golden:true,image_path:null,art_seed:17};
const monochrome={id:'monochrome-fakimal',name:'Monochrome Fakimal',element:'Water',power:5,rarity:'legendary',category:'Fakimal',is_monochrome:true,image_path:null,art_seed:18};
const normal={id:'normal-fakimal',name:'Normal Fakimal',element:'Air',power:3,rarity:'common',category:'Fakimal',image_path:null,art_seed:19};
window.renderNotice=()=>root.render(React.createElement(React.Fragment,null,
  React.createElement(CardFinishRewardNotice,{awards:[
    {cardId:golden.id,finish:'golden',name:golden.name,copies:1,card:golden},
    {cardId:monochrome.id,finish:'monochrome',name:monochrome.name,copies:1,card:monochrome},
  ],onClose:()=>{}}),
  React.createElement('div',{id:'normal-fakimal-shop-reward'},
    React.createElement(RewardCardPreview,{item:normal,showFinishStamp:true,testId:'button-normal-fakimal-shop-preview'},
      React.createElement(SpecimenCard,{item:normal,showFinishStamp:true,testId:'card-normal-fakimal-shop-reward'})))
));
window.renderNotice();
</script></body></html>`;

async function main() {
  const target = await (await fetch('http://127.0.0.1:9228/json/new?about:blank', { method: 'PUT' })).json();
  const tab = await browserTab(target.id);
  const errors = [];
  tab.onEvent((event) => {
    if (event.method === 'Runtime.exceptionThrown') {
      errors.push(event.params.exceptionDetails.exception?.description ?? event.params.exceptionDetails.text);
    }
  });
  tab.route(async (event) => {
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
    await tab.cmd('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    await tab.navigate(path);
    try {
      await tab.wait(`document.querySelectorAll('.card-finish-reward-preview .specimen').length===2
        && document.querySelector('[data-testid="button-fakimal-finish-preview-golden-fakimal"]')
        && document.querySelector('[data-testid="button-fakimal-finish-preview-monochrome-fakimal"]')
        && document.querySelector('[data-testid="card-normal-fakimal-shop-reward"]')`);
    } catch (error) {
      const diagnostics = await tab.evaluate(`({body:document.body?.innerText,notice:!!document.querySelector('.card-finish-reward-notice')})`).catch(() => null);
      throw new Error(`${error.message}; browser errors: ${errors.join(' | ') || 'none'}; page: ${JSON.stringify(diagnostics)}`);
    }
    const result = await tab.evaluate(`(()=>{
      const golden=document.querySelector('.card-finish-reward-preview .specimen.is-golden');
      const mono=document.querySelector('.card-finish-reward-preview .specimen.is-monochrome');
      const normal=document.querySelector('#normal-fakimal-shop-reward .specimen');
      const goldBorder=golden&&getComputedStyle(golden).borderTopColor;
      const monoBorder=mono&&getComputedStyle(mono).borderTopColor;
      const goldArt=golden&&golden.querySelector('.proc-art');
      const monoArt=mono&&mono.querySelector('.proc-art');
      return {
        goldenArt:Boolean(goldArt&&getComputedStyle(goldArt).filter.includes('sepia')),
        monochromeArt:Boolean(monoArt&&getComputedStyle(monoArt).filter.includes('grayscale')),
        raritySymbols:Array.from(document.querySelectorAll('.card-finish-reward-preview .card-rarity-corner')).every(node=>node.children.length>0),
        goldenBorder:goldBorder,
        monochromeBorder:monoBorder,
        normalHasFinish:Boolean(normal&&(normal.classList.contains('is-golden')||normal.classList.contains('is-monochrome')
          ||normal.querySelector('.golden-finish-label,.monochrome-finish-label,.specimen-finish-stamp'))),
        collectionLabels:Array.from(document.querySelectorAll('.card-finish-reward-card-copy')).every(node=>node.innerText.includes('Added to your collection')),
        popupVisible:(()=>{const r=document.querySelector('.card-finish-reward-notice').getBoundingClientRect();return r.width>0&&r.height>0&&r.left>=0&&r.right<=innerWidth})(),
      };
    })()`);
    assert.equal(result.goldenArt, true, 'Golden reward artwork should use the gold finish filter');
    assert.equal(result.monochromeArt, true, 'Monochrome reward artwork should use grayscale');
    assert.equal(result.raritySymbols, true, 'Both card previews should keep their rarity symbols');
    assert.equal(result.goldenBorder, 'rgb(213, 166, 47)');
    assert.equal(result.monochromeBorder, 'rgb(23, 25, 29)');
    assert.equal(result.normalHasFinish, false, 'Normal Fakimal rewards must not acquire a finish');
    assert.equal(result.collectionLabels, true);
    assert.equal(result.popupVisible, true);

    await tab.evaluate(`document.querySelector('[data-testid="button-fakimal-finish-preview-golden-fakimal"]').click()`);
    await tab.wait(`document.querySelector('.reward-card-preview-dialog[data-state="open"] .specimen.is-golden.rarity-rare')`);
    const goldenLarge = await tab.evaluate(`(()=>{
      const card=document.querySelector('.reward-card-preview-dialog[data-state="open"] .specimen');
      return {title:document.querySelector('.reward-card-preview-dialog [data-testid="dialog-title"]')?.textContent,
        stamp:card?.querySelector('.specimen-finish-stamp-golden')?.textContent,
        rarity:card?.querySelector('.card-rarity-corner')?.textContent,
        className:card?.className};
    })()`);
    assert.match(goldenLarge.className, /rarity-rare/);
    assert.equal(goldenLarge.stamp, 'GOLDEN');
    assert.match(goldenLarge.rarity.toLowerCase(), /rare/);
    await tab.evaluate(`document.querySelector('.reward-card-preview-dialog[data-state="open"] .reward-card-preview-back').click()`);
    await tab.wait(`!document.querySelector('.reward-card-preview-dialog[data-state="open"]')`);
    await tab.evaluate(`document.querySelector('[data-testid="button-fakimal-finish-preview-monochrome-fakimal"]').click()`);
    await tab.wait(`document.querySelector('.reward-card-preview-dialog[data-state="open"] .specimen.is-monochrome.rarity-legendary')`);
    const monochromeLarge = await tab.evaluate(`(()=>{
      const card=document.querySelector('.reward-card-preview-dialog[data-state="open"] .specimen');
      return {stamp:card?.querySelector('.specimen-finish-stamp-monochrome')?.textContent,
        rarity:card?.querySelector('.card-rarity-corner')?.textContent,
        className:card?.className};
    })()`);
    assert.match(monochromeLarge.className, /rarity-legendary/);
    assert.equal(monochromeLarge.stamp, 'MONOCHROME');
    assert.match(monochromeLarge.rarity.toLowerCase(), /legendary/);
    assert.deepEqual(errors, []);
    console.log('Passed: Golden and Monochrome Fakimal rewards enlarge with the granted finish and rarity; normal Fakimal rewards stay unchanged.');
  } finally {
    await tab.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
