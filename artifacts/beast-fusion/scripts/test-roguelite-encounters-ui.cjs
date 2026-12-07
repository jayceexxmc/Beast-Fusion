// Real component/browser checks; no application authentication bypass.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const nodePath = require('node:path');
const { spawn } = require('node:child_process');
const { browserTab } = require('./browser-test-tools.cjs');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const testPath = '/__rogue_encounters_component_test';
const html = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body><button id="outside">Shop</button><div id="root"></div><script type="module">
import '/src/index.css'; import '/src/pages/complex-mode.css'; import '/src/pages/complex-roguelite.css';
import RefreshRuntime from '/@react-refresh'; RefreshRuntime.injectIntoGlobalHook(window);
window.$RefreshReg$=()=>{}; window.$RefreshSig$=()=>type=>type; window.__vite_plugin_react_preamble_installed__=true;
const [{default:React},{default:ReactDOM},{RogueliteEncounterChoices},{EconomyProvider}]=await Promise.all([
import('/node_modules/.vite/deps/react.js'),import('/node_modules/.vite/deps/react-dom_client.js'),
import('/src/components/roguelite-encounter-choices.tsx'),import('/src/components/economy-provider.tsx')]);
const root=ReactDOM.createRoot(document.getElementById('root'));
window.dialogClosed=0; window.chosen=[]; window.retries=0;
window.fixtures=[
{id:'first',name:'Mossy Paws',avatar_path:'',archetype:'Moving Forest',difficulty:'Standard',boss:false,optional:false,rp_boost:10,bonus_coins:0,
relics:[],cursed_relics:[],pack_reward:{id:'wild_pack',name:'Wild Pack',kind:'pack',visual_id:'wild_pack'},event:null,
fusion_count:0,power_bonus:2,mythic_count:2},
{id:'second',name:'Twilight Hunter',avatar_path:'',archetype:'Predators and Prey',difficulty:'Hard',boss:false,optional:false,rp_boost:0,bonus_coins:200,
 relics:[{id:'skyfeather',name:'Skyfeather',description:'Air allies gain bonus Power.'}],cursed_relics:[],pack_reward:null,
 card_reward:{id:'public-card-id',name:'Blue-headed Bee-eater',rarity:'rare',power:7,elements:['Air'],complex_ability_id:'predator',image_path:null,category:'Animal'},
event:{id:'trophy',title:'A Trophy to Remember',description:'Receive a trophy for your collection.'},fusion_count:1,power_bonus:4,mythic_count:3},
{id:'boss',name:'The Elder of the Deep',avatar_path:'',archetype:'Ocean Dominion',difficulty:'Elite',boss:true,optional:true,rp_boost:25,bonus_coins:0,
relics:[],cursed_relics:[{id:'relic_blocker',name:'Relic Blocker',description:'Nullifies one of your relics at battle start.'}],
pack_reward:{id:'mythic_pack',name:'Mythic Pack',kind:'pack',visual_id:'mythic_pack'},event:null,
fusion_count:2,power_bonus:8,mythic_count:4}];
window.renderChoices=(overrides={})=>root.render(React.createElement(EconomyProvider,{
userId:'',isGuest:true,profileVersion:0,onCollectionChanged:()=>{},onCrateRevealPendingChange:()=>{},onCratePreloadFinishCards:()=>{}},
React.createElement(RogueliteEncounterChoices,{
 open:true,level:15,encounters:window.fixtures,loading:false,error:'',choosingId:null,ownerId:'test-player',
onChoose:e=>{window.chosen.push(e.id);window.renderChoices({choosingId:e.id})},
onRetry:()=>window.retries++,onClose:()=>window.dialogClosed++,...overrides})));
window.renderChoices();
</script></body></html>`;

async function main() {
  const matchRoute = fs.readFileSync(nodePath.join(__dirname, '../../api-server/src/routes/beast-complex-mode.ts'), 'utf8');
  const stateAction = matchRoute.slice(matchRoute.indexOf('if (action === "state")'));
  assert.match(stateAction, /const result = await view\(uid, match, true\)/,
    'The first requested match-state response must include the opening deck while its reveal is active.');
  const matchPage = fs.readFileSync(nodePath.join(__dirname, '../src/pages/complex-match.tsx'), 'utf8');
  const matchStyles = fs.readFileSync(nodePath.join(__dirname, '../src/pages/complex-match.css'), 'utf8');
  assert.ok(matchPage.includes('setOutcomeCelebration(outcome)'), 'A completed match must start its victory/defeat celebration.');
  assert.ok(matchPage.includes('setOutcomeAnimationFinishedMatchId(completedMatchId)'), 'The result animation must finish before marking it complete.');
  assert.ok(matchPage.includes('outcomeAnimationFinishedMatchId === match.match.id'), 'Continue must stay hidden until the result animation finishes.');
  assert.ok(matchStyles.includes('@keyframes complex-outcome-confetti-fall') && matchStyles.includes('@keyframes complex-defeat-message'),
    'Victory and defeat must retain their visible animation styles.');
  const profile = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'rogue-encounters-ui-'));
  const chrome = spawn('/repl/tools/bin/chromium', [
    '--headless', '--no-sandbox', '--disable-dev-shm-usage',
    '--remote-debugging-port=9228', `--user-data-dir=${profile}`, 'about:blank',
  ], { stdio: 'ignore' });
  let target;
  let tab;
  let stage = 'starting browser';
  const errors = [];
  try {
  let browserReady = false;
  for (let attempt = 0; attempt < 60; attempt += 1) {
    try { browserReady = (await fetch('http://127.0.0.1:9228/json/version')).ok; } catch {}
    if (browserReady) break;
    await sleep(250);
  }
  assert(browserReady, 'Chromium did not start for the mobile UI checks.');
  target = await (await fetch('http://127.0.0.1:9228/json/new?about:blank', { method: 'PUT' })).json();
  tab = await browserTab(target.id);
  tab.onEvent(event => { if (event.method === 'Runtime.exceptionThrown') errors.push(event.params.exceptionDetails.exception?.description ?? event.params.exceptionDetails.text); });
  tab.route(async event => {
    if (new URL(event.request.url).pathname === testPath) {
      await tab.cmd('Fetch.fulfillRequest', { requestId: event.requestId, responseCode: 200,
        responseHeaders: [{ name: 'Content-Type', value: 'text/html' }], body: Buffer.from(html).toString('base64') });
    } else await tab.cmd('Fetch.continueRequest', { requestId: event.requestId });
  });
  await tab.cmd('Fetch.enable', { patterns: [{ urlPattern: `*${testPath}` }] });
    stage = 'rendering encounter chooser';
    await tab.cmd('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    await tab.navigate(testPath);
    await tab.wait(`document.querySelectorAll('.rec-row').length===3`);
    await tab.wait(`getComputedStyle(document.querySelector('.rec-row')).opacity==='1'`);
    const text = await tab.evaluate(`document.querySelector('.rec-dialog').innerText`);
    for (const expected of ['Mossy Paws','Moving Forest','Wild Pack','A Trophy to Remember','Mythic Pack','Relic Blocker','Blue-headed Bee-eater','Unowned card on win','+25','+200 coins']) {
      assert.ok(text.toLowerCase().includes(expected.toLowerCase()), `Missing ${expected}`);
    }
    assert.equal(await tab.evaluate(`!!document.querySelector('[data-testid="reward-coins-first"]')`), false,
      'RP-eligible bots must not display a bonus coin offer.');
    assert.equal(await tab.evaluate(`document.querySelector('[data-testid="reward-coins-second"]')?.innerText.replace(/\\s+/g,' ').toLowerCase()`), 'bonus coins on win +200 coins',
      'An eligible bot must show the bonus coin amount before selection.');
    await tab.click('[data-testid="button-preview-rogue-card-reward-second"]');
    await tab.wait(`document.querySelector('[data-testid="dialog-reward-card-preview"]')?.getAttribute('data-state')==='open'`);
    const enlargedCardText = await tab.evaluate(`document.querySelector('[data-testid="dialog-reward-card-preview"]').innerText`);
    assert.ok(enlargedCardText.includes('Blue-headed Bee-eater'));
    assert.ok(enlargedCardText.toLowerCase().includes('complex mode ability'));
    assert.ok(enlargedCardText.includes('Gain +2 Power'));
    assert.deepEqual(await tab.evaluate('window.chosen'), [], 'Opening the card preview must not select the opponent');
    await tab.click('.reward-card-preview-back');
    await tab.wait(`!document.querySelector('[data-testid="dialog-reward-card-preview"]')`);
    assert.equal(await tab.evaluate(`(()=>{let r=document.querySelector('.rec-dialog').getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight&&r.left>=0&&r.right<=innerWidth})()`), true);
    assert.equal(await tab.evaluate(`document.querySelector('.rec-body').scrollHeight>document.querySelector('.rec-body').clientHeight`), true);
    // Trusted browser scrolling, not merely changing scrollTop in JavaScript.
    const point = await tab.evaluate(`(()=>{const r=document.querySelector('.rec-body').getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2}})()`);
    await tab.cmd('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
    await tab.cmd('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ ...point, id: 0 }] });
    for (let step = 1; step <= 12; step++) {
      await tab.cmd('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: point.x, y: point.y - step * 14, id: 0 }] });
      await tab.sleep(20);
    }
    await tab.cmd('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await tab.wait(`document.querySelector('.rec-body').scrollTop>50`);
    await tab.cmd('Page.captureScreenshot', { format: 'jpeg', quality: 85 }).then(({ data }) => fs.writeFileSync('/tmp/rogue-encounters-ui.jpg', Buffer.from(data, 'base64')));
    stage = 'confirming selected encounter';
    assert.equal(await tab.evaluate(`getComputedStyle(document.querySelector('[data-testid="button-select-rogue-encounter-boss"]')).backgroundColor`), 'rgb(212, 235, 114)',
      'Make opponent selection a bright, high-contrast button.');
    await tab.click('[data-testid="button-select-rogue-encounter-boss"]');
    assert.deepEqual(await tab.evaluate('window.chosen'), [], 'Selecting a bot must not start the battle');
    const confirmation = await tab.evaluate(`(()=>{const b=document.querySelector('[data-testid="button-rogue-encounter-confirm"]');if(!b)return null;const r=b.getBoundingClientRect(),s=getComputedStyle(b);return{text:b.innerText,rect:[r.left,r.top,r.right,r.bottom],background:s.backgroundColor,color:s.color,viewport:innerHeight}})()`);
    assert.ok(confirmation?.text.includes('Confirm fight')&&confirmation.rect[2]>confirmation.rect[0]&&confirmation.rect[3]-confirmation.rect[1]>=44&&confirmation.rect[1]>=0&&confirmation.rect[3]<=confirmation.viewport&&confirmation.background==='rgb(212, 235, 114)'&&confirmation.color==='rgb(24, 37, 26)',
      `Keep the bright fight confirmation large and visible: ${JSON.stringify(confirmation)}`);
    await tab.click('[data-testid="button-rogue-encounter-confirm"]');
    assert.deepEqual(await tab.evaluate('window.chosen'), ['boss']);
    assert.equal(await tab.evaluate(`Array.from(document.querySelectorAll('.rec-dialog button')).every(b=>b.disabled)`), true);
    await tab.cmd('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape' });
    assert.equal(await tab.evaluate('window.dialogClosed'), 0);
    await tab.evaluate(`window.renderChoices({encounters:[],error:'Temporary connection failure'})`);
    await tab.click('[data-testid="button-rogue-encounters-retry"]');
    assert.equal(await tab.evaluate('window.retries'), 1);
    await tab.evaluate(`window.renderChoices({encounters:[window.fixtures[2]]})`);
    await tab.wait(`document.querySelector('#rec-title').textContent==='The Boss awaits'`);
    await tab.click('[data-testid="button-rogue-encounters-back"]');
    assert.equal(await tab.evaluate('window.dialogClosed'), 1);
    await tab.evaluate(`window.renderChoices({open:false})`);
    await tab.wait(`!document.querySelector('.rec-backdrop')`);
    assert.equal(await tab.evaluate(`document.body.style.overflow`), '');
    await tab.cmd('Emulation.setDeviceMetricsOverride', { width: 390, height: 700, deviceScaleFactor: 1, mobile: true });
    stage = 'checking upgrade confirmation';
    await tab.evaluate(`(()=>{
      const backdrop=document.createElement('div');
      backdrop.className='rogue-upgrade-confirm-backdrop';
      backdrop.innerHTML='<section class="rogue-upgrade-confirm" role="dialog"><div class="rogue-upgrade-confirm-heading"><div><div>Confirm run upgrade</div><h2>Power +1</h2></div></div><div class="rogue-upgrade-confirm-scroll"><div class="rogue-upgrade-confirm-card">Card details</div><div style="height:1200px"></div></div><div class="rogue-upgrade-confirm-actions"><button class="rogue-btn" data-testid="fixture-upgrade-confirm">Confirm · 10 RP</button></div></section>';
      document.body.appendChild(backdrop);
      return true;
    })()`);
    const upgradeButtonStyle = await tab.evaluate(`(()=>{const d=document.querySelector('.rogue-upgrade-confirm');const c=d.querySelector('.rogue-upgrade-confirm-scroll');const b=d.querySelector('[data-testid="fixture-upgrade-confirm"]');const s=getComputedStyle(b);return{scrollable:c.scrollHeight>c.clientHeight,background:s.backgroundColor,color:s.color,height:b.getBoundingClientRect().height}})()`);
    assert.deepEqual(upgradeButtonStyle, { scrollable: true, background: 'rgb(212, 235, 114)', color: 'rgb(24, 37, 26)', height: 44 },
      'Give the upgrade confirmation a bright fill and readable text.');
    await tab.evaluate(`document.querySelector('.rogue-upgrade-confirm-scroll').scrollTop=1200`);
    assert.equal(await tab.evaluate(`(()=>{const d=document.querySelector('.rogue-upgrade-confirm').getBoundingClientRect();const b=document.querySelector('[data-testid="fixture-upgrade-confirm"]').getBoundingClientRect();return b.height>0&&b.top>=d.top&&b.bottom<=d.bottom&&b.top>=0&&b.bottom<=innerHeight})()`), true);
    for (const [width, height] of [[320, 568], [360, 640], [390, 700]]) {
      await tab.cmd('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: true });
      await tab.sleep(100);
      const geometry = await tab.evaluate(`(()=>{const d=document.querySelector('.rogue-upgrade-confirm').getBoundingClientRect();const b=document.querySelector('[data-testid="fixture-upgrade-confirm"]').getBoundingClientRect();return{visible:d.top>=0&&d.bottom<=innerHeight&&b.top>=d.top&&b.bottom<=d.bottom&&b.height>=44,dialog:[d.top,d.bottom],button:[b.top,b.bottom],viewport:innerHeight}})()`);
      assert.equal(geometry.visible, true, `Upgrade confirmation remains visible at ${width}x${height}: ${JSON.stringify(geometry)}`);
    }
    await tab.evaluate(`document.querySelector('.rogue-upgrade-confirm-backdrop').remove()`);
    await tab.evaluate(`window.renderChoices()`);
    stage = 'checking phone-sized opponent confirmations';
    await tab.wait(`!!document.querySelector('.rec-dialog')`);
    for (const [width, height] of [[320, 568], [360, 640], [390, 700]]) {
      stage = `phone ${width}x${height}: resizing`;
      await tab.cmd('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: true });
      await tab.sleep(100);
      stage = `phone ${width}x${height}: selecting opponent`;
      await tab.click('[data-testid="button-select-rogue-encounter-boss"]');
      stage = `phone ${width}x${height}: measuring confirmation`;
       assert.equal(await tab.evaluate(`(()=>{const d=document.querySelector('.rec-dialog').getBoundingClientRect();const button=document.querySelector('.rec-sticky-confirm');if(!button)return false;const b=button.getBoundingClientRect();return d.top>=0&&d.bottom<=innerHeight&&b.top>=d.top&&b.bottom<=d.bottom&&b.top>=0&&b.bottom<=innerHeight&&b.height>=44&&getComputedStyle(button).backgroundColor==='rgb(212, 235, 114)'})()`), true,
        `Opponent confirmation remains visible at ${width}x${height}`);
      stage = `phone ${width}x${height}: closing chooser`;
      await tab.evaluate(`window.renderChoices({open:false})`);
      await tab.wait(`!document.querySelector('.rec-backdrop')`);
      stage = `phone ${width}x${height}: reopening chooser`;
      await tab.evaluate(`window.renderChoices()`);
      await tab.wait(`!!document.querySelector('.rec-dialog')`);
    }
    assert.deepEqual(errors, []);
    console.log('Passed mobile encounter and confirmation-control checks: opening-deck projection, card/relic rewards, touch scrolling, visible fight confirmation, upgrade footer visibility, retry, and scroll-lock cleanup.');
  } catch (error) {
    error.message += `\nFailed at: ${stage}\nBrowser errors: ${errors.join('; ')}\nVisible text: ${tab ? await tab.evaluate('document.body.innerText').catch(() => 'unavailable') : 'unavailable'}`;
    throw error;
  } finally {
    tab?.close();
    if (target?.id) await fetch(`http://127.0.0.1:9228/json/close/${target.id}`).catch(() => undefined);
    chrome.kill('SIGTERM');
    await Promise.race([new Promise(resolve => chrome.once('exit', resolve)), sleep(1000)]);
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
