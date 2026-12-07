const fs=require('fs'),path=require('path'),crypto=require('crypto'),assert=require('assert/strict');
const {createClient}=require('../node_modules/@supabase/supabase-js');
const {browserTab,sleep}=require('./browser-test-tools.cjs');
const root=path.resolve(__dirname,'../../..');
const {Client}=require(path.resolve(root,'node_modules/.pnpm',fs.readdirSync(root+'/node_modules/.pnpm').find(n=>n.startsWith('pg@')),'node_modules/pg'));
async function main(){
 const admin=createClient(process.env.VITE_SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false}});
 const db=new Client({connectionString:process.env.SUPABASE_DATABASE_URL,ssl:{ca:fs.readFileSync('/tmp/supabase-ca.crt','utf8'),rejectUnauthorized:true}});
 const users=[];let b,socket,context,cmd;
 const q=(s,v)=>db.query(s,v),one=async(s,v)=>(await q(s,v)).rows[0];
 const asUser=async(uid,fn,args=[])=>{
  await q('set local role authenticated');await q("select set_config('request.jwt.claim.sub',$1,true)",[uid]);
  try{return (await one(`select to_jsonb(public.${fn}(${args.map((_,i)=>'$'+(i+1)).join(',')})) value`,args)).value}finally{await q('reset role').catch(()=>{})}
 };
 const denied=async(fn,pattern)=>{
  await q('savepoint denied');let e;try{await fn()}catch(x){e=x}finally{await q('rollback to savepoint denied');await q('reset role')}
  assert(e,'Expected denial');if(pattern)assert.match(e.message,pattern);
 };
 const noDrop=async(uid,source,id)=>q("insert into public.bf_completion_card_drops(user_id,source,source_id,roll,status) values($1,$2,$3,99,'miss') on conflict do nothing",[uid,source,id]);
 try{
  await db.connect();
  for(let i=0;i<2;i++){
   const email=`arena-${crypto.randomBytes(7).toString('hex')}@example.test`,password=crypto.randomBytes(24).toString('base64url');
   const a=await admin.auth.admin.createUser({email,password,email_confirm:true,user_metadata:{username:'ArenaQA'+crypto.randomBytes(3).toString('hex')}});if(a.error)throw a.error;
   const client=createClient(process.env.VITE_SUPABASE_URL,process.env.VITE_SUPABASE_ANON_KEY,{auth:{persistSession:false}});
   const login=await client.auth.signInWithPassword({email,password});if(login.error)throw login.error;
   users.push({id:a.data.user.id,email,password,client});const init=await client.rpc('initialize_profile');if(init.error)throw init.error;
  }
  const [u,v]=users;
  // All SQL reward fixtures remain invisible to workers and roll back together.
  if(!process.env.ARENA_UI_ONLY){
  await q('begin');
  await q("update public.bf_economy_rules set win=40,loss=15,draw=25,royale_win=50");
  const decks=[];
  for(const player of users){
   await q("with numbered as(select id,row_number() over(order by id)-1 n from public.cards where owner_id=$1) update public.cards c set power=(n.n%6)::integer,copies=2 from numbered n where c.id=n.id",[player.id]);
   const ids=(await q('select id from public.cards where owner_id=$1 order by id limit 12',[player.id])).rows.map(c=>c.id);
   const d=await asUser(player.id,'save_deck',['Arena QA legal',ids]);decks.push({id:d.id,ids});
  }
  const bad=[...decks[0].ids];bad[11]=bad[0];
  await denied(()=>asUser(u.id,'save_deck',['Three of Power zero',bad]),/at most 2 cards of each Power/);
  await denied(()=>asUser(u.id,'save_deck',['Eleven',bad.slice(0,11)]),/exactly 12/);
  const copies=[...decks[0].ids];copies[10]=copies[0];copies[11]=copies[0];
  await denied(()=>asUser(u.id,'save_deck',['Too many owned copies',copies]),/owned copy count|exceeds/);
  const unowned=[...decks[0].ids];unowned[11]=decks[1].ids[0];
  await denied(()=>asUser(u.id,'save_deck',['Unowned',unowned]),/unowned/);
  // Stat edits can invalidate an old deck; every match-start path must recheck.
  await q('savepoint changed');
  await q('update public.cards set power=1 where id=$1',[decks[0].ids[0]]);
  for(const fn of ['start_match','bf_ranked_start'])await denied(()=>asUser(u.id,fn,['1v1','normal',decks[0].id]),/at most 2 cards of each Power/);
  await denied(()=>q('select public.bf_deck($1,$2)',[u.id,decks[0].id]),/at most 2 cards of each Power/);
  await q('rollback to savepoint changed');
  console.log('PASS server deck save, ownership/copies, 12 slots, Power 0 cap and legacy deck rejection on solo/ranked/online snapshots.');
  let current=0;
  const finish=async(mode,outcome,ranked=false)=>{
   const m=await asUser(u.id,ranked?'bf_ranked_start':'start_match',[mode,'normal',decks[0].id]);
   const snapshots=m.deck_snapshot.participants;
   for(const p of snapshots){const counts={};for(const c of p.deck)counts[c.power]=(counts[c.power]||0)+1;assert(Object.values(counts).every(n=>n<=2));}
   await noDrop(u.id,'solo',m.id);
   const scores=mode==='2v2'?(outcome==='win'?[8,0,4,0]:outcome==='draw'?[5,5,5,5]:[0,8,0,4]):mode==='battle-royale'?[10,2,1,0]:outcome==='win'?[10,0]:outcome==='draw'?[5,5]:[0,10];
   await q("update public.matches set status='completed',current_turn=6,scores=$2 where id=$1",[m.id,scores]);
   await asUser(u.id,'finish_match',[m.id]);
   current=outcome==='win'?current+1:0;
   const receipt=await one("select amount,details from public.bf_coin_events where user_id=$1 and event_key=$2",[u.id,'solo:'+m.id]);
   const base=outcome==='win'?(mode==='battle-royale'?50:40):outcome==='draw'?25:15;
   assert.equal(receipt.amount,base+current*5);assert.equal(receipt.details.streak_bonus,current*5);assert.equal(receipt.details.win_streak,current);
   const wallet=await one('select balance from public.bf_wallets where user_id=$1',[u.id]);
   await asUser(u.id,'finish_match',[m.id]);await asUser(u.id,'finish_match',[m.id]);
   assert.equal((await one('select balance from public.bf_wallets where user_id=$1',[u.id])).balance,wallet.balance);
   const state=await asUser(u.id,'bf_economy_state');assert.equal(state.battle_streak.current,current);assert.equal(state.battle_streak.next_bonus,(current+1)*5);
  };
  await finish('1v1','win');await finish('1v1','win',true);await finish('2v2','win');
  await finish('1v1','loss');await finish('1v1','win');await finish('2v2','draw');await finish('battle-royale','win');
  console.log('PASS +5/+10/+15 increasing bonuses, loss/draw reset, all solo modes, ranked/casual shared counter, repeat finish idempotence and legal bot snapshots.');
  // Mixed-human online roster uses the same streak and exact-once receipts.
  const snapshot=(await one('select public.bf_deck($1,$2) value',[u.id,decks[0].id])).value;
  const room=await one("insert into public.bf_rooms(kind,mode,host_id,difficulty,wait_seconds,turn_seconds,grace_seconds,schedule,fill_at) values('private','2v2',$1,'normal',180,120,180,public.bf_random_schedule(),clock_timestamp()+interval '1 hour') returning id",[u.id]);
  for(let seat=0;seat<4;seat++){
   const human=seat<2,p=users[seat];
   await q("insert into public.bf_seats(room_id,seat,user_id,username,is_bot,team,deck_id,deck) values($1,$2,$3,$4,$5,$6,$7,$8)",[room.id,seat,human?p.id:null,human?'Human QA':'Punny QA '+seat,!human,seat%2,human?decks[seat].id:null,JSON.stringify(snapshot)]);
  }
  // A pre-migration waiting bot has a stale illegal roster; start repairs it.
  const stale=snapshot.map(c=>({...c,power:10}));await q('update public.bf_seats set deck=$2 where room_id=$1 and is_bot',[room.id,JSON.stringify(stale)]);
  await q('select public.bf_start($1)',[room.id]);
  for(const row of (await q('select deck from public.bf_seats where room_id=$1',[room.id])).rows){const counts={};for(const c of row.deck)counts[c.power]=(counts[c.power]||0)+1;assert(Object.values(counts).every(n=>n<=2));}
  const online=await one('select id from public.bf_matches where room_id=$1',[room.id]);
  for(const p of users)await noDrop(p.id,'online',online.id);
  await q("update public.bf_matches set state='completed',turn=6,scores=array[8,1,4,1] where id=$1",[online.id]);await q('select public.bf_reward($1)',[online.id]);
  assert.equal((await one('select current_streak from public.bf_arena_streaks where user_id=$1',[u.id])).current_streak,2);
  assert.equal((await one("select amount from public.bf_coin_events where user_id=$1 and event_key=$2",[u.id,'online:'+online.id])).amount,50);
  assert.equal((await one('select current_streak from public.bf_arena_streaks where user_id=$1',[v.id])).current_streak,0);
  const balances=(await q('select user_id,balance from public.bf_wallets where user_id=any($1) order by user_id',[users.map(p=>p.id)])).rows;
  await q('select public.bf_reward($1)',[online.id]);assert.deepEqual((await q('select user_id,balance from public.bf_wallets where user_id=any($1) order by user_id',[users.map(p=>p.id)])).rows,balances);
  await q('set local role authenticated');await q("select set_config('request.jwt.claim.sub',$1,true)",[u.id]);
  assert.equal((await q('select * from public.bf_arena_streaks where user_id=$1',[v.id])).rows.length,0);await q('reset role');
  await denied(async()=>{await q('set local role authenticated');await q('update public.bf_arena_streaks set current_streak=999');},/permission denied/);
  await denied(()=>asUser(u.id,'bf_credit_coins',[u.id,'cheat','match',999,{}]),/permission denied/);
  console.log('PASS online human team rewards, bot legality, cross-solo/online streak, duplicate online settlement, private counters and denied client coin/streak writes.');
  await q('rollback');
  }
  // Committed QA-only fixtures for actual authenticated browser screens.
  await q('begin');
  await q("with numbered as(select id,row_number() over(order by id)-1 n from public.cards where owner_id=$1) update public.cards c set power=(n.n%6)::integer,copies=2 from numbered n where c.id=n.id",[u.id]);
  const ids=(await q('select id from public.cards where owner_id=$1 order by id limit 12',[u.id])).rows.map(c=>c.id);
  const legacy=await asUser(u.id,'save_deck',['Old deck — repair me',ids]);
  await q('update public.cards set power=1 where id=$1',[ids[0]]);
  const valid=[...ids];valid[0]=ids[6];
  const legal=await asUser(u.id,'save_deck',['Legal arena roster',valid]);
  const won=await asUser(u.id,'start_match',['1v1','normal',legal.id]);await noDrop(u.id,'solo',won.id);
  await q("update public.matches set status='completed',current_turn=6,scores=array[9,1] where id=$1",[won.id]);await asUser(u.id,'finish_match',[won.id]);await q('commit');
  await q('begin');
  const preview=await asUser(u.id,'bf_ranked_start',['1v1','normal',legal.id]);
  const prior=Array.from({length:5},(_,t)=>({turn:t+1,choices:preview.deck_snapshot.participants.map(p=>({seat:p.seat,card_id:p.deck[t].id})),points:[0,0],scores:[0,0]}));
  await q('update public.matches set current_turn=5,turn_log=$2 where id=$1',[preview.id,JSON.stringify(prior)]);await noDrop(u.id,'solo',preview.id);await q('commit');
  const version=await(await fetch('http://127.0.0.1:9230/json/version')).json();socket=new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((resolve,reject)=>{socket.onopen=resolve;socket.onerror=reject});let seq=0;const pending=new Map();
  cmd=(method,params={})=>new Promise((resolve,reject)=>{const id=++seq;pending.set(id,{resolve,reject,method});socket.send(JSON.stringify({id,method,params}))});
  socket.onmessage=e=>{const r=JSON.parse(e.data);if(r.id){const p=pending.get(r.id);if(p){pending.delete(r.id);r.error?p.reject(new Error(p.method+': '+r.error.message)):p.resolve(r.result)}}};
  context=(await cmd('Target.createBrowserContext')).browserContextId;const target=(await cmd('Target.createTarget',{url:'about:blank',browserContextId:context})).targetId;b=await browserTab(target,9230);
  await b.cmd('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await b.navigate('/login');await b.wait("!!document.querySelector('[data-testid=input-email]')");
  await b.fill('[data-testid=input-email]',u.email);await b.fill('[data-testid=input-password]',u.password);
  await b.click('[data-testid=button-auth-submit]');
  await b.wait("!document.querySelector('[data-testid=input-email]')");
  fs.mkdirSync(root+'/generated-artifacts/arena-streak-decks',{recursive:true});
  const click=async(selector)=>{
   const p=await b.evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});if(!e)throw Error('missing control');e.scrollIntoView({block:'center',inline:'center',behavior:'instant'});const r=e.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;if(!e.contains(document.elementFromPoint(x,y)))throw Error('control obscured');return{x,y}})()`);
   await b.cmd('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',clickCount:1,...p});await b.cmd('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',clickCount:1,...p});
  };
  const shot=async(name)=>fs.writeFileSync(root+`/generated-artifacts/arena-streak-decks/${name}.png`,Buffer.from((await b.cmd('Page.captureScreenshot',{format:'png'})).data,'base64'));
  await b.navigate('/play');await b.wait("document.querySelector('[data-testid=text-streak-current]')?.textContent.includes('1')");
  assert((await b.evaluate("document.querySelector('[data-testid=text-streak-next]').textContent")).includes('+10'));
  assert.equal(await b.evaluate(`document.querySelector('[data-testid=select-deck-solo]').value===${JSON.stringify(legal.id)}`),true);
  await shot('battle-streak-mobile');
  await b.navigate('/battle?match='+preview.id);await b.wait("!!document.querySelector('[data-testid=badge-final-turn-double]')");
  const objective=await b.evaluate("document.querySelector('[data-testid=text-objective]').textContent");
  assert(objective.includes('Mythic')&&objective.includes('+2 always'));
  await shot('ranked-final-turn-mobile');
  await q('delete from public.matches where id=$1',[preview.id]);
  await b.navigate('/online');await b.wait("!!document.querySelector('[data-testid=select-deck-quick]')");
  assert.equal(await b.evaluate(`document.querySelector('[data-testid=select-deck-quick] option[value="${legacy.id}"]').disabled`),true);
  await b.navigate('/decks');await b.wait(`!!document.querySelector('[data-testid=status-deck-invalid-${legacy.id}]')`);
  assert.equal(await b.evaluate(`document.querySelector('[data-testid=button-duplicate-deck-${legacy.id}]').disabled`),true);
  await click(`[data-testid=button-edit-deck-${legacy.id}]`);
  await b.wait("!!document.querySelector('[data-testid=power-cap-strip]')");
  assert.equal(await b.evaluate("document.querySelector('[data-testid=button-save-deck]').disabled"),true);
  assert((await b.evaluate("document.querySelector('[data-testid=text-power-count-1]').textContent")).includes('3/2'));
  assert.equal(await b.evaluate(`document.querySelector('[data-testid=button-add-card-${ids[1]}]').disabled`),true);
  await click('[data-testid=button-randomize-deck]');
  await b.wait("document.querySelector('[data-testid=button-save-deck]')?.disabled===false");
  const counts=await b.evaluate("Array.from(document.querySelectorAll('[data-testid^=text-power-count-]')).map(e=>e.textContent)");
  assert(counts.every(t=>!/[3-9]\/2/.test(t)));await shot('deck-power-caps-mobile');
  await click('[data-testid=button-save-deck]');
  await b.wait(`!!document.querySelector('[data-testid=row-deck-${legacy.id}]')&&!document.querySelector('[data-testid=status-deck-invalid-${legacy.id}]')&&!document.querySelector('[data-testid=button-save-deck]')`);
  const saved=await one('select card_ids from public.decks where id=$1',[legacy.id]);assert.equal(saved.card_ids.length,12);
  const savedPowers=(await q('select c.power,count(*)::integer n from public.decks d cross join lateral unnest(d.card_ids) x(id) join public.cards c on c.id=x.id where d.id=$1 group by c.power',[legacy.id])).rows;
  assert(savedPowers.every(p=>p.n<=2));
  await b.navigate('/results?match='+won.id);await b.wait("!!document.querySelector('[data-testid=text-coin-breakdown]')");
  const text=await b.evaluate("document.querySelector('[data-testid=text-coin-breakdown]').textContent");
  assert.match(text,/Base \+40.*streak bonus \+5.*win streak 1.*\+45/);await shot('reward-breakdown-mobile');
  console.log('PASS authenticated mobile UI: streak and next bonus, valid default deck, old deck repair, blocked Power adds/save, legal randomization, online invalid option and real reward breakdown.');
 }finally{
  await q('rollback').catch(()=>{});
  if(context&&cmd)await cmd('Target.disposeBrowserContext',{browserContextId:context}).catch(()=>{});
  if(b)b.close();if(socket)socket.close();
  for(const p of users)await admin.auth.admin.deleteUser(p.id).catch(()=>{});
  await db.end().catch(()=>{});
 }
}
main().catch(e=>{console.error(e.stack||e);process.exitCode=1});
