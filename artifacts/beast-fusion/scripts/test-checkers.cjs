// Real Auth/API/UI, confined to disposable users. Fixed miss rolls prevent QA first-discovery credits.
const fs=require('node:fs'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {browserTab,sleep}=require('./browser-test-tools.cjs');
const {createClient}=require('../node_modules/@supabase/supabase-js');
const root=require('node:path').resolve(__dirname,'../../..'),uuid=()=>crypto.randomUUID();
const {Client}=require(root+'/node_modules/.pnpm/'+fs.readdirSync(root+'/node_modules/.pnpm').find(n=>n.startsWith('pg@'))+'/node_modules/pg');
const engine=require('/tmp/checkers-engine.cjs');
async function main(){
 const service=createClient(process.env.VITE_SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false}});
 const users=[];let db,b,socket,context,cmd;
 try{
  db=new Client({connectionString:process.env.SUPABASE_DATABASE_URL,ssl:{ca:fs.readFileSync('/tmp/supabase-ca.crt','utf8'),rejectUnauthorized:true},query_timeout:30000});await db.connect();
  for(let i=0;i<2;i++){
   const email=`checkers-${crypto.randomBytes(5).toString('hex')}@example.test`,password=crypto.randomBytes(24).toString('base64url');
   const r=await service.auth.admin.createUser({email,password,email_confirm:true,user_metadata:{username:'CheckersQA'+crypto.randomBytes(3).toString('hex')}});
   if(r.error)throw r.error;const user={id:r.data.user.id,email,password};users.push(user);
   await db.query("select set_config('request.jwt.claim.sub',$1,false)",[user.id]);await db.query('select public.initialize_profile()');
   user.client=createClient(process.env.VITE_SUPABASE_URL,process.env.VITE_SUPABASE_ANON_KEY,{auth:{persistSession:false}});
   const login=await user.client.auth.signInWithPassword({email,password});if(login.error)throw login.error;user.token=login.data.session.access_token;
  }
  const api=async(action,body,user=users[0])=>{
   const r=await fetch(`http://127.0.0.1:80/api/beast/checkers/${action}`,{method:body?'POST':'GET',
    headers:{...(user?{Authorization:'Bearer '+user.token}:{}),...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
   return{status:r.status,data:await r.json()};
  };
  const state=async()=>{const r=await api('state');assert.equal(r.status,200,r.data.error);return r.data};
  const start=async(difficulty='easy',color='r')=>{const r=await api('start',{difficulty,color,request_id:uuid()});assert.equal(r.status,200,r.data.error);return r.data.game};
  const resign=async(g)=>{const r=await api('resign',{game_id:g.id,version:g.version,request_id:uuid()});assert.equal(r.status,200,r.data.error);return r.data};
  const fixedMiss=async(g)=>db.query("insert into public.bf_completion_card_drops(user_id,source,source_id,roll,status) values($1,'checkers',$2,95,'miss') on conflict do nothing",[users[0].id,g.id]);
  const fixture=async(g,pieces,extra={})=>{
   const board=Array(64).fill(0);for(const[at,p]of Object.entries(pieces))board[Number(at)]=p;
   const p={board,turn:g.color,moves:[],quiet:0,repetitions:{},outcome:'playing',reason:'',legal_moves:engine.legalMoves(board,g.color),...extra};
   await db.query('update public.bf_checkers_games set position=$1::jsonb,version=version+1 where id=$2 and user_id=$3',[JSON.stringify(p),g.id,users[0].id]);
   return(await state()).game;
  };
  assert.equal((await api('state',null,null)).status,401);
  assert.equal((await api('start',{difficulty:'expert',color:'r',request_id:uuid()})).status,400);
  const nonce=uuid();let r=await api('start',{difficulty:'easy',color:'r',request_id:nonce});assert.equal(r.status,200,r.data.error);let g=r.data.game;
  assert.equal((await api('start',{difficulty:'easy',color:'r',request_id:nonce})).data.game.id,g.id);
  assert.equal((await start('hard','b')).id,g.id);
  assert((await users[0].client.from('bf_checkers_games').select('*')).error);
  assert((await users[0].client.rpc('bf_checkers_commit',{p_user:users[0].id,p_id:g.id,p_request:uuid(),p_version:g.version,p_position:{outcome:'win'}})).error);
  assert.equal((await api('resign',{game_id:g.id,version:g.version,request_id:uuid()},users[1])).status,400);
  assert.equal((await api('move',{game_id:g.id,version:g.version,path:[42,3],request_id:uuid()})).status,400);
  const body={game_id:g.id,version:g.version,path:g.position.legal_moves[0].path,request_id:uuid(),outcome:'win',account_xp:999999};
  const dup=await Promise.all([api('move',body),api('move',body)]);for(const a of dup)assert.equal(a.status,200,a.data.error);
  assert.equal(dup[0].data.game.version,g.version+1);assert.equal(dup[0].data.game.position.moves.length,2);
  assert.equal(dup[0].data.game.position.outcome,'playing');
  assert.equal((await api('move',{...body,request_id:uuid()})).status,409);
  g=(await state()).game;const resigned=await resign(g);assert.equal(resigned.game.receipt.coins,0);
  assert.equal((await db.query("select count(*)::int n from public.bf_completion_card_drops where source='checkers' and source_id=$1",[g.id])).rows[0].n,0);
  for(const[difficulty,xp,coins]of[['easy',50,25],['normal',100,50],['hard',200,100]]){
   g=await start(difficulty);await fixedMiss(g);g=await fixture(g,{42:1,33:2,17:2});
   assert.equal((await api('move',{game_id:g.id,version:g.version,path:[42,24],request_id:uuid()})).status,400);
   const action={game_id:g.id,version:g.version,path:[42,24,10],request_id:uuid()};
   r=await api('move',action);assert.equal(r.status,200,r.data.error);assert.equal(r.data.game.position.outcome,'win');
   assert.equal(r.data.game.receipt.account_xp,xp);assert.equal(r.data.game.receipt.coins,coins);
   const before=(await db.query('select total_xp from public.profiles where id=$1',[users[0].id])).rows[0].total_xp;
   assert.equal((await api('move',action)).status,200);
   assert.equal((await db.query('select total_xp from public.profiles where id=$1',[users[0].id])).rows[0].total_xp,before);
   assert.equal((await db.query("select count(*)::int n from public.bf_coin_events where user_id=$1 and event_key=$2",[users[0].id,'checkers:'+g.id])).rows[0].n,1);
  }
  g=await start('easy','b');assert.equal(g.position.moves.length,1);assert.equal(g.position.turn,'b');await resign(g);
  g=await start('normal');await fixedMiss(g);g=await fixture(g,{42:3,14:4},{quiet:79});
  r=await api('move',{game_id:g.id,version:g.version,path:[42,33],request_id:uuid()});assert.equal(r.data.game.position.outcome,'draw');assert.equal(r.data.game.receipt.account_xp,50);
  g=await start('normal');await fixedMiss(g);g=await fixture(g,{24:1,8:2});
  r=await api('move',{game_id:g.id,version:g.version,path:[24,17],request_id:uuid()});
  assert.equal(r.status,200,r.data.error);assert.equal(r.data.game.position.outcome,'loss');assert.equal(r.data.game.receipt.coins,5);
  const records=await(await fetch('http://127.0.0.1:80/api/beast/minigame-records',{headers:{Authorization:'Bearer '+users[0].token}})).json();
  assert.equal(records.checkers.wins,3);for(const m of records.checkers.modes)assert.equal(m.wins,1);
  // Native signed-in mobile: initial layout, trusted taps, refresh restoration, then real capture win.
   g=await start('easy','b');
  await db.query('begin');
  await db.query("update public.bf_checkers_games set position=jsonb_set(position,'{outcome}','\"draw\"'),finished_at=clock_timestamp(),receipt='{}' where id=$1",[g.id]);
  const actualDrop=(await db.query("select roll,status from public.bf_completion_card_drops where user_id=$1 and source='checkers' and source_id=$2",[users[0].id,g.id])).rows;
  assert.equal(actualDrop.length,1);assert(actualDrop[0].roll>=0&&actualDrop[0].roll<100);
  await db.query('rollback');
  await fixedMiss(g);
  const version=await(await fetch('http://127.0.0.1:9230/json/version')).json();
  socket=new WebSocket(version.webSocketDebuggerUrl);await new Promise(resolve=>socket.addEventListener('open',resolve,{once:true}));
  let seq=0;const pending=new Map();socket.addEventListener('message',e=>{const m=JSON.parse(String(e.data));const p=pending.get(m.id);if(p){pending.delete(m.id);m.error?p.reject(Error(m.error.message)):p.resolve(m.result)}});
  cmd=(method,params={})=>new Promise((resolve,reject)=>{const id=++seq;pending.set(id,{resolve,reject});socket.send(JSON.stringify({id,method,params}))});
  context=(await cmd('Target.createBrowserContext')).browserContextId;b=await browserTab((await cmd('Target.createTarget',{url:'about:blank',browserContextId:context})).targetId,9230);
  await b.navigate('/minigames/checkers');await b.wait("!!document.querySelector('[data-testid=input-email]')");
  await b.fill('[data-testid=input-email]',users[0].email);await b.fill('[data-testid=input-password]',users[0].password);await b.click('[data-testid=button-auth-submit]');
  await b.wait("!!document.querySelector('[data-testid=board-checkers]')&&document.querySelectorAll('[data-testid^=checkers-square-]').length===64",30000);
  assert.equal(await b.evaluate('document.documentElement.scrollWidth>innerWidth+2'),false);
  const move=g.position.legal_moves[0].path;await b.click(`[data-testid=checkers-square-${move[0]}]`);await b.click(`[data-testid=checkers-square-${move[1]}]`);
  await b.wait("!document.querySelector('[data-testid=status-checkers-thinking]')",30000);await sleep(500);
   g=(await state()).game;assert.equal(g.version,2);
  await b.evaluate('window.__checkersDocument=1');await b.cmd('Page.reload');
  await b.wait("window.__checkersDocument!==1&&!!document.querySelector('[data-testid=board-checkers]')",30000);
  assert.equal((await state()).game.version,2);
   g=await fixture(g,{17:2,26:1,44:1});
  await b.click('[data-testid=button-reconnect-checkers]');await b.wait("!document.querySelector('[data-testid=status-checkers-thinking]')",30000);await sleep(400);
   await b.click('[data-testid=checkers-square-17]');await b.click('[data-testid=checkers-square-35]');
  assert.equal((await state()).game.finished_at,null,'A partial chain must not submit');
   await b.click('[data-testid=checkers-square-53]');
  await b.wait("!!document.querySelector('[data-testid=text-checkers-receipt]')",30000);
  assert((await b.evaluate("document.querySelector('[data-testid=text-checkers-receipt]').innerText")).includes('50'));
   const blackResult=(await state()).game.position.board;
   assert.equal(blackResult[26],0,'first piece jumped by black must be removed');
   assert.equal(blackResult[44],0,'second piece jumped by black must be removed');
  fs.mkdirSync(root+'/generated-artifacts/checkers',{recursive:true});
  fs.writeFileSync(root+'/generated-artifacts/checkers/mobile-result.png',Buffer.from((await b.cmd('Page.captureScreenshot',{format:'png'})).data,'base64'));
  await b.cmd('Emulation.setDeviceMetricsOverride',{width:1280,height:900,deviceScaleFactor:1,mobile:false});
  await b.evaluate("document.documentElement.dataset.theme='dark';document.documentElement.classList.add('dark')");await sleep(400);
  fs.writeFileSync(root+'/generated-artifacts/checkers/dark-desktop.png',Buffer.from((await b.cmd('Page.captureScreenshot',{format:'png'})).data,'base64'));
  await b.navigate('/minigames');await b.wait("!!document.querySelector('[data-testid=link-minigames-checkers]')&&document.querySelector('[data-testid=text-minigame-wins-checkers-easy]')?.textContent==='2'",30000);
   console.log('PASS real API all difficulties, legal/capture rules, black double-jump removal, bot turns, CAS/concurrent/idempotent moves and rewards, RLS/ownership, win/loss/draw/resign payouts, 5% completion eligibility, per-difficulty records; signed-in mobile tap chain, refresh restoration, results and hub; dark desktop screenshot.');
 }finally{
  b?.close();if(context)await cmd('Target.disposeBrowserContext',{browserContextId:context});socket?.close();await db?.end();
  for(const u of users){await u.client?.auth.signOut();const r=await service.auth.admin.deleteUser(u.id);if(r.error)throw r.error;}
 }
}
main().catch(e=>{console.error(e.message);process.exitCode=1});
