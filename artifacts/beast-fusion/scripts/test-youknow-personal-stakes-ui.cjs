// Two real Auth sessions, private lobby/game, real server engine completion and
// authoritative wallet/XP settlement. Only disposable accounts participate.
const fs=require('node:fs'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {browserTab,sleep}=require('./browser-test-tools.cjs');
const {createClient}=require('../node_modules/@supabase/supabase-js');
const {botAction,playGame}=require('/tmp/beast-stakes-engine.cjs');
const root=require('node:path').resolve(__dirname,'../../..');
const pgDir=fs.readdirSync(root+'/node_modules/.pnpm').find(n=>n.startsWith('pg@'));
const {Client}=require(root+`/node_modules/.pnpm/${pgDir}/node_modules/pg`);
async function main(){
 const service=createClient(process.env.VITE_SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false}});
 const users=[],tabs=[],contexts=[];let db,socket,cmd,rid,transaction=false;
 try{
  db=new Client({connectionString:process.env.SUPABASE_DATABASE_URL,ssl:{ca:fs.readFileSync('/tmp/supabase-ca.crt','utf8'),rejectUnauthorized:true}});await db.connect();
  for(let i=0;i<2;i++){
   const tag=crypto.randomBytes(6).toString('hex'),email=`stakes-${tag}@example.test`,password=crypto.randomBytes(24).toString('base64url');
   const created=await service.auth.admin.createUser({email,password,email_confirm:true,user_metadata:{username:'StakesQA'+tag}});if(created.error)throw created.error;
   const client=createClient(process.env.VITE_SUPABASE_URL,process.env.VITE_SUPABASE_ANON_KEY,{auth:{persistSession:false}});
   const login=await client.auth.signInWithPassword({email,password});if(login.error)throw login.error;
   const uid=created.data.user.id;users.push({uid,email,password,client,token:login.data.session.access_token});
   const init=await client.rpc('initialize_profile');if(init.error)throw init.error;
   await db.query('insert into public.bf_wallets(user_id,balance) values($1,5000) on conflict(user_id) do update set balance=5000',[uid]);
  }
  const meta=await(await fetch('http://127.0.0.1:9230/json/version')).json();socket=new WebSocket(meta.webSocketDebuggerUrl);let seq=0;const pending=new Map();
  await new Promise((resolve,reject)=>{socket.onopen=resolve;socket.onerror=reject});
  socket.onmessage=e=>{const m=JSON.parse(e.data);if(m.id){const p=pending.get(m.id);if(p){pending.delete(m.id);m.error?p.reject(Error(m.error.message)):p.resolve(m.result)}}};
  cmd=(method,params={})=>new Promise((resolve,reject)=>{const id=++seq;pending.set(id,{resolve,reject});socket.send(JSON.stringify({id,method,params}))});
  async function session(user,path){
   const context=(await cmd('Target.createBrowserContext')).browserContextId;contexts.push(context);
   const b=await browserTab((await cmd('Target.createTarget',{url:'about:blank',browserContextId:context})).targetId,9230);tabs.push(b);
   await b.navigate(path);await b.wait("!!document.querySelector('[data-testid=input-email]')");
   await b.fill('[data-testid=input-email]',user.email);await b.fill('[data-testid=input-password]',user.password);await b.click('[data-testid=button-auth-submit]');return b;
  }
  const a=await session(users[0],'/minigames');
  async function choose(b,value){await b.wait("!!document.querySelector('[data-testid=select-youknow-stakes]')&&!document.querySelector('[data-testid=select-youknow-stakes]').disabled");await b.evaluate(`(()=>{const e=document.querySelector('[data-testid=select-youknow-stakes]');e.value='${value}';e.dispatchEvent(new Event('change',{bubbles:true}))})()`)}
   await choose(a,5);await a.click('[data-testid=button-private-youknow]');
  await a.wait("location.pathname.includes('/minigames/room/')&&!!document.querySelector('[data-testid=button-ready]')");
  rid=await a.evaluate("location.pathname.split('/').pop()");
   assert.equal(await a.evaluate("document.querySelector('[data-testid=select-youknow-stakes]').value"),'5');
   assert.deepEqual(await a.evaluate("Array.from(document.querySelector('[data-testid=select-youknow-stakes]').options).map(o=>o.value)"),['1','2','5','10']);
  const code=(await db.query('select code from public.bf_mini_rooms where id=$1',[rid])).rows[0].code;
   const joined=await users[1].client.rpc('bf_mini_lobby',{p_action:'join',p_payload:{code,coin_multiplier:10}});if(joined.error)throw joined.error;
  const b=await session(users[1],`/minigames/room/${rid}`);await b.wait("!!document.querySelector('[data-testid=select-youknow-stakes]')");
   assert.equal(await b.evaluate("document.querySelector('[data-testid=select-youknow-stakes]').value"),'10');
  await choose(b,2);await b.wait("document.querySelector('[data-testid=select-youknow-stakes]').value==='2'&&!document.querySelector('[data-testid=select-youknow-stakes]').disabled");
   assert.equal((await db.query('select coin_multiplier from public.bf_mini_seats where room_id=$1 and user_id=$2',[rid,users[0].uid])).rows[0].coin_multiplier,5);
   await choose(b,10);await b.wait("document.querySelector('[data-testid=select-youknow-stakes]').value==='10'&&!document.querySelector('[data-testid=select-youknow-stakes]').disabled");
   await b.navigate(`/minigames/room/${rid}`);await b.wait("document.querySelector('[data-testid=select-youknow-stakes]')?.value==='10'");
  await a.click('[data-testid=button-ready]');await b.click('[data-testid=button-ready]');
  await a.wait("document.querySelector('[data-testid=button-ready]')?.innerText.includes('You are ready')");
  await b.wait("document.querySelector('[data-testid=button-ready]')?.innerText.includes('You are ready')");
   const locked=await users[1].client.rpc('bf_mini_lobby',{p_action:'set_stakes',p_payload:{room_id:rid,coin_multiplier:5,user_id:users[0].uid}});
  assert.ok(locked.error);assert.match(locked.error.message,/locked/);
  await a.evaluate("Array.from(document.querySelectorAll('button')).find(e=>e.textContent.includes('Fill with bots')).click()");
  await a.wait("!!document.querySelector('[data-testid=button-start]')&&!document.querySelector('[data-testid=button-start]').disabled");await a.click('[data-testid=button-start]');
   await a.wait("document.querySelector('[data-testid=text-youknow-active-stakes]')?.innerText.includes('5×')");
   await b.wait("document.querySelector('[data-testid=text-youknow-active-stakes]')?.innerText.includes('10×')");
  assert.equal(await a.evaluate("document.documentElement.scrollWidth<=innerWidth"),true);
  await db.query('begin');transaction=true;
  const room=(await db.query('select * from public.bf_mini_rooms where id=$1 for update',[rid])).rows[0];
  const seats=(await db.query('select * from public.bf_mini_seats where room_id=$1 order by seat',[rid])).rows;
   assert.deepEqual(seats.map(s=>s.coin_multiplier),[5,10,1,1]);assert.equal(seats.filter(s=>s.is_bot).length,2);
  let finished=room.state,actions=0;
  while(!finished.results&&actions++<10000){
   delete finished.reveal_until;
   const seat=finished.current_seat;
   finished=playGame(finished,seats,seat,{...botAction(finished,seat),step:finished.step});
  }
  assert.ok(finished.results,'Actual engine reaches a valid finish');delete finished.reveal_until;
  const base=(await db.query('select public.bf_youknow_results_v3($1::jsonb,$2,$3) results',[JSON.stringify(finished),room.mode,room.capacity])).rows[0].results;
  const committed=await db.query('select public.bf_mini_commit($1,$2,$3::jsonb) ok',[rid,room.version,JSON.stringify(finished)]);assert.equal(committed.rows[0].ok,true);
  assert.equal((await db.query('select public.bf_mini_commit($1,$2,$3::jsonb) ok',[rid,room.version,JSON.stringify(finished)])).rows[0].ok,false);
  await db.query('commit');transaction=false;
  for(let i=0;i<2;i++){
    const expected=Math.max(base.find(r=>r.seat===i).coins*[5,10][i],-5000);
   const event=(await db.query('select amount,details from public.bf_coin_events where user_id=$1 and event_key=$2',[users[i].uid,`mini-result:${rid}`])).rows[0];
    assert.equal(event.amount,expected);assert.equal(event.details.coin_multiplier,[5,10][i]);
   assert.equal((await db.query('select count(*)::int n from public.bf_mini_xp_rewards where room_id=$1 and user_id=$2',[rid,users[i].uid])).rows[0].n,1);
  }
   await a.wait("document.querySelector('[data-testid=text-youknow-result-stakes]')?.innerText.includes('5×')");
   await b.wait("document.querySelector('[data-testid=text-youknow-result-stakes]')?.innerText.includes('10×')");
  await sleep(700);fs.writeFileSync('/tmp/beast-youknow-personal-stakes-mobile.png',Buffer.from((await b.cmd('Page.captureScreenshot',{format:'png'})).data,'base64'));
   console.log(`PASS: two authenticated phone sessions choose/change/persist independent 5x and 10x stakes; ready/server locks, bot default 1x, active badges, real engine completion (${actions} legal actions), exact per-user coin settlement/duplicate prevention, normal XP and result UI.`);
 }finally{
  for(const b of tabs)b.close();for(const context of contexts)await cmd('Target.disposeBrowserContext',{browserContextId:context});socket?.close();
  if(db){if(transaction)await db.query('rollback');if(rid)await db.query('delete from public.bf_mini_rooms where id=$1',[rid]);await db.end()}
  for(const user of users){await user.client.auth.signOut();let error;for(let i=0;i<4;i++){const r=await service.auth.admin.deleteUser(user.uid);error=r.error;if(!error)break;await sleep(500)}if(error)throw error}
 }
}
main().catch(e=>{console.error(e.stack||e.message);process.exitCode=1});
