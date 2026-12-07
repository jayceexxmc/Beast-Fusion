// Actual components, isolated accounts and intercepted APIs. No live user data.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict'),{spawn}=require('node:child_process');
const {browserTab,sleep}=require('./browser-test-tools.cjs');
async function main(){
 const profile=fs.mkdtempSync(path.join(os.tmpdir(),'wiki-coins-')),port=9250;
 const chrome=spawn('/repl/tools/bin/chromium',['--headless','--no-sandbox','--disable-dev-shm-usage',`--remote-debugging-port=${port}`,`--user-data-dir=${profile}`,'about:blank'],{stdio:'ignore'});
 const uid='f2150000-0000-4000-8000-000000000001',uid2='f2150000-0000-4000-8000-000000000002';
 const time='2026-10-17T20:00:00.123456+00:00';
 const id=i=>`f2150000-0000-4000-8000-${String(i).padStart(12,'0')}`;
 let browser,fail=false,newer=false;const requests=[];
 try {
  for(let i=0;i<60;i++){try{if((await fetch(`http://127.0.0.1:${port}/json/version`)).ok)break;}catch{}await sleep(200);}
  const target=await(await fetch(`http://127.0.0.1:${port}/json/new?about:blank`,{method:'PUT'})).json();browser=await browserTab(target.id,port);
  await browser.cmd('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  browser.route(async req=>{
   const url=new URL(req.request.url);let data={},status=200;
   if(req.request.method!=='OPTIONS'&&url.pathname.endsWith('/bf_coin_events')){
    requests.push(url);
    if(fail){fail=false;status=500;data={message:'QA unavailable'};}
    else{
     const owner=url.searchParams.get('user_id');assert([`eq.${uid}`,`eq.${uid2}`].includes(owner));
     let rows=owner===`eq.${uid2}`?[{id:id(200),kind:'daily',amount:999,details:{},created_at:time}]
      :Array.from({length:30},(_,i)=>({id:id(i+1),kind:i===0?'bible':i===1?'level':'minigame',amount:i>=28?-100:100+i,details:{game:'checkers',outcome:'win'},created_at:time}));
     if(newer&&owner===`eq.${uid}`)rows.push({id:id(90),kind:'daily',amount:444,details:{},created_at:time});
     const amount=url.searchParams.get('amount');
     if(amount==='gt.0')rows=rows.filter(r=>r.amount>0);
     if(amount==='lt.0')rows=rows.filter(r=>r.amount<0);
     const cursor=url.searchParams.get('or');
     if(cursor){assert(cursor.includes(time),'Pagination must preserve microseconds');const last=cursor.match(/id\.lt\.([0-9a-f-]+)/i)?.[1];assert(last);rows=rows.filter(r=>r.id<last);}
     data=rows.sort((a,b)=>b.id.localeCompare(a.id)).slice(0,Number(url.searchParams.get('limit')));
    }
   }
   await browser.cmd('Fetch.fulfillRequest',{requestId:req.requestId,responseCode:status,responseHeaders:[
    {name:'Content-Type',value:'application/json'},{name:'Access-Control-Allow-Origin',value:'*'},
    {name:'Access-Control-Allow-Headers',value:'*'},{name:'Access-Control-Allow-Methods',value:'GET,POST,OPTIONS'}],body:Buffer.from(JSON.stringify(data)).toString('base64')});
  });
  await browser.cmd('Fetch.enable',{patterns:['*/rest/v1/*','*/auth/v1/*','*/storage/v1/*','*/api/*'].map(urlPattern=>({urlPattern}))});
  await browser.navigate('/');
  await browser.evaluate(`(async()=>{
   const [r,d,w,c,g]=await Promise.all([import('/node_modules/.vite/deps/react.js'),import('/node_modules/.vite/deps/react-dom_client.js'),import('/src/pages/wiki.tsx'),import('/src/components/coin-history.tsx'),import('/src/components/how-to-play-dialog.tsx')]);
   const R=r.default||r;document.getElementById('root').style.display='none';
   const host=document.createElement('main');document.body.appendChild(host);const root=(d.default||d).createRoot(host);
   window.wikiFixture={showWiki:()=>root.render(R.createElement(w.WikiPage)),showCoins:id=>root.render(R.createElement(c.CoinHistory,{key:id,userId:id}))};
   history.replaceState(null,'','/wiki');
   root.render(R.createElement(g.HowToPlayDialog,{onClose:()=>window.wikiFixture.showWiki(),busy:false,error:''}));
  })()`);
  await browser.wait("!!document.querySelector('[data-testid=dialog-how-to-play]')?.open");
  assert.equal(await browser.evaluate("document.querySelector('[data-testid=text-howto-wiki-note]').textContent"),'Check out the Wiki hub for more information about the game.');
  await browser.click('[data-testid=link-howto-wiki]');
  await browser.wait("!!document.querySelector('[data-testid=wiki-entry-coin-shields]')");
  assert(await browser.evaluate("document.querySelectorAll('[data-testid^=wiki-entry-]').length>=27"));
  await browser.fill('[data-testid=input-wiki-search]','uncapped');
  await browser.wait("document.querySelectorAll('[data-testid^=wiki-entry-]').length===1");
  assert((await browser.evaluate("document.querySelector('[data-testid=wiki-entry-pet-xp]').textContent")).includes('surplus remains banked'));
  await browser.click('[data-testid=button-wiki-category-cosmetics]');
  await browser.wait("!!document.querySelector('[data-testid=wiki-empty]')");
  await browser.click('[data-testid=button-wiki-reset]');
  await browser.evaluate("location.hash='food'");
  await browser.wait("document.querySelector('[data-testid=button-wiki-toggle-food]')?.getAttribute('aria-expanded')==='true'");
  assert(await browser.evaluate("document.querySelector('[data-testid=link-wiki-use-food-0]').getAttribute('href')==='/minigames/care'"));
  await browser.evaluate("location.hash='%E0%A4%A'"); // malformed hash must not crash
  assert(await browser.evaluate("!!document.querySelector('[data-testid=input-wiki-search]')"));
  await browser.evaluate("location.hash='';");
  for(const theme of ['light','dark']){
   await browser.evaluate(`document.documentElement.dataset.theme='${theme}'`);
   assert(await browser.evaluate("document.documentElement.scrollWidth<=innerWidth+1"),`${theme} phone overflow`);
  }
  await browser.evaluate(`window.wikiFixture.showCoins(${JSON.stringify(uid)})`);
  await browser.wait("document.querySelectorAll('[data-testid^=row-coin-history-]').length===25");
  assert(await browser.evaluate("Array.from(document.querySelectorAll('.coin-history .eco-amt')).every(e=>e.textContent.startsWith('+'))"));
  newer=true;await browser.click('[data-testid=button-coin-history-more]');
  await browser.wait("document.querySelectorAll('[data-testid^=row-coin-history-]').length===28");
  assert(!(await browser.evaluate(`!!document.querySelector('[data-testid=row-coin-history-${id(90)}]')`)));
  await browser.click('[data-testid=button-coin-history-spent]');
  await browser.wait("document.querySelectorAll('[data-testid^=row-coin-history-]').length===2");
  assert(await browser.evaluate("Array.from(document.querySelectorAll('.coin-history .eco-amt')).every(e=>e.textContent.startsWith('-'))"));
  fail=true;await browser.click('[data-testid=button-coin-history-refresh]');
  await browser.wait("!!document.querySelector('[data-testid=button-coin-history-retry]')");
  await browser.click('[data-testid=button-coin-history-retry]');
  await browser.wait("!document.querySelector('[data-testid=button-coin-history-retry]')");
  await browser.evaluate(`window.wikiFixture.showCoins(${JSON.stringify(uid2)})`);
  await browser.wait("document.querySelectorAll('[data-testid^=row-coin-history-]').length===1");
  assert((await browser.evaluate("document.querySelector('.coin-history .eco-amt').textContent")).includes('999'));
  assert(await browser.evaluate("document.documentElement.scrollWidth<=innerWidth+1"));
  assert(requests.length>=6);
  console.log('PASS: actual How to Play popup Wiki note/link; Wiki full-text search, categories, empty/reset, deep links, malformed hashes and phone themes; own-account earned/spent history, microsecond cursor pagination during new rewards, errors/retry, account switch and mobile bounds.');
 }finally{
  browser?.close();chrome.kill('SIGTERM');
  await Promise.race([new Promise(r=>chrome.once('exit',r)),sleep(1500)]);
  fs.rmSync(profile,{recursive:true,force:true,maxRetries:5,retryDelay:100});
 }
}
main().catch(error=>{console.error(error);process.exit(1)});
