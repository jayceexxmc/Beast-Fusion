// Isolated component browser checks; no sign-in or real player activity.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
(async () => {
  const version = await (await fetch('http://localhost:9235/json/version')).json();
  const socket = new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  let next = 0; const waiting = new Map(), errors = [];
  socket.onmessage = event => {
    const message = JSON.parse(event.data);
    if (message.id) { const task = waiting.get(message.id); waiting.delete(message.id); message.error ? task.reject(Error(JSON.stringify(message.error))) : task.resolve(message.result); }
    if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails.exception?.description || message.params.exceptionDetails.text);
    if (message.method === 'Fetch.requestPaused') void send('Fetch.fulfillRequest', {
      requestId: message.params.requestId, responseCode: 200, responseHeaders: [{ name: 'Content-Type', value: 'text/html' }],
      body: Buffer.from('<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><main id="fixture"></main></body></html>').toString('base64'),
    }, message.sessionId);
  };
  function send(method, params = {}, sessionId) { return new Promise((resolve, reject) => { const id = ++next; waiting.set(id, { resolve, reject }); socket.send(JSON.stringify({ id, method, params, sessionId })); }); }
  const { browserContextId } = await send('Target.createBrowserContext');
  try {
    const { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId });
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    const cmd = (method, params = {}) => send(method, params, sessionId);
    const evaluate = async expression => {
      const result = await cmd('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
      return result.result.value;
    };
    const wait = async expression => { for (let i = 0; i < 100; i++) { if (await evaluate(expression)) return; await new Promise(r => setTimeout(r, 70)); } throw Error(`Timed out: ${expression}`); };
    await cmd('Page.enable'); await cmd('Runtime.enable');
    await cmd('Fetch.enable', { patterns: [{ urlPattern: '*__exploration_fixture*', requestStage: 'Request' }] });
    await cmd('Page.navigate', { url: 'http://localhost:19859/__exploration_fixture' });
    await wait(`document.readyState==='complete'&&!!document.querySelector('#fixture')`);
    await evaluate(`(async()=>{
      const refresh=await import('/@react-refresh');refresh.default.injectIntoGlobalHook(window);window.$RefreshReg$=()=>{};window.$RefreshSig$=()=>t=>t;window.__vite_plugin_react_preamble_installed__=true;
      const reactModule=await import('/node_modules/.vite/deps/react.js');const React=reactModule.default||reactModule;const client=await import('/node_modules/.vite/deps/react-dom_client.js');
      await import('/src/index.css');await import('/src/dark-theme.css');await import('/src/pages/care.css');
      const {CareExplorationChoice,availableExplorationTier}=await import('/src/components/care-exploration-choice.tsx');
      const {CareReward}=await import('/src/components/care-reward.tsx');
      const {requireDb}=await import('/src/lib/beast-db.ts');const {careAction}=await import('/src/lib/care-db.ts');
      const fixtureCards=Array.from({length:3},(_,i)=>({id:crypto.randomUUID(),name:'Owned animal '+i,shared_name:['Woodland Fox','River Otter','Golden Eagle'][i],element:'Earth',power:3,rarity:'common',category:'Animal',copies:1,species:'Fox',art_seed:i}));
      requireDb().rpc=async(name,args)=>{window.sent=args;return {data:{state:{active:null,pet_slots:[]},event:{kind:'card',message:'New animal friends came home.',new_card:fixtureCards[0],new_cards:fixtureCards}},error:null}};
      window.exerciseAction=async()=>{const result=await careAction('start_explore',{card_id:'fixture-pet',tier:availableExplorationTier(30,window.chosen)});window.normalized=result.event.new_cards;return result.event.new_cards.map(c=>c.name)};
      const root=(client.default||client).createRoot(document.querySelector('#fixture'));
      window.chosen='short';
      function Demo({level}){const [value,setValue]=React.useState('short');return React.createElement('section',{className:'care',style:{maxWidth:550,margin:'20px auto',padding:16}},
        React.createElement('section',{className:'care-act a-explore'},
          React.createElement('h3',null,'Explore'),React.createElement('p',null,'Choose an exploration length. Longer trips can bring home more animal friends.'),
          React.createElement(CareExplorationChoice,{level,value,disabled:false,id:'trip-choice',onChange:v=>{window.chosen=v;setValue(v)}}),
          React.createElement('p',null,'Long trips unlock at pet level 10. Deep trips unlock at pet level 30.')))}
      window.level=l=>root.render(React.createElement(Demo,{level:l}));
      window.rewards=()=>root.render(React.createElement('section',{className:'care',style:{maxWidth:550,margin:'20px auto',padding:16}},React.createElement(CareReward,{
        event:{kind:'card',message:'Your pet brought three new friends home.',new_card:normalized[0],new_cards:normalized},location:'explore',dismiss:()=>{},viewCrate:()=>{},
        renderArt:card=>React.createElement('div',{style:{width:62,height:62,background:'#427556',borderRadius:8}},card.element)
      })));
      level(9);
    })()`);
    await wait(`!!document.querySelector('#trip-choice')`);
    for (const [level, expected, locked] of [[9, 'short', 2], [10, 'long', 1], [30, 'deep', 0]]) {
      await evaluate(`level(${level})`);
      await wait(`document.querySelectorAll('#trip-choice option:disabled').length===${locked}`);
      await evaluate(`document.querySelector('#trip-choice').focus()`);
      await cmd('Input.dispatchKeyEvent', { type: 'keyDown', key: 'End', code: 'End' });
      await cmd('Input.dispatchKeyEvent', { type: 'keyUp', key: 'End', code: 'End' });
      await wait(`document.querySelector('#trip-choice').value==='${expected}'`);
    }
    assert.deepEqual(await evaluate('exerciseAction()'), ['Woodland Fox', 'River Otter', 'Golden Eagle']);
    assert.equal(await evaluate('sent.p_payload.tier'), 'deep');
    for (const width of [320, 390, 1280]) {
      await cmd('Emulation.setDeviceMetricsOverride', { width, height: 844, deviceScaleFactor: 1, mobile: false });
      assert.equal(await evaluate('document.documentElement.scrollWidth<=innerWidth+1'), true);
      if (width === 390) fs.writeFileSync('/tmp/exploration-choice-mobile.jpg', Buffer.from((await cmd('Page.captureScreenshot', { format: 'jpeg', quality: 75 })).data, 'base64'));
    }
    await cmd('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: false });
    await evaluate('rewards()');
    await wait(`document.querySelectorAll('[data-testid="list-care-random-cards"] .care-reward-item').length===3`);
    await wait(`getComputedStyle(document.querySelector('[data-testid="panel-care-event"]')).opacity==='1'`);
    assert.equal(await evaluate(`document.querySelectorAll('[data-testid="panel-care-event"] .care-reward-item').length`), 3, 'First reward rendered twice');
    assert.equal(await evaluate('document.documentElement.scrollWidth<=innerWidth+1'), true);
    fs.writeFileSync('/tmp/exploration-reward-mobile.jpg', Buffer.from((await cmd('Page.captureScreenshot', { format: 'jpeg', quality: 75 })).data, 'base64'));
    assert.deepEqual(errors, []);
    const page = fs.readFileSync(path.resolve(__dirname, '../src/pages/care.tsx'), 'utf8');
    assert.equal((page.match(/tier: availableExplorationTier/g) || []).length, 2, 'Main and roster starts must both send their selected tier');
    console.log('PASS: keyboard-selectable level-gated choices, main/roster payload wiring, all three normalized reward cards without duplication, and 320/390/1280px layout.');
  } finally { await send('Target.disposeBrowserContext', { browserContextId }); socket.close(); }
})().catch(error => { console.error(error); process.exit(1); });
