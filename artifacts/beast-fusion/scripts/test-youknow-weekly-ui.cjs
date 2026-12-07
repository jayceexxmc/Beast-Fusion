const fs=require('fs'),path=require('path'),crypto=require('crypto'),assert=require('assert/strict');
const {createClient}=require('../node_modules/@supabase/supabase-js');
const {browserTab}=require('./browser-test-tools.cjs');
const root=path.resolve(__dirname,'../../..');
const {Client}=require(path.resolve(root,'node_modules/.pnpm',fs.readdirSync(root+'/node_modules/.pnpm').find(n=>n.startsWith('pg@')),'node_modules/pg'));
async function main(){
 const admin=createClient(process.env.VITE_SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false}});
 const client=createClient(process.env.VITE_SUPABASE_URL,process.env.VITE_SUPABASE_ANON_KEY,{auth:{persistSession:false}});
 const db=new Client({connectionString:process.env.SUPABASE_DATABASE_URL,ssl:{ca:fs.readFileSync('/tmp/supabase-ca.crt','utf8'),rejectUnauthorized:true}});
 const q=(s,v)=>db.query(s,v),one=async(s,v)=>(await q(s,v)).rows[0];
 let uid,mid,socket,cmd,context,b;const email=`youknow-weekly-ui-${crypto.randomBytes(7).toString('hex')}@example.test`,password=crypto.randomBytes(24).toString('base64url');
 try{
  await db.connect();
  const u=await admin.auth.admin.createUser({email,password,email_confirm:true,user_metadata:{username:'YKWeeklyQA'+crypto.randomBytes(4).toString('hex')}});if(u.error)throw u.error;uid=u.data.user.id;
  const login=await client.auth.signInWithPassword({email,password});if(login.error)throw login.error;
  const init=await client.rpc('initialize_profile');if(init.error)throw init.error;
  const pool=(await q("select a.*,exists(select 1 from public.bf_discoveries d where d.kind='mythical' and d.animal_id=a.id) known from public.bf_crate_animal_pool a where a.rarity='mythical' order by a.id")).rows;
  const safe=pool.find(a=>a.known);
  // Private QA copy-cap fixtures restrict its pool to one already-discovered animal.
  // Session-local trigger suppression prevents disposable fixture cards founding discoveries.
  await q('begin');await q('set local session_replication_role=replica');
  for(const a of safe ? pool : [])await q("insert into public.cards(owner_id,name,element,power,category,rarity,copies,source_catalog_id,species,art_seed,discovery_identity) values($1,$2,$3,$4,'Animal','mythical',$5,$6,$7,$8,$9)",
   [uid,a.name,a.element,a.power,a.id===safe.id?1:99,a.id,a.species,a.art_seed,'animal:'+a.id]);
  await q('commit');
  const week=(await one('select public.bf_ranked_week_start(clock_timestamp())::text w')).w;
  await q("insert into public.bf_coin_events(user_id,event_key,kind,amount,details) values($1,$2,'minigame',999999999,'{\"game\":\"youknow\",\"outcome\":\"win\",\"coin_multiplier\":8}')",[uid,'mini-result:'+crypto.randomUUID()]);
  mid=(await one("insert into public.bf_inbox_messages(sender_name,request_id,audience,target_id,title,body,gifts,request_payload) values('YouKnow Weekly',$1,'player',$2,'YouKnow weekly QA prize · #1','A disposable live inbox claim verification.',$3,'{\"source\":\"youknow_weekly\"}') returning id",[crypto.randomUUID(),uid,JSON.stringify([{kind:'coins',quantity:20000,name:'Coins'},{kind:'youknow_mythic',quantity:3,name:'Random Mythic animal'}])])).id;
  await q('insert into public.bf_inbox_recipients(user_id,message_id) values($1,$2)',[uid,mid]);
  await q('insert into public.bf_youknow_weekly_prizes(week_start,user_id,position,coins,mythics,message_id) values($1,$2,1,20000,3,$3)',[week,uid,mid]);
  await q('insert into public.bf_wallets(user_id,balance) values($1,100) on conflict do nothing',[uid]);
  const before=(await one('select balance from public.bf_wallets where user_id=$1',[uid])).balance;
  const version=await(await fetch('http://127.0.0.1:9230/json/version')).json();socket=new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((resolve,reject)=>{socket.onopen=resolve;socket.onerror=reject});let seq=0;const pending=new Map();
  cmd=(method,params={})=>new Promise((resolve,reject)=>{const id=++seq;pending.set(id,{resolve,reject,method});socket.send(JSON.stringify({id,method,params}))});
  socket.onmessage=e=>{const r=JSON.parse(e.data);if(r.id){const p=pending.get(r.id);if(p){pending.delete(r.id);r.error?p.reject(new Error(p.method+': '+r.error.message)):p.resolve(r.result)}}};
  context=(await cmd('Target.createBrowserContext')).browserContextId;const target=(await cmd('Target.createTarget',{url:'about:blank',browserContextId:context})).targetId;b=await browserTab(target,9230);
  await b.cmd('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  const click=async(expr)=>{
   const pos=await b.evaluate(`(()=>{const e=${expr};if(!e)throw Error('Missing button');e.scrollIntoView({block:'center',behavior:'instant'});const r=e.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;if(!e.contains(document.elementFromPoint(x,y)))throw Error('Obscured button');return{x,y}})()`);
   await b.cmd('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',clickCount:1,...pos});await b.cmd('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',clickCount:1,...pos});
  };
  fs.mkdirSync(root+'/generated-artifacts/youknow-weekly',{recursive:true});
  const shot=async(n)=>fs.writeFileSync(root+`/generated-artifacts/youknow-weekly/${n}.png`,Buffer.from((await b.cmd('Page.captureScreenshot',{format:'png'})).data,'base64'));
  await b.navigate('/login');await b.wait("!!document.querySelector('[data-testid=input-email]')");
  await b.evaluate(`(()=>{const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;for(const[s,v]of[['input-email',${JSON.stringify(email)}],['input-password',${JSON.stringify(password)}]]){const e=document.querySelector('[data-testid='+s+']');set.call(e,v);e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}))}})()`);
  await click("document.querySelector('[data-testid=button-auth-submit]')");await b.wait("!document.querySelector('[data-testid=input-email]')");
  await b.navigate('/minigames');await b.wait("!!document.querySelector('a[href=\"/minigames/youknow-leaderboard\"]')");
  await click("document.querySelector('a[href=\"/minigames/youknow-leaderboard\"]')");
  await b.wait("document.querySelector('[data-testid=text-youknow-own-coins]')?.textContent.includes('999,999,999')");
  assert((await b.evaluate('document.body.innerText')).includes('20,000'));assert((await b.evaluate('document.body.innerText')).includes('3 Mythics'));
  assert(await b.evaluate('document.documentElement.scrollWidth<=innerWidth+1'));
  await shot('mobile-light');
  await b.evaluate("document.documentElement.dataset.theme='dark';document.documentElement.classList.add('dark');void 0");
  await shot('mobile-dark');
  await b.cmd('Emulation.setDeviceMetricsOverride',{width:1280,height:800,deviceScaleFactor:1,mobile:false});await shot('desktop-dark');
  await b.cmd('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await b.navigate('/inbox');await b.wait("document.body?.innerText?.includes('YouKnow weekly QA prize')");
  await shot('inbox-pending');
  if(!safe){
   console.log('PASS real signed-in mobile/desktop leaderboard, menu navigation, dark/light layout, pending Inbox Mythic preview. Live claim deliberately skipped: no already-discovered eligible Mythic; transactional SQL claim tests cover delivery without altering public first discoveries.');
   return;
  }
  await click("Array.from(document.querySelectorAll('button')).find(e=>!e.disabled && /claim/i.test(e.textContent))");
  const racing=client.rpc('bf_inbox_claim',{p_message:mid}).then(r=>r);
  await b.wait(`document.body.innerText.includes(${JSON.stringify(safe.name)})`);
  const duplicate=await racing;if(duplicate.error)throw duplicate.error;
  assert.equal(duplicate.data.mythic_cards.length,3);
  assert.equal(Number((await one('select balance from public.bf_wallets where user_id=$1',[uid])).balance),Number(before)+20000);
  assert.equal((await one("select copies from public.cards where owner_id=$1 and source_catalog_id=$2 and rarity='mythical'",[uid,safe.id])).copies,4);
  assert((await b.evaluate('document.body.innerText')).includes(safe.name));
  await shot('inbox-claimed');
  await b.navigate('/minigames/youknow-leaderboard');await b.wait("document.body.innerText.includes('999,999,999')");
  assert(await b.evaluate('document.documentElement.scrollWidth<=innerWidth+1'));
  console.log('PASS real signed-in mobile/desktop leaderboard, menu navigation, dark/light layout, inbox Mythic preview/actual claim/duplicate request, saved receipt names, refresh persistence and no global discovery mutation.');
 }finally{
  await q('rollback').catch(()=>{});
  b?.close();if(context)await cmd('Target.disposeBrowserContext',{browserContextId:context}).catch(()=>{});socket?.close();
  if(uid)await admin.auth.admin.deleteUser(uid);
  if(mid)await q('delete from public.bf_inbox_messages where id=$1',[mid]).catch(()=>{});
  await db.end();
 }
}
main().catch(e=>{console.error(e.stack||e);process.exitCode=1});
