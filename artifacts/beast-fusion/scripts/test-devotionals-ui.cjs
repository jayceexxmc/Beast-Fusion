// Optional isolated browser fixture. Requires a local Chrome CDP endpoint.
// All auth, RPC and reading responses below are mocked in a NEW browser context;
// this never signs in, writes published content, or changes application auth.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const endpoint = process.argv[2] || 'http://localhost:9235';
const app = process.argv[3] || 'http://localhost:19859';
async function connection(url) {
  const socket = new WebSocket(url); await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  let next = 0; const waiting = new Map(), handlers = new Map();
  socket.onmessage = event => {
    const message = JSON.parse(event.data);
    if (message.id) { const task = waiting.get(message.id); if (task) { waiting.delete(message.id); message.error ? task.reject(Error(JSON.stringify(message.error))) : task.resolve(message.result); } }
    else handlers.get(message.method)?.(message.params, message.sessionId);
  };
  return {
    socket, on: (event, callback) => handlers.set(event, callback),
    send(method, params = {}, sessionId) { return new Promise((resolve, reject) => { const id = ++next; waiting.set(id, { resolve, reject }); socket.send(JSON.stringify({ id, method, params, sessionId })); }); },
  };
}
(async () => {
  const version = await (await fetch(`${endpoint}/json/version`)).json();
  const cdp = await connection(version.webSocketDebuggerUrl);
  const { browserContextId } = await cdp.send('Target.createBrowserContext');
  let session;
  try {
    const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank', browserContextId });
    session = (await cdp.send('Target.attachToTarget', { targetId, flatten: true })).sessionId;
    const send = (method, params) => cdp.send(method, params, session);
    const evaluate = async expression => {
      const result = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
      return result.result.value;
    };
    const wait = async expression => {
      for (let n = 0; n < 100; n++) { if (await evaluate(expression)) return; await new Promise(resolve => setTimeout(resolve, 100)); }
      throw Error(`Timed out: ${expression}`);
    };
    await send('Page.enable'); await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: false });
    const errors = [];
    cdp.on('Runtime.exceptionThrown', event => errors.push(event.exceptionDetails.exception?.description || event.exceptionDetails.text));
    cdp.on('Page.javascriptDialogOpening', () => void send('Page.handleJavaScriptDialog', { accept: true }));
    cdp.on('Fetch.requestPaused', event => {
      void send('Fetch.fulfillRequest', { requestId: event.requestId, responseCode: 200, responseHeaders: [{ name: 'Content-Type', value: 'text/html' }],
        body: Buffer.from('<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="fixture"></div></body></html>').toString('base64') });
    });
    await send('Fetch.enable', { patterns: [{ urlPattern: '*__devotional_fixture*', requestStage: 'Request' }] });
    await send('Page.navigate', { url: `${app}/__devotional_fixture` });
    await wait(`location.pathname==='/__devotional_fixture' && document.readyState==='complete'`);
    await evaluate(`(async()=>{
      const refresh=await import('/@react-refresh');refresh.default.injectIntoGlobalHook(window);
      window.$RefreshReg$=()=>{};window.$RefreshSig$=()=>t=>t;window.__vite_plugin_react_preamble_installed__=true;
      const React=(await import('/node_modules/.vite/deps/react.js')).default;
      const client=await import('/node_modules/.vite/deps/react-dom_client.js');const {createRoot}=client.default||client;
      await import('/src/index.css');await import('/src/dark-theme.css');
      const {requireDb}=await import('/src/lib/beast-db.ts');const db=requireDb();
      db.auth.getSession=async()=>({data:{session:{access_token:'isolated-fixture-only'}},error:null});
      window.calls=[];window.notices=[];window.documentFixture=null;
      window.completionFixture={};window.sharingFixture=false;window.completionAttempts=0;window.refreshCount=0;window.loseFirstCompletion=true;
      db.rpc=async(name,args={})=>{
        calls.push({name,args});
        const d=window.documentFixture;
        if(name==='bf_devotional_list'){
          const allEntries=d&&(args.p_admin||d.published)&&d.title.toLowerCase().includes((args.p_search||'').toLowerCase())?[{...d,author:d.author||'Unknown author',excerpt:d.body.slice(0,180),completed_at:completionFixture[d.id]?.completed_at||null}]:[];
          const entries=allEntries.filter(entry=>!args.p_author||entry.author===args.p_author);
          return {data:{entries:args.p_page?[]:entries,authors:[...new Set(allEntries.map(entry=>entry.author))],total:entries.length,page:args.p_page||0,page_size:7},error:null};
        }
        if(name==='bf_devotional_save'){
          window.documentFixture={id:args.p_id,title:args.p_title,body:args.p_body,published:args.p_published,author:args.p_author||'Unknown author',version:(d?.version||0)+1,updated_at:new Date().toISOString(),created_at:new Date().toISOString()};
          return {data:structuredClone(window.documentFixture),error:null};
        }
        if(name==='bf_devotional_get')return {data:structuredClone(d),error:null};
        if(name==='bf_devotional_delete'){window.documentFixture=null;return {data:{deleted:true},error:null};}
        if(name.includes('hub_appearance'))return {data:{seasonal_hubs:true,updated_at:new Date().toISOString()},error:null};
        return {data:null,error:{message:'Unrelated fixture service unavailable'}};
      };
      const originalFetch=window.fetch.bind(window);
      const book={id:'GEN',name:'Genesis',testament:'Old',chapter_count:2};
      const state={seconds:123,claims_until_crate:6,sealed_crates:0,active_elsewhere:false,book_id:'GEN',chapter:1,server_time:new Date().toISOString()};
      window.fetch=async(input,options={})=>{
        const url=String(input);
        if(url.includes('/beast/bible/')){
          const action=new URL(url,location.origin).pathname.split('/').pop();
          calls.push({name:action,args:options.body?JSON.parse(options.body):{}});
          let data=state,status=200;
          if(action==='books')data={books:[book],translation:'World English Bible (WEB)',source_url:'https://worldenglish.bible',copyright_notice:'Public domain',idle_seconds:90};
          if(action==='chapter')data={book,chapter:Number(new URL(url,location.origin).searchParams.get('chapter')||1),verses:Array.from({length:31},(_,i)=>({verse:i+1,text:'Fixture passage for checking the mobile reading layout and touch scrolling. '.repeat(3)})),translation:'World English Bible (WEB)',source_url:'https://worldenglish.bible',copyright_notice:'Public domain'};
          if(action==='devotional'||action==='random_devotional'){
            data=structuredClone(window.documentFixture);
            if(data?.published){data.reading_token=crypto.randomUUID();data.completed_at=completionFixture[data.id]?.completed_at||null;}
            else if(action==='devotional'){data={error:'Not published'};status=404;}else data=null;
            if(action==='random_devotional')data={devotional:data};
          }
          if(action==='devotional_progress'){
            const entries=Object.values(completionFixture).map(e=>({...e,available:documentFixture?.published&&documentFixture.id===e.devotional_id}));
            data={completed_count:entries.length,next_reward:(entries.length+1)*100,show_public:sharingFixture,entries,page:0};
          }
          if(action==='devotional_profile')data={completed_count:sharingFixture?Object.keys(completionFixture).length:null};
          if(action==='devotional_sharing'){sharingFixture=JSON.parse(options.body).enabled;data={show_public:sharingFixture};}
          if(action==='devotional_complete'){
            completionAttempts++;const args=JSON.parse(options.body);const old=completionFixture[args.devotional_id];
            const ordinal=Object.keys(completionFixture).length+1;
            data=old?{...old,already_completed:true}:{devotional_id:args.devotional_id,title:documentFixture.title,ordinal,coins:ordinal*100,account_xp:ordinal*100,completed_at:new Date().toISOString(),level_before:1,level_after:2,already_completed:false};
            completionFixture[args.devotional_id]=data;
            if(loseFirstCompletion){loseFirstCompletion=false;data={error:'Simulated lost completion response. Retry safely.'};status=503;}
          }
          if(action==='leaderboards'){data={error:'Unrelated fixture service unavailable'};status=503;}
          return new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json'}});
        }
        if(url.includes('/rest/v1/')||url.includes('/auth/v1/'))return new Response(JSON.stringify({message:'Blocked in isolated fixture'}),{status:403});
        return originalFetch(input,options);
      };
      const {AdminDevotionals}=await import('/src/components/admin-devotionals.tsx');
      const {BiblePage}=await import('/src/pages/bible.tsx');
      const {HubAppearanceProvider}=await import('/src/components/hub-appearance-provider.tsx');
      const {DevotionalProgress,DevotionalProfileCount}=await import('/src/components/devotional-progress.tsx');
      const root=createRoot(document.getElementById('fixture'));
      window.mount=mode=>root.render(React.createElement('main',{className:'main'},mode==='admin'?React.createElement(AdminDevotionals,{notify:text=>notices.push(text)}):mode==='profile'?React.createElement(DevotionalProgress,{userId:'10000000-0000-4000-8000-000000000001'}):mode==='public'?React.createElement(DevotionalProfileCount,{profileId:'10000000-0000-4000-8000-000000000002'}):React.createElement(HubAppearanceProvider,null,React.createElement(BiblePage,{userId:'10000000-0000-4000-8000-000000000001',refresh:()=>{refreshCount++;}}))));
      mount('admin');
    })()`);
    await wait(`!!document.querySelector('[data-testid="devotional-title-input"]')`);
    const title = 'A deeper study of faith, wisdom, perseverance and the passages that shape a life of service';
    await evaluate(`document.querySelector('[data-testid="devotional-title-input"]').focus()`);
    await send('Input.insertText', { text: title });
    await evaluate(`document.querySelector('[data-testid="devotional-author-input"]').focus()`);
    await send('Input.insertText', { text: 'Fixture author' });
    await evaluate(`document.querySelector('[data-testid="devotional-body-input"]').focus()`);
    await send('Input.insertText', { text: 'A long reflection.\n\n<script>window.unwanted=true</script>\n\n' + 'Study and reflect on these passages.\n\n'.repeat(2000) });
    await evaluate(`document.querySelector('[data-testid="devotional-save"]').click()`);
    await wait(`notices.includes('Devotional draft saved.')`);
    assert.equal(await evaluate('documentFixture.published'), false);
    assert.equal(await evaluate('documentFixture.body.includes("\\n\\n")'), true);
    await evaluate(`document.querySelector('.devotional-publish input').click();`);
    await evaluate(`document.querySelector('[data-testid="devotional-save"]').click()`);
    await wait(`notices.includes('Devotional published in the Bible Hub.')`);
    await evaluate(`mount('bible')`);
    await wait(`!!document.querySelector('[data-testid="button-reading-devotionals"]')`);
    // Mobile entry and non-native fullscreen fallback, including real touch scroll.
    await evaluate(`Object.defineProperty(document,'fullscreenEnabled',{configurable:true,value:false})`);
    await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
    for (const [width, height] of [[320, 740], [390, 844], [844, 390]]) {
      await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
      await wait(`!!document.querySelector('[data-testid="button-bible-mobile-reader"]')&&!document.querySelector('[data-testid="button-bible-mobile-reader"]').disabled`);
      await evaluate(`document.querySelector('[data-testid="button-bible-mobile-reader"]').scrollIntoView({block:'center'})`);
      const target = await evaluate(`(()=>{const r=document.querySelector('[data-testid="button-bible-mobile-reader"]').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`);
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', button: 'left', clickCount: 1, ...target });
      await send('Input.dispatchMouseEvent', { type: 'mouseReleased', button: 'left', clickCount: 1, ...target });
      await wait(`!!document.querySelector('[data-testid="bible-fullscreen-reader"]')`);
      assert.equal(await evaluate(`(()=>{const r=document.querySelector('[data-testid="bible-fullscreen-reader"]').getBoundingClientRect();return r.x===0&&r.y===0&&Math.abs(r.width-innerWidth)<1&&Math.abs(r.height-innerHeight)<1&&document.body.style.overflow==='hidden'})()`), true);
      assert.equal(await evaluate(`!!document.querySelector('[data-testid="list-bible-verses"]')`), true);
      assert.equal(await evaluate(`(()=>{const claim=document.querySelector('.bible-reading [data-testid="button-bible-claim-bottom"]');const heading=document.querySelector('[data-testid="text-bible-chapter-heading"]');return !!claim&&claim.getBoundingClientRect().bottom<=heading.getBoundingClientRect().top&&document.querySelectorAll('.bible-reading [data-testid="button-bible-claim-bottom"]').length===1})()`), true, 'Mobile reward claim must be above the Bible, with no duplicate reader claim');
      fs.writeFileSync(`/tmp/bible-mobile-claim-top-${width}.jpg`, Buffer.from((await send('Page.captureScreenshot', { format: 'jpeg', quality: 75 })).data, 'base64'));
      if (width === 390) {
        await evaluate(`document.querySelector('[aria-label="Next chapter"]').click()`);
        await wait(`document.querySelector('[data-testid="text-bible-chapter-heading"]')?.textContent==='Genesis 2'`);
      }
      const startY = Math.round(height * .8);
      await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: Math.round(width / 2), y: startY }] });
      for (let step = 1; step <= 10; step++) {
        await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: Math.round(width / 2), y: startY - step * 22 }] });
        await new Promise(resolve => setTimeout(resolve, 24));
      }
      await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await wait(`document.querySelector('.bible-fullscreen-content').scrollTop>100`);
      fs.writeFileSync(`/tmp/bible-mobile-fullscreen-${width}.jpg`, Buffer.from((await send('Page.captureScreenshot', { format: 'jpeg', quality: 75 })).data, 'base64'));
      if (width === 844) await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape' });
      else await evaluate(`document.querySelector('[data-testid="button-bible-exit-fullscreen"]').click()`);
      await wait(`!document.querySelector('[data-testid="bible-fullscreen-reader"]') && document.activeElement===document.querySelector('[data-testid="button-bible-mobile-reader"]')`);
      assert.equal(await evaluate(`document.querySelector('[data-testid="text-bible-reading-time"]').textContent`), '02:03');
    }
    await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: false });
    await evaluate(`document.querySelector('[data-testid="button-reading-devotionals"]').click()`);
     await wait(`!!document.querySelector('[data-testid="button-devotional-all-authors"]') && !document.querySelector('[data-testid="button-devotional-all-authors"]').disabled && !!document.querySelector('[data-testid="button-devotional-author"]')`);
     assert.equal(await evaluate(`document.querySelector('[data-testid="button-devotional-all-authors"]').textContent.trim()`), 'All authors');
     await evaluate(`document.querySelector('[data-testid="button-devotional-author"]').click()`);
     await wait(`!!document.querySelector('.devotional-entry')`);
     await evaluate(`document.querySelector('.devotional-author-heading button').click()`);
     await wait(`!!document.querySelector('[data-testid="button-devotional-all-authors"]') && !document.querySelector('[data-testid="button-devotional-all-authors"]').disabled`);
     await evaluate(`document.querySelector('[data-testid="button-devotional-all-authors"]').click()`);
    await wait(`!!document.querySelector('.devotional-entry')`);
    const before = await evaluate('calls.length');
    await evaluate(`document.querySelector('[data-testid="button-random-devotional"]').click()`);
    await wait(`!!document.querySelector('[data-testid="devotional-reader"]') && calls.slice(${before}).some(c=>c.name==='heartbeat'&&c.args.active&&c.args.has_text)`);
    const calls = await evaluate(`calls.slice(${before})`);
    assert(calls.findIndex(c => c.name === 'random_devotional') < calls.findIndex(c => c.name === 'heartbeat' && c.args.active && c.args.has_text));
    assert.equal(await evaluate(`document.querySelector('[data-testid="devotional-reader"] h2').textContent`), title);
    assert.equal(await evaluate('window.unwanted'), undefined);
    await evaluate(`document.querySelector('[data-testid="button-bible-fullscreen"]').click()`);
    await wait(`!!document.querySelector('[data-testid="bible-fullscreen-reader"]')`);
    assert.equal(await evaluate(`!!document.querySelector('[data-testid="bible-fullscreen-reader"] [data-testid="button-bible-claim-bottom"]')`), true);
    assert.equal(await evaluate(`!document.querySelector('.bible-fullscreen-steps') && document.querySelector('.bible-fullscreen-toolbar').getBoundingClientRect().height<140`), true);
    assert.equal(await evaluate('completionAttempts'), 0, 'Completion fired before reaching the bottom');
    await evaluate(`document.querySelector('[data-testid="devotional-end"]').scrollIntoView({block:'center'})`);
    await wait(`!!document.querySelector('[data-testid="devotional-end"] [role="alert"]')`);
    assert.equal(await evaluate('completionAttempts'), 1);
    await evaluate(`document.querySelector('[data-testid="devotional-end"] button').click()`);
    await wait(`document.querySelector('[data-testid="devotional-end"]').textContent.includes('Reward recorded: 100 coins + 100 account XP.') && document.querySelector('[data-testid="devotional-completed-count"]').textContent==='1'`);
    assert.equal(await evaluate('completionAttempts'), 2);
    assert.equal(await evaluate('Object.keys(completionFixture).length'), 1);
    assert.equal(await evaluate('refreshCount'), 1, 'Retry success did not refresh the account balances');
    fs.writeFileSync('/tmp/devotional-completion-mobile.jpg', Buffer.from((await send('Page.captureScreenshot', { format: 'jpeg', quality: 75 })).data, 'base64'));
    fs.writeFileSync('/tmp/devotionals-fullscreen.jpg', Buffer.from((await send('Page.captureScreenshot', { format: 'jpeg', quality: 75 })).data, 'base64'));
    assert.equal(await evaluate(`document.documentElement.scrollWidth<=innerWidth+1`), true,
      JSON.stringify(await evaluate(`({width:innerWidth,overflow:document.documentElement.scrollWidth,elements:Array.from(document.querySelectorAll('body *')).filter(e=>e.getBoundingClientRect().right>innerWidth+2).slice(0,12).map(e=>({tag:e.tagName,cls:e.className,right:e.getBoundingClientRect().right}))})`)));
    await evaluate(`document.querySelector('[data-testid="button-bible-exit-fullscreen"]').click()`);
    await wait(`!document.querySelector('[data-testid="bible-fullscreen-reader"]')`);
    await evaluate(`document.querySelector('.devotional-entry').click()`);
    await wait(`document.querySelector('[data-testid="devotional-end"]')?.textContent.includes('Devotional completed.')`);
    assert.equal(await evaluate('completionAttempts'), 2, 'Rereading requested another reward');
    for (const width of [390, 1280]) {
      await send('Emulation.setDeviceMetricsOverride', { width, height: 844, deviceScaleFactor: 1, mobile: false });
      await evaluate(`document.querySelector('[data-testid="bible-devotionals"]').scrollIntoView({block:'start'})`);
      await new Promise(resolve => setTimeout(resolve, 300));
      assert.equal(await evaluate('document.documentElement.scrollWidth<=innerWidth+1'), true);
      fs.writeFileSync(`/tmp/devotionals-${width}.jpg`, Buffer.from((await send('Page.captureScreenshot', { format: 'jpeg', quality: 75 })).data, 'base64'));
    }
    await evaluate(`document.querySelector('[data-testid="button-reading-bible"]').click()`);
    await wait(`!!document.querySelector('[data-testid="list-bible-verses"]')`);
    assert.equal(await evaluate(`document.querySelector('[data-testid="button-bible-claim-bottom"]').getBoundingClientRect().top>=document.querySelector('[data-testid="link-bible-source"]').getBoundingClientRect().bottom`), true, 'Desktop reader claim should remain below the Bible');
    assert.equal(await evaluate(`!!document.querySelector('[data-testid="devotional-reader"]')`), false);
    await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: false });
    await evaluate(`mount('profile');window.scrollTo(0,0)`);
    await wait(`document.querySelector('[data-testid="devotional-completed-count"]')?.textContent==='1'`);
    await evaluate(`document.querySelector('.devotional-progress-card summary').click()`);
    assert.equal(await evaluate(`document.querySelector('.devotional-history strong').textContent`), title);
    fs.writeFileSync('/tmp/devotional-profile-mobile.jpg', Buffer.from((await send('Page.captureScreenshot', { format: 'jpeg', quality: 75 })).data, 'base64'));
    await evaluate(`mount('public')`);
    await wait(`calls.filter(c=>c.name==='devotional_profile').length>0`);
    assert.equal(await evaluate(`!!document.querySelector('[data-testid="profile-devotional-count"]')`), false);
    await evaluate(`mount('profile')`);
    await wait(`!!document.querySelector('[data-testid="devotional-sharing"]')`);
    await evaluate(`document.querySelector('[data-testid="devotional-sharing"]').click()`);
    await wait('sharingFixture===true');
    await evaluate(`mount('public')`);
    await wait(`document.querySelector('[data-testid="profile-devotional-count"]')?.textContent.includes('1')`);
    await evaluate(`mount('admin')`);
    await wait(`!!document.querySelector('.devotional-entry')`);
    await evaluate(`document.querySelector('.devotional-entry').click()`);
    await wait(`document.querySelector('[data-testid="devotional-title-input"]').value.length>10`);
    await evaluate(`Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='Delete devotional').click()`);
    await wait(`notices.includes('Devotional deleted.')`);
    assert.equal(await evaluate('documentFixture'), null);
    assert.deepEqual(errors, []);
    console.log('PASS: random devotional, bottom-only completion, lost-response retry without duplicate reward, account refresh, history/profile sharing and reread protection; plus mobile Bible fullscreen and admin CRUD regression checks.');
  } finally {
    await cdp.send('Target.disposeBrowserContext', { browserContextId }); cdp.socket.close();
  }
})().catch(error => { console.error(error); process.exit(1); });
