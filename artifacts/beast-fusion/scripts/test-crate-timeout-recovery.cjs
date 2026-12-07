const assert = require('node:assert/strict');
const fs = require('node:fs');
const { browserTab } = require('./browser-test-tools.cjs');
const { testCrateTwoTabs } = require('./test-crate-two-tabs.cjs');
const port = Number(process.env.BROWSER_PORT || 9235);
(async () => {
  let browser, target;
  try {
    target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json();
    browser = await browserTab(target.id, port);
    await browser.cmd('Network.enable');
    await browser.cmd('Network.setBlockedURLs', { urls: ['https://*'] });
    await browser.navigate('/login');
    await browser.wait("!!document.querySelector('#root input[type=password]')");
    await browser.evaluate(`(async()=>{
      const React = (await import('/node_modules/.vite/deps/react.js')).default;
      const dom = await import('/node_modules/.vite/deps/react-dom_client.js');
      const { createRoot } = dom.default ?? dom;
      const { requireDb } = await import('/src/lib/beast-db.ts');
      const { EconomyProvider } = await import('/src/components/economy-provider.tsx');
      const { CrateInventoryTab } = await import('/src/components/crate-inventory-tab.tsx');
      const { uncertainEconomyOutcome, economyErrorMessage } = await import('/src/lib/economy-errors.ts');
      window.qa = { calls: [], notices: [], mode: 'sql', errors: [], uncertainEconomyOutcome, economyErrorMessage };
      addEventListener('error',e=>qa.errors.push(e.message));
      addEventListener('unhandledrejection',e=>qa.errors.push(String(e.reason)));
      const db = requireDb();
      const offer = {key:'mythic',name:'Mythical Crate',cost:1500,card_count:5,catalog_size:100,element:null,available:true,unavailable_reason:null,odds:[]};
      const state = () => ({balance:1000,server_time:new Date().toISOString(),crate_inventory:{mythic:qa.stock},
        hourly:{amount:100,available:true,next_at:null},daily:{amount:100,available:true,next_at:new Date().toISOString()},
        level_reward:100,match_rewards:{win:50,battle_royale_win:50,loss:5,draw:10},crate:{...offer,key:'wild'},crates:[offer],events:[],openings:[]});
      db.rpc = async(name,args)=>{
        if(name==='bf_economy_state')return{data:state(),error:null};
        if(name==='bf_open_crate_inventory'){
          qa.calls.push(args);
          if(qa.calls.length===1)return{data:null,error:{code:qa.mode==='sql'?'57014':'',message:qa.mode==='sql'?'canceling statement due to statement timeout':'Failed to fetch'}};
          qa.stock-=args.p_quantity;
          const openings=Array.from({length:args.p_quantity},(_,i)=>({id:'receipt-'+i,request_id:args.p_request,cost:0,created_at:new Date().toISOString(),crate_key:'mythic',
            cards:Array.from({length:5},(_,j)=>({id:'card-'+i+'-'+j,name:'Fixture animal',owner_id:'qa',element:'Earth',power:2,rarity:'common',category:'Animal',copies:1,created_at:new Date().toISOString()}))}));
          return{data:{state:state(),opening:openings.at(-1),openings,change:{kind:'crate_open',amount:0,already_applied:false}},error:null};
        }
        throw Error('Unexpected RPC '+name);
      };
      const channel={on(){return this},subscribe(){return this}};
      db.channel=()=>channel;db.removeChannel=async()=>{};
      const svg='data:image/svg+xml;base64,'+btoa('<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><rect width="100" height="100" fill="#8c6b39"/></svg>');
      db.storage.from=()=>({createSignedUrl:async()=>({data:{signedUrl:svg},error:null})});
      const host=document.createElement('main');host.style.cssText='max-width:600px;padding:20px;margin:auto';
      document.body.replaceChildren(host);
      const root=createRoot(host);
      qa.mount=(mode)=>{qa.calls=[];qa.notices=[];qa.mode=mode;qa.stock=10;
        root.render(React.createElement(EconomyProvider,{key:mode,userId:'crate-fixture-'+mode,onCollectionChanged:()=>{}},
          React.createElement(CrateInventoryTab,{offers:[offer],notify:message=>qa.notices.push(message)})));};
      qa.mount('sql');
    })()`);
    await browser.wait("!!document.querySelector('[data-testid=collection-open-batch-mythic]')");
    await browser.click('[data-testid=collection-open-batch-mythic]');
    await browser.wait('qa.notices.length === 1');
    const sql = await browser.evaluate("({calls:qa.calls,notices:qa.notices,keys:Object.keys(sessionStorage).filter(k=>k.startsWith('bf:econ:crate-fixture-sql:'))})");
    assert.equal(sql.calls[0].p_quantity, 10);
    assert.equal(sql.keys.length, 0, 'Confirmed transaction rollback must clear the old bulk retry');
    assert(sql.notices[0].includes('statement timeout'), 'Show the actual Supabase error, not a generic toast');
    await browser.click('[data-testid=collection-open-one-mythic]');
    await browser.wait('qa.calls.length === 2 && qa.stock === 9');
    const one = await browser.evaluate('qa.calls[1]');
    assert.equal(one.p_quantity, 1);
    assert.notEqual(one.p_request, sql.calls[0].p_request);
    await browser.evaluate("qa.mount('network')");
    await browser.wait("!!document.querySelector('[data-testid=collection-open-batch-mythic]')");
    await browser.click('[data-testid=collection-open-batch-mythic]');
    await browser.wait('qa.notices.length === 1');
    const prior = await browser.evaluate('qa.calls[0]');
    await browser.click('[data-testid=collection-open-one-mythic]');
    await browser.wait('qa.calls.length === 2');
    const replay = await browser.evaluate('qa.calls[1]');
    assert.deepEqual(replay, prior, 'Unknown network outcome must still replay the same ID and quantity');
    assert.equal(await browser.evaluate("qa.uncertainEconomyOutcome({code:'57014',message:'statement timeout'})"), false);
    assert.equal(await browser.evaluate("qa.uncertainEconomyOutcome(new TypeError('network error'))"), true);
    assert.deepEqual(await browser.evaluate('qa.errors'), []);
    fs.mkdirSync('generated-artifacts/crate-recovery', { recursive: true });
    const shot = await browser.cmd('Page.captureScreenshot', { format: 'jpeg', quality: 80 });
    fs.writeFileSync('generated-artifacts/crate-recovery/mobile.jpg', Buffer.from(shot.data, 'base64'));
    console.log('PASS: failed Open 10 followed by Open 1 uses a new one-crate request after SQL rollback; network failures preserve safe replay; actual error text is shown.');
    await testCrateTwoTabs();
  } finally {
    browser?.close();
    if (target) await fetch(`http://127.0.0.1:${port}/json/close/${target.id}`).catch(()=>{});
  }
})().catch(error=>{console.error(error);process.exitCode=1});
