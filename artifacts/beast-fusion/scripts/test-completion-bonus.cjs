// Real SQL completion hooks and delivery in rollback; real signed-in UI for a recorded private reward.
const fs=require('node:fs'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {browserTab,sleep}=require('./browser-test-tools.cjs');
const {createClient}=require('../node_modules/@supabase/supabase-js');
const {Chess}=require('../../api-server/node_modules/chess.js');
const root=require('node:path').resolve(__dirname,'../../..'),uuid=()=>crypto.randomUUID();
const {Client}=require(root+'/node_modules/.pnpm/'+fs.readdirSync(root+'/node_modules/.pnpm').find(n=>n.startsWith('pg@'))+'/node_modules/pg');
async function main(){
 const service=createClient(process.env.VITE_SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false}});
 const accounts=[];let db,b,socket,context,cmd;
 try{
  db=new Client({connectionString:process.env.SUPABASE_DATABASE_URL,connectionTimeoutMillis:10000,query_timeout:30000,
   ssl:{ca:fs.readFileSync('/tmp/supabase-ca.crt','utf8'),rejectUnauthorized:true}});await db.connect();
  for(let i=0;i<2;i++){
   const email=`drop-${crypto.randomBytes(6).toString('hex')}@example.test`,password=crypto.randomBytes(24).toString('base64url');
   const c=await service.auth.admin.createUser({email,password,email_confirm:true,user_metadata:{username:'DropQA'+crypto.randomBytes(4).toString('hex')}});
   if(c.error)throw c.error;const uid=c.data.user.id;accounts.push({uid,email,password});
   await db.query("select set_config('request.jwt.claim.sub',$1,false)",[uid]);await db.query('select public.initialize_profile()');
   const client=createClient(process.env.VITE_SUPABASE_URL,process.env.VITE_SUPABASE_ANON_KEY,{auth:{persistSession:false}});
   const login=await client.auth.signInWithPassword({email,password});if(login.error)throw login.error;accounts[i].client=client;
  }
  const uid=accounts[0].uid;await db.query("select set_config('request.jwt.claim.sub',$1,false)",[uid]);
  await db.query('begin');
  // Exact 5/100 threshold, immutable rolls and no history rerolls.
  await db.query("select public.bf_record_completion_drop($1,'chess',gen_random_uuid()) from generate_series(1,2000)",[uid]);
  const sample=(await db.query("select count(*)::int n,count(*) filter(where status='pending')::int won from public.bf_completion_card_drops where user_id=$1",[uid])).rows[0];
  assert.equal(sample.n,2000);assert(sample.won>=40&&sample.won<=170);
  const first=(await db.query('select * from public.bf_completion_card_drops where user_id=$1 limit 1',[uid])).rows[0];
  for(let i=0;i<4;i++)await db.query('select public.bf_record_completion_drop($1,$2,$3)',[uid,first.source,first.source_id]);
  assert.equal((await db.query('select roll from public.bf_completion_card_drops where user_id=$1 and source=$2 and source_id=$3',[uid,first.source,first.source_id])).rows[0].roll,first.roll);
  await db.query('delete from public.bf_completion_card_drops where user_id=$1',[uid]);
  // YouKnow and Blackjack: real completion trigger, win/loss/draw, every human seat and no bots.
  for(const game of ['youknow','blackjack'])for(const format of ['solo','four']){
   const id=uuid(),capacity=format==='four'?4:2,mode=game==='youknow'&&format==='four'?'teams':'solo';
   await db.query("insert into public.bf_mini_rooms(id,game,code,invite_token,host_id,capacity,status,mode) values($1,$2,$3,$4,$5,$6,'active',$7)",[id,game,uuid(),uuid(),uid,capacity,mode]);
   await db.query("insert into public.bf_mini_seats(room_id,seat,user_id,username,is_bot) values($1,0,$2,'Drop QA',false),($1,1,null,'Punny Bot',true)",[id,uid]);
   await db.query("update public.bf_mini_rooms set status='completed',state=$1::jsonb where id=$2",[JSON.stringify({game,results:[{seat:0,outcome:mode==='teams'?'loss':'draw',coins:0},{seat:1,outcome:'win',coins:20}]}),id]);
   await db.query("update public.bf_mini_rooms set status='completed' where id=$1",[id]);
   assert.equal((await db.query('select count(*)::int n from public.bf_completion_card_drops where source_id=$1',[id])).rows[0].n,1);
  }
  // Chess terminal outcomes qualify; resignation and an unfinished game do not.
  for(const outcome of ['win','loss','draw','resigned']){
   const id=uuid(),position=JSON.stringify({outcome:'playing'}),receipt=JSON.stringify({account_xp:0,coins:0,level_before:1,level_after:1});
   await db.query("insert into public.bf_chess_games(id,user_id,request_id,number,difficulty,color,position) values($1,$2,$3,(select coalesce(max(number),0)+1 from public.bf_chess_games where user_id=$2),'easy','w',$4)",[id,uid,uuid(),position]);
   assert.equal((await db.query('select count(*)::int n from public.bf_completion_card_drops where source_id=$1',[id])).rows[0].n,0);
   await db.query('update public.bf_chess_games set position=$1::jsonb,finished_at=clock_timestamp(),receipt=$2::jsonb where id=$3',[JSON.stringify({outcome}),receipt,id]);
   assert.equal((await db.query('select count(*)::int n from public.bf_completion_card_drops where source_id=$1',[id])).rows[0].n,outcome==='resigned'?0:1);
  }
  // Beastdoku solved puzzles, not abandoned attempts.
  for(const solved of [true,false]){
   const id=uuid(),board=Array(81).fill(1);
   await db.query("insert into public.bf_beastdoku_puzzles(id,user_id,request_id,number,difficulty,givens,solution,board) values($1,$2,$3,(select coalesce(max(number),0)+1 from public.bf_beastdoku_puzzles where user_id=$2),'easy',$4,$4,$4)",[id,uid,uuid(),board]);
   await db.query(solved?"update public.bf_beastdoku_puzzles set completed_at=clock_timestamp(),receipt='{}' where id=$1":"update public.bf_beastdoku_puzzles set abandoned_at=clock_timestamp() where id=$1",[id]);
   assert.equal((await db.query('select count(*)::int n from public.bf_completion_card_drops where source_id=$1',[id])).rows[0].n,solved?1:0);
  }
  const odds=(await db.query('select public.bf_reward_odds() d')).rows[0].d.completion_card;
  assert.equal(odds.chance,5);assert.equal(odds.no_card_chance,95);assert(odds.note.includes('Care Den'));
  // A private winning-roll fixture exercises actual uniform delivery, twice, without persisting discoveries.
  const id=uuid();await db.query("insert into public.bf_completion_card_drops(user_id,source,source_id,roll,status) values($1,'chess',$2,0,'pending')",[uid,id]);
  const result=(await db.query("select public.bf_completion_card_bonus('chess',$1) d",[id])).rows[0].d.drops[0];
  assert.equal(result.status,'awarded');assert.equal(result.newly_awarded,true);assert(result.card.owner_id===uid);
  assert((await db.query('select 1 from public.bf_crate_animal_pool where id=$1',[result.card.source_catalog_id])).rowCount===1);
  const again=(await db.query("select public.bf_completion_card_bonus('chess',$1) d",[id])).rows[0].d.drops[0];assert.equal(again.newly_awarded,false);assert.equal(again.card.id,result.card.id);
  assert.deepEqual((await db.query("select public.bf_completion_card_bonus('chess',$1) d",[uuid()])).rows[0].d.drops,[]);
  await db.query('rollback'); // Including any first-discovery trigger and all original economy values.
  // Keep a recorded, already-delivered common starter reward solely for native UI verification.
  const card=(await db.query("update public.cards set copies=copies+1 where id=(select id from public.cards where owner_id=$1 and rarity='common' limit 1) returning *",[uid])).rows[0];
  const game=uuid(),chess=new Chess();for(const m of ['e4','e5','Bc4','Nc6','Qh5','Nf6','Qxf7#'])chess.move(m);
  const pos={fen:chess.fen(),moves:chess.history(),turn:'b',check:true,legal_moves:[],outcome:'win',reason:'Checkmate',last_move:{from:'h5',to:'f7',san:'Qxf7#'}};
  await db.query("insert into public.bf_chess_games(id,user_id,request_id,number,difficulty,color,position,finished_at,receipt) values($1,$2,$3,1,'easy','w',$4,clock_timestamp(),$5)",[game,uid,uuid(),JSON.stringify(pos),JSON.stringify({account_xp:0,coins:0,level_before:1,level_after:1})]);
  await db.query("insert into public.bf_completion_card_drops(user_id,source,source_id,roll,status,card_id,card,awarded_at) values($1,'chess',$2,0,'awarded',$3,$4,clock_timestamp())",[uid,game,card.id,JSON.stringify(card)]);
  assert((await accounts[0].client.rpc('bf_record_completion_drop',{p_user:uid,p_source:'chess',p_id:uuid()})).error);
  assert((await accounts[0].client.from('bf_completion_card_drops').insert({user_id:uid,source:'chess',source_id:uuid(),roll:0,status:'pending'})).error);
  assert.equal((await accounts[1].client.from('bf_completion_card_drops').select('*').eq('user_id',uid)).data.length,0);
  assert.deepEqual((await accounts[1].client.rpc('bf_completion_card_bonus',{p_source:'chess',p_id:game})).data.drops,[]);
  const meta=await(await fetch('http://127.0.0.1:9230/json/version')).json();socket=new WebSocket(meta.webSocketDebuggerUrl);let seq=0;const waiters=new Map();
  await new Promise((resolve,reject)=>{socket.onopen=resolve;socket.onerror=reject});
  socket.onmessage=e=>{const m=JSON.parse(e.data);if(m.id){const p=waiters.get(m.id);waiters.delete(m.id);m.error?p.reject(Error(m.error.message)):p.resolve(m.result)}};
  cmd=(method,params={})=>new Promise((resolve,reject)=>{const id=++seq;waiters.set(id,{resolve,reject});socket.send(JSON.stringify({id,method,params}))});
  context=(await cmd('Target.createBrowserContext')).browserContextId;
  b=await browserTab((await cmd('Target.createTarget',{url:'about:blank',browserContextId:context})).targetId,9230);
  await b.navigate('/minigames/chess');await b.wait("!!document.querySelector('[data-testid=input-email]')");
  await b.fill('[data-testid=input-email]',accounts[0].email);await b.fill('[data-testid=input-password]',accounts[0].password);await b.click('[data-testid=button-auth-submit]');
  await b.wait("!!document.querySelector('[data-testid=panel-completion-card-bonus]')",30000);
  assert((await b.evaluate("document.querySelector('[data-testid=text-completion-card-name]').innerText")).includes(card.name));
  await b.evaluate("document.querySelector('[data-testid=panel-completion-card-bonus]').scrollIntoView({block:'center'})");await sleep(500);
  assert.equal(await b.evaluate('document.documentElement.scrollWidth>innerWidth+2'),false);
  fs.mkdirSync(root+'/generated-artifacts/completion-bonus',{recursive:true});
  fs.writeFileSync(root+'/generated-artifacts/completion-bonus/mobile.png',Buffer.from((await b.cmd('Page.captureScreenshot',{format:'png'})).data,'base64'));
  await b.navigate('/odds');await b.wait("document.querySelector('#completion-card')?.innerText.includes('5%')",30000);
  await b.cmd('Page.reload');await b.wait("document.querySelector('#completion-card')?.innerText.includes('95%')",30000);
  console.log('PASS: 5/100 server rolls and sampling, immutable duplicate rolls, mini human/bot and draw/loss hooks, Chess/Sudoku completion exclusions, catalog-safe one-time delivery in rollback, private RLS/RPC access, signed-in mobile reward UI and published odds. No real discovery credits changed.');
 }finally{
  if(db)await db.query('rollback').catch(()=>{});
  b?.close();if(context)await cmd('Target.disposeBrowserContext',{browserContextId:context});socket?.close();
  await db?.end();for(const a of accounts){await a.client?.auth.signOut();const r=await service.auth.admin.deleteUser(a.uid);if(r.error)throw r.error;}
 }
}
main().catch(e=>{console.error(e.message);process.exitCode=1});
