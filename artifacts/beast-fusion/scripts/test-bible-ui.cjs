// Real Supabase Auth + API, isolated mobile Chromium contexts and temporary users.
// Only these users' progress is advanced as a fixture; no global game settings change.
const fs=require('node:fs'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {browserTab,sleep}=require('./browser-test-tools.cjs');
const {createClient}=require('../node_modules/@supabase/supabase-js');
const root=require('node:path').resolve(__dirname,'../../..');
const pgDir=fs.readdirSync(root+'/node_modules/.pnpm').find(n=>n.startsWith('pg@'));
const {Client}=require(root+`/node_modules/.pnpm/${pgDir}/node_modules/pg`);
async function main(){
 const service=createClient(process.env.VITE_SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false}});
 const users=[],tabs=[],contexts=[];let db,socket,cmd;
 try{
  db=new Client({connectionString:process.env.SUPABASE_DATABASE_URL,ssl:{ca:fs.readFileSync('/tmp/supabase-ca.crt','utf8'),rejectUnauthorized:true}});await db.connect();
  for(let i=0;i<2;i++){
   const tag=crypto.randomBytes(6).toString('hex'),email=`bible-${tag}@example.test`,password=crypto.randomBytes(24).toString('base64url');
   const created=await service.auth.admin.createUser({email,password,email_confirm:true,user_metadata:{username:'BibleQA'+tag}});if(created.error)throw created.error;
   const client=createClient(process.env.VITE_SUPABASE_URL,process.env.VITE_SUPABASE_ANON_KEY,{auth:{persistSession:false}});
   const user={uid:created.data.user.id,email,password,client};users.push(user);
   const login=await client.auth.signInWithPassword({email,password});if(login.error)throw login.error;user.token=login.data.session.access_token;
   const init=await client.rpc('initialize_profile');if(init.error)throw init.error;
  }
  async function api(user,path,body){
   const r=await fetch('http://127.0.0.1:80/api/beast/bible/'+path,{method:body?'POST':'GET',headers:{'content-type':'application/json',...(user?{Authorization:'Bearer '+user.token}:{})},...(body?{body:JSON.stringify(body)}:{})});
   return{status:r.status,data:await r.json()};
  }
  assert.equal((await api(null,'books')).status,401);
  const books=await api(users[0],'books');assert.equal(books.status,200);assert.equal(books.data.books.length,66);
  assert.equal(books.data.default_translation,'NIV');assert(books.data.translations.some(x=>x.id==='WEB'));
  const sid=crypto.randomUUID();
  assert.equal((await api(users[0],`chapter?book=INVALID&chapter=1&session_id=${sid}`)).status,400);
  assert.equal((await api(users[0],'chapter?book=GEN&chapter=1&session_id=bad')).status,400);
  assert.equal((await api(null,`random_verse?session_id=${sid}`)).status,401);
  assert.equal((await api(users[0],'random_chapter?session_id=bad')).status,400);
  for(const kind of ['verse','chapter']){
   const random=await api(users[0],`random_${kind}?session_id=${sid}`);
   assert.equal(random.status,200);
   const selected=await api(users[0],`chapter?book=${random.data.book_id}&chapter=${random.data.chapter}&session_id=${sid}`);
   assert.equal(selected.status,200);
   if(kind==='verse')assert(selected.data.verses.some(row=>row.verse===random.data.verse));
   else assert.equal(random.data.verse,null);
  }
  const chapter=await api(users[0],`chapter?book=REV&chapter=22&session_id=${sid}`);
  assert.equal(chapter.status,200,JSON.stringify(chapter.data));
  assert.equal(chapter.data.verses.at(-1).verse,21);assert.equal(chapter.data.translation,'New International Version (NIV)');
  assert.equal(chapter.data.translation_id,'NIV');
  const webChapter=await api(users[0],`chapter?book=REV&chapter=22&session_id=${sid}&translation=WEB`);
  assert.equal(webChapter.status,200);assert.equal(webChapter.data.translation,'World English Bible (WEB)');
  assert.equal((await api(users[0],`chapter?book=GEN&chapter=1&session_id=${sid}&translation=BAD`)).status,400);
  await api(users[1],`state?session_id=${crypto.randomUUID()}`);
  await api(users[0],'heartbeat',{session_id:sid,has_text:true,visible:true,active:false,user_id:users[1].uid,seconds:600,coins:900000});
  assert.equal((await db.query('select seconds from public.bf_bible_progress where user_id=$1',[users[1].uid])).rows[0].seconds,'0.000');
  assert((await users[0].client.rpc('bf_bible_claim',{p_user:users[1].uid,p_request:crypto.randomUUID()})).error);
  assert((await users[0].client.from('bf_bible_progress').select('*')).error);
  let port,meta;for(const candidate of [9230,9228]){try{meta=await(await fetch(`http://127.0.0.1:${candidate}/json/version`)).json();port=candidate;break}catch{}}
  assert(meta,'An isolated Chromium CDP instance is required.');
  socket=new WebSocket(meta.webSocketDebuggerUrl);let seq=0;const pending=new Map();
  await new Promise((resolve,reject)=>{socket.onopen=resolve;socket.onerror=reject});
  socket.onmessage=e=>{const m=JSON.parse(e.data);if(m.id){const p=pending.get(m.id);if(p){pending.delete(m.id);m.error?p.reject(Error(m.error.message)):p.resolve(m.result)}}};
  cmd=(method,params={})=>new Promise((resolve,reject)=>{const id=++seq;pending.set(id,{resolve,reject});socket.send(JSON.stringify({id,method,params}))});
  async function session(user){
   const context=(await cmd('Target.createBrowserContext')).browserContextId;contexts.push(context);
   const b=await browserTab((await cmd('Target.createTarget',{url:'about:blank',browserContextId:context})).targetId,port);tabs.push(b);
   await b.navigate('/bible');await b.wait("!!document.querySelector('[data-testid=input-email]')");
   await b.fill('[data-testid=input-email]',user.email);await b.fill('[data-testid=input-password]',user.password);await b.click('[data-testid=button-auth-submit]');
   await b.wait("document.body.innerText.includes('New International Version (NIV)')&&document.querySelector('[data-testid=select-bible-translation]').value==='NIV'&&document.querySelectorAll('[data-testid=select-bible-book] option').length===66");
   await b.wait("!!document.querySelector('[data-testid=button-bible-resume]')");
   return b;
  }
  const a=await session(users[0]);
   await select(a,'select-bible-translation','WEB');
   await a.wait("document.querySelector('[data-testid=select-bible-translation]').value==='WEB'&&document.querySelector('.bible-text-label')?.innerText.includes('World English Bible (WEB)')");
   await select(a,'select-bible-translation','NIV');
   await a.wait("document.querySelector('[data-testid=select-bible-translation]').value==='NIV'&&document.querySelector('.bible-text-label')?.innerText.includes('New International Version (NIV)')");
   const favoriteButton='[data-testid=favorite-bible-verse-GEN-1-1]';
   await a.wait(`!!document.querySelector(${JSON.stringify(favoriteButton)})&&!document.querySelector(${JSON.stringify(favoriteButton)}).disabled`);
   await a.click(favoriteButton);
   await a.wait(`document.querySelector(${JSON.stringify(favoriteButton)})?.getAttribute('aria-pressed')==='true'`);
   await select(a,'select-bible-translation','WEB');
   await a.wait("document.querySelector('.bible-text-label')?.innerText.includes('World English Bible (WEB)')");
   await a.wait(`document.querySelector(${JSON.stringify(favoriteButton)})?.getAttribute('aria-pressed')==='false'`);
   await a.click(favoriteButton);
   await a.wait(`document.querySelector(${JSON.stringify(favoriteButton)})?.getAttribute('aria-pressed')==='true'`);
   const savedVersions=(await db.query('select translation from public.bf_bible_verse_favorites where user_id=$1 and book_id=$2 and chapter=$3 and verse=$4 order by translation',[users[0].uid,'GEN',1,1])).rows.map(row=>row.translation);
   assert.deepEqual(savedVersions.sort(),['New International Version (NIV)','World English Bible (WEB)'].sort());
   await select(a,'select-bible-translation','NIV');
   await a.wait("document.querySelector('.bible-text-label')?.innerText.includes('New International Version (NIV)')");
   await a.click(favoriteButton);
   await a.wait(`document.querySelector(${JSON.stringify(favoriteButton)})?.getAttribute('aria-pressed')==='false'`);
   const remainingVersion=(await db.query('select translation from public.bf_bible_verse_favorites where user_id=$1 and book_id=$2 and chapter=$3 and verse=$4',[users[0].uid,'GEN',1,1])).rows.map(row=>row.translation);
   assert.deepEqual(remainingVersion,['World English Bible (WEB)']);
   await a.wait("document.querySelectorAll('.bible-streak-days li').length===7");
   await a.cmd('Emulation.setDeviceMetricsOverride',{width:1280,height:900,deviceScaleFactor:1,mobile:false});await sleep(250);
   const desktopLayout=await a.evaluate("(()=>({verse:getComputedStyle(document.querySelector('.bible-verse')).display,reader:document.querySelector('.bible-reading-page').getBoundingClientRect().width,sidebar:document.querySelector('.bible-sidebar').getBoundingClientRect().width,badgeHeights:[...document.querySelectorAll('.bible-streak-days li')].map(x=>Math.round(x.getBoundingClientRect().height))}))()");
   assert.equal(desktopLayout.verse,'inline');assert(desktopLayout.reader>desktopLayout.sidebar);
   assert(desktopLayout.badgeHeights.length===7&&new Set(desktopLayout.badgeHeights).size===1,'streak badges should have a uniform height');
   await a.cmd('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});await sleep(250);
  await a.click('[data-testid=button-bible-random-verse]');
  await a.wait("!!document.querySelector('.bible-verse-selected') && !!document.querySelector('[data-testid=text-bible-random-reference]')");
  assert.equal(await a.evaluate("document.querySelectorAll('.bible-verse-selected').length"),1);
  assert.equal(await a.evaluate("document.activeElement?.classList.contains('bible-verse-selected')"),true);
  await a.click('[data-testid=button-bible-random-chapter]');
  await a.wait("!!document.querySelector('[data-testid=list-bible-verses]') && !document.querySelector('[data-testid=text-bible-random-reference]') && !document.querySelector('[data-testid=button-bible-random-chapter]').disabled");
  assert.equal(await a.evaluate("document.querySelectorAll('.bible-verse-selected').length"),0);
  assert.equal(await a.evaluate("document.documentElement.scrollWidth>innerWidth"),false);
  async function select(b,id,value){await b.evaluate(`(()=>{const e=document.querySelector('[data-testid=${id}]');e.value=${JSON.stringify(value)};e.dispatchEvent(new Event('change',{bubbles:true}));})()`)}
  await select(a,'select-bible-book','JOH');await a.wait("document.querySelector('[data-testid=select-bible-book]').value==='JOH'");
  await select(a,'select-bible-chapter','3');await a.wait("document.body.innerText.includes('For God so loved the world')");
  assert.equal((await db.query('select book_id,chapter from public.bf_bible_progress where user_id=$1',[users[0].uid])).rows[0].chapter,3);
  if(await a.evaluate("!!document.querySelector('[data-testid=button-bible-resume]')"))await a.click('[data-testid=button-bible-resume]');
  await sleep(800);
  const second=await session(users[0]);await second.wait("document.querySelector('[data-testid=select-bible-book]').value==='JOH'&&document.querySelector('[data-testid=select-bible-chapter]').value==='3'");
  await second.click('[data-testid=button-bible-resume]');
  await second.wait("document.body.innerText.toLowerCase().includes('another')||document.body.innerText.toLowerCase().includes('elsewhere')");
  // A client clock jump may pause the UI but must never grant server time.
  await a.evaluate("(()=>{const original=Date.now;Date.now=()=>original()+100000;})()");await sleep(1500);
  await a.wait("!!document.querySelector('[data-testid=status-bible-idle]')");
  const before=(await db.query('select total_xp,matches_played,wins from public.profiles where id=$1',[users[0].uid])).rows[0];
  await db.query('update public.bf_bible_progress set seconds=600,successful_claims=5,lease_until=null,was_active=false where user_id=$1',[users[0].uid]);
  await a.navigate('/bible');await a.wait("document.querySelector('[data-testid=text-bible-reading-time]')?.innerText==='10:00'");
  await a.wait("!!document.querySelector('[data-testid=button-bible-claim-top]')&&!!document.querySelector('[data-testid=button-bible-claim-bottom]')");
  assert(await a.evaluate("!document.querySelector('[data-testid=button-bible-claim-top]').disabled&&!document.querySelector('[data-testid=button-bible-claim-bottom]').disabled"));
  assert(await a.evaluate("document.documentElement.scrollWidth<=innerWidth"));
  fs.mkdirSync(root+'/generated-artifacts/bible-tests',{recursive:true});
  fs.writeFileSync(root+'/generated-artifacts/bible-tests/mobile-light.png',Buffer.from((await a.cmd('Page.captureScreenshot',{format:'png'})).data,'base64'));
  await a.evaluate("document.querySelector('[data-testid=button-bible-claim-top]').click();document.querySelector('[data-testid=button-bible-claim-bottom]').click()");
  await a.wait("!!document.querySelector('[data-testid=status-bible-claim-receipt]')");
  assert(await a.evaluate("document.querySelector('[data-testid=text-bible-claim-result-top]').innerText===document.querySelector('[data-testid=text-bible-claim-result-bottom]').innerText"));
  const after=(await db.query('select total_xp,matches_played,wins from public.profiles where id=$1',[users[0].uid])).rows[0];
  assert.equal(after.total_xp,before.total_xp+100);assert.equal(after.matches_played,before.matches_played);assert.equal(after.wins,before.wins);
  assert.equal((await db.query("select count(*)::int as n,sum(amount)::int as amount from public.bf_coin_events where user_id=$1 and kind='bible'",[users[0].uid])).rows[0].amount,100);
  const progress=(await db.query('select successful_claims,sealed_crates from public.bf_bible_progress where user_id=$1',[users[0].uid])).rows[0];
  assert.equal(progress.successful_claims,6);assert.equal(progress.sealed_crates,1);
  await db.query('update public.bf_bible_progress set pending_outcome=1 where user_id=$1',[users[0].uid]);
  await a.evaluate("document.querySelector('[data-testid=button-bible-open-crate]').click();document.querySelector('[data-testid=button-bible-open-crate]').click()");
   await a.wait("document.querySelector('[data-testid=status-bible-crate-outcome]')?.innerText.includes('3,000')");
  assert.equal((await db.query('select count(*)::int as n from public.bf_blessed_openings where user_id=$1',[users[0].uid])).rows[0].n,1);
  const balance=(await db.query('select balance from public.bf_wallets where user_id=$1',[users[0].uid])).rows[0].balance;
  await a.wait(`document.querySelector('[data-testid=text-balance-header]')?.innerText.replaceAll(',','')===${JSON.stringify(String(balance))}`);
  const light=await a.evaluate("getComputedStyle(document.body).backgroundColor");await a.click('[data-testid=button-theme-toggle]');await sleep(350);
  assert.notEqual(await a.evaluate("getComputedStyle(document.body).backgroundColor"),light);
  assert(await a.evaluate("document.documentElement.scrollWidth<=innerWidth"));
  await a.evaluate("document.querySelector('article').scrollIntoView({block:'start'})");
  fs.writeFileSync(root+'/generated-artifacts/bible-tests/mobile-dark.png',Buffer.from((await a.cmd('Page.captureScreenshot',{format:'png'})).data,'base64'));
  await a.cmd('Network.enable');await a.cmd('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:-1,uploadThroughput:-1});
  await a.wait("!!document.querySelector('[data-testid=status-bible-idle]')");
  await a.cmd('Network.emulateNetworkConditions',{offline:false,latency:0,downloadThroughput:-1,uploadThroughput:-1});
  // A delayed genuine scroll can already have resumed activity after reconnect.
  await a.evaluate("document.querySelector('[data-testid=button-bible-resume]')?.click()");await sleep(600);
  await a.navigate('/bible');await a.wait("document.querySelector('[data-testid=text-bible-sealed-crates]')?.innerText.startsWith('0')");
   console.log('PASS real Auth/API ownership, anonymous/invalid requests, client RPC denial, 66-book chapter navigation, cross-session reading position/lease, forged client clock pause, synchronized 600s claims, once-only 100 XP/100 coins and sixth-claim crate, once-only 3000-coin crate, refreshed wallet, offline/resume, mobile light/dark no overflow.');
 }finally{
  for(const b of tabs)b.close();for(const context of contexts)if(cmd)await cmd('Target.disposeBrowserContext',{browserContextId:context});socket?.close();
  if(db)await db.end();
  for(const user of users){await user.client.auth.signOut();let error;for(let i=0;i<4;i++){const r=await service.auth.admin.deleteUser(user.uid);error=r.error;if(!error)break;await sleep(500)}if(error)throw error}
 }
}
main().catch(e=>{console.error(e.stack||e.message);process.exitCode=1});
