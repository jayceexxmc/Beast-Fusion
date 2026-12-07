// Isolated real Auth accounts and actual API/browser play; never modify real player fixtures.
const fs=require('node:fs'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {browserTab,sleep}=require('./browser-test-tools.cjs');
const {createClient}=require('../node_modules/@supabase/supabase-js');
const root=require('node:path').resolve(__dirname,'../../..');
const pgPath=fs.readdirSync(root+'/node_modules/.pnpm').find(n=>n.startsWith('pg@'));
const {Client}=require(root+`/node_modules/.pnpm/${pgPath}/node_modules/pg`);
const {Chess}=require(root+'/artifacts/api-server/node_modules/chess.js');
function position(moves) {
 const c=new Chess();for(const m of moves)c.move(m);
 return {fen:c.fen(),moves,turn:c.turn(),check:c.isCheck(),outcome:'playing',reason:'',last_move:null,
  legal_moves:c.moves({verbose:true}).map(m=>({from:m.from,to:m.to,...(m.promotion?{promotion:m.promotion}:{})}))};
}
async function main(){
 const admin=createClient(process.env.VITE_SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false}});
 const users=[],miniRooms=[];let db,b,socket,cmd,context;
 try{
  db=new Client({connectionString:process.env.SUPABASE_DATABASE_URL,connectionTimeoutMillis:12000,query_timeout:20000,ssl:{ca:fs.readFileSync('/tmp/supabase-ca.crt','utf8'),rejectUnauthorized:true}});await db.connect();
  for(let n=0;n<2;n++){
   const tag=crypto.randomBytes(6).toString('hex'),email=`chess-${tag}@example.test`,password=crypto.randomBytes(24).toString('base64url');
   const created=await admin.auth.admin.createUser({email,password,email_confirm:true,user_metadata:{username:'ChessQA'+tag}});if(created.error)throw created.error;
   const u={id:created.data.user.id,email,password};users.push(u);
   u.client=createClient(process.env.VITE_SUPABASE_URL,process.env.VITE_SUPABASE_ANON_KEY,{auth:{persistSession:false}});
   const login=await u.client.auth.signInWithPassword({email,password});if(login.error)throw login.error;u.token=login.data.session.access_token;
   const initialized=await u.client.rpc('initialize_profile');if(initialized.error)throw initialized.error;
  }
  const api=async(action,body,u=users[0])=>{
   const r=await fetch('http://127.0.0.1:80/api/beast/chess/'+action,{method:body?'POST':'GET',headers:{...(u?{Authorization:'Bearer '+u.token}:{}),'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(22000)});
   return {status:r.status,data:await r.json()};
  };
  const state=async()=>(await api('state')).data;
  const start=async(difficulty='normal',color='w')=>{
   const r=await api('start',{difficulty,color,request_id:crypto.randomUUID()});assert.equal(r.status,200,r.data.error);return r.data.game;
  };
  const fixture=async(g,moves)=>{
   const p=position(moves);
   const r=await db.query('update public.bf_chess_games set position=$1::jsonb,version=version+1 where id=$2 and user_id=$3 and finished_at is null',[JSON.stringify(p),g.id,users[0].id]);
   assert.equal(r.rowCount,1);return(await state()).game;
  };
  const action=async(g,move,extra={})=>api('move',{game_id:g.id,version:g.version,request_id:crypto.randomUUID(),move,...extra});
  console.log('Phase: authenticated API, legal moves, ownership, private RPCs and idempotent actions');
  assert.equal((await api('state',null,null)).status,401);
  assert.equal((await api('start',{difficulty:'expert',color:'w',request_id:crypto.randomUUID()})).status,400);
  const nonce=crypto.randomUUID();
  let r=await api('start',{difficulty:'normal',color:'w',request_id:nonce});assert.equal(r.status,200,r.data.error);let g=r.data.game;
  assert.equal((await api('start',{difficulty:'normal',color:'w',request_id:nonce})).data.game.id,g.id);
  assert.equal((await start('hard','b')).id,g.id,'One active game: new start resumes rather than replacing');
  assert.equal((await action(g,{from:'e2',to:'e5'})).status,400);
  assert.equal((await api('resign',{game_id:g.id,version:g.version,request_id:crypto.randomUUID()},users[1])).status,400);
  assert((await users[0].client.from('bf_chess_games').select('*')).error);
  assert((await users[0].client.rpc('bf_chess_commit',{p_user:users[0].id,p_id:g.id,p_request:crypto.randomUUID(),p_version:g.version,p_position:{outcome:'win'}})).error);
  const moveNonce=crypto.randomUUID(),body={game_id:g.id,version:g.version,move:{from:'e2',to:'e4'},request_id:moveNonce,outcome:'win',account_xp:999999};
  const moved=await Promise.all([api('move',body),api('move',body)]);
  for(const a of moved)assert.equal(a.status,200,a.data.error);
  assert.equal(moved[0].data.game.version,g.version+1);assert.equal(moved[0].data.game.position.moves.length,2);
  assert.equal((await action(g,{from:'d2',to:'d4'})).status,409);
  const before=g;g=(await state()).game;
  assert.equal((await api('move',body)).data.game.version,g.version,'Exact replay does not add another move');
  assert.equal((await db.query('select total_xp from public.profiles where id=$1',[users[0].id])).rows[0].total_xp,0,'Injected payout ignored');
  const counts=(await db.query("select count(*)::int as n from public.bf_chess_actions where game_id=$1",[g.id])).rows[0];assert.equal(counts.n,1);
  console.log('Phase: signed-in browser clicks, mouse drag, real touch drag, new-document refresh');
  const info=await(await fetch('http://127.0.0.1:9230/json/version')).json();
  socket=new WebSocket(info.webSocketDebuggerUrl);await new Promise((ok,reject)=>{socket.onopen=ok;socket.onerror=reject});
  let seq=0;const waits=new Map();socket.onmessage=e=>{const x=JSON.parse(String(e.data));if(x.id&&waits.has(x.id)){const f=waits.get(x.id);waits.delete(x.id);x.error?f.reject(x.error):f.resolve(x.result)}};
  cmd=(method,params={})=>new Promise((resolve,reject)=>{const id=++seq;waits.set(id,{resolve,reject});socket.send(JSON.stringify({id,method,params}))});
  context=(await cmd('Target.createBrowserContext')).browserContextId;
  const tab=await cmd('Target.createTarget',{url:'about:blank',browserContextId:context});b=await browserTab(tab.targetId,9230);
  await b.navigate('/minigames/chess');await b.wait("!!document.querySelector('[data-testid=input-email]')",30000);
  await b.fill('[data-testid=input-email]',users[0].email);await b.fill('[data-testid=input-password]',users[0].password);
  await b.click('[data-testid=button-auth-submit]');
  const loaded=()=>b.wait("document.querySelectorAll('[data-testid^=chess-square-]').length===64 && !document.querySelector('[data-testid=status-chess-thinking]')",30000);
  await loaded();
  const reload=async()=>{await b.evaluate("window.__chessOld=true");await b.cmd('Page.reload');await b.wait("!window.__chessOld",30000);await loaded()};
  const uiMove=async(from,to)=>{
   const old=(await state()).game.version;await b.click(`[data-testid=chess-square-${from}]`);await b.click(`[data-testid=chess-square-${to}]`);
   for(let i=0;i<70;i++){await sleep(150);const s=await state();if(s.game.version>old){await loaded();return s.game}}
   throw new Error('Click move did not commit');
  };
  g=await fixture(g,[]);await reload();g=await uiMove('e2','e4');assert.equal(g.position.moves[0],'e4');
  await reload();assert.equal((await state()).game.position.moves.length,2);
  const drag=async(from,to,touch=false)=>{
   await b.evaluate("window.scrollTo(0,0)");
   const coords=await b.evaluate(`(()=>{const get=s=>{const r=document.querySelector('[data-testid=chess-square-'+s+']').getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2}};return{a:get(${JSON.stringify(from)}),b:get(${JSON.stringify(to)})}})()`);
   if(touch){
    await b.cmd('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{...coords.a,id:1,radiusX:4,radiusY:4}]});await sleep(70);
    for(let i=1;i<=5;i++){await b.cmd('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:coords.a.x+(coords.b.x-coords.a.x)*i/5,y:coords.a.y+(coords.b.y-coords.a.y)*i/5,id:1,radiusX:4,radiusY:4}]});await sleep(35)}
    await b.cmd('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
   }else{
    await b.cmd('Input.dispatchMouseEvent',{type:'mousePressed',...coords.a,button:'left',buttons:1,clickCount:1});await sleep(70);
    for(let i=1;i<=5;i++){await b.cmd('Input.dispatchMouseEvent',{type:'mouseMoved',x:coords.a.x+(coords.b.x-coords.a.x)*i/5,y:coords.a.y+(coords.b.y-coords.a.y)*i/5,button:'left',buttons:1});await sleep(35)}
    await b.cmd('Input.dispatchMouseEvent',{type:'mouseReleased',...coords.b,button:'left',buttons:0,clickCount:1});
   }
   for(let i=0;i<70;i++){await sleep(150);const s=await state();if(s.game.position.moves.length>=2){await loaded();return s.game}}
   throw new Error(`${touch?'Touch':'Mouse'} drag did not commit`);
  };
  g=await fixture(g,[]);await reload();g=await drag('d2','d4');assert.equal(g.position.moves[0],'d4');
  g=await fixture(g,[]);await reload();await b.cmd('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:5});
  g=await drag('c2','c4',true);assert.equal(g.position.moves[0],'c4');await b.cmd('Emulation.setTouchEmulationEnabled',{enabled:false});
  // Special-move browser UI uses only legally reached positions in the exact QA user's game.
  g=await fixture(g,['a4','h5','a5','h4','a6','h3','axb7','hxg2']);await reload();
  await b.click('[data-testid=chess-square-b7]');await b.click('[data-testid=chess-square-a8]');
  await b.wait("!!document.querySelector('[data-testid=button-chess-promotion-n]')");
  await b.click('[data-testid=button-chess-promotion-n]');await sleep(1000);await loaded();g=(await state()).game;
  assert.equal(new Chess(g.position.fen).get('a8')?.type,'n');
  await b.click('[data-testid=button-chess-resign]');await b.click('[data-testid=button-chess-confirm-resign]');
  await b.wait("document.querySelector('[data-testid=status-chess-rewards]')?.innerText.includes('+0 XP')",30000);
  assert.equal((await state()).game.receipt.coins,0);
  await b.click('[data-testid=button-chess-easy]');await b.click('[data-testid=button-chess-black]');await b.click('[data-testid=button-chess-start]');
  await loaded();await b.wait("!document.querySelector('[data-testid=button-chess-start]')?.textContent.includes('Dealing')",30000);
  g=(await state()).game;assert.equal(g.difficulty,'easy');assert.equal(g.color,'b');assert.equal(g.position.moves.length,1);
  await b.click('[data-testid=button-chess-resign]');await b.click('[data-testid=button-chess-confirm-resign]');
  await b.wait("document.querySelector('[data-testid=status-chess-rewards]')?.innerText.includes('+0 XP')",30000);
  console.log('Phase: actual checkmates/draws/losses, both reward tiers and concurrent exactly-once payout');
  for(const [difficulty,color,moves,move,xp,coins,outcome] of [
   ['easy','w',['e4','e5','Bc4','Nc6','Qh5','Nf6'],{from:'h5',to:'f7'},50,25,'win'],
   ['easy','b',['Nf3','Nf6','Ng1','Ng8','Nf3','Nf6','Ng1'],{from:'f6',to:'g8'},25,12,'draw'],
   ['normal','w',['e4','e5','Bc4','Nc6','Qh5','Nf6'],{from:'h5',to:'f7'},100,50,'win'],
   ['hard','w',['e4','e5','Bc4','Nc6','Qh5','Nf6'],{from:'h5',to:'f7'},200,100,'win'],
   ['normal','b',['Nf3','Nf6','Ng1','Ng8','Nf3','Nf6','Ng1'],{from:'f6',to:'g8'},50,25,'draw'],
   ['hard','b',['Nf3','Nf6','Ng1','Ng8','Nf3','Nf6','Ng1'],{from:'f6',to:'g8'},100,50,'draw'],
   ['normal','w',['f3','e5'],{from:'g2',to:'g4'},25,5,'loss'],
  ]){
   g=await start(difficulty,color);g=await fixture(g,moves);
   if(difficulty==='normal'&&outcome==='win'){
    await reload();g=await uiMove(move.from,move.to);
    await b.wait("document.querySelector('[data-testid=status-chess-rewards]')?.innerText.includes('+100 XP')",30000);
   }else{
    const request_id=crypto.randomUUID(),payload={game_id:g.id,version:g.version,move,request_id,difficulty:'hard',coins:999999};
    const resolved=await Promise.all([api('move',payload),api('move',payload)]);
    for(const a of resolved){assert.equal(a.status,200,a.data.error);assert.equal(a.data.game.receipt.account_xp,xp);assert.equal(a.data.game.receipt.coins,coins)}
    g=resolved[0].data.game;assert.equal((await api('move',payload)).data.game.version,g.version);
   }
   assert.equal(g.position.outcome,outcome);assert.equal(g.receipt.account_xp,xp);assert.equal(g.receipt.coins,coins);
  }
  const profile=(await db.query('select total_xp,level from public.profiles where id=$1',[users[0].id])).rows[0];assert.deepEqual(profile,{total_xp:550,level:4});
  const events=(await db.query("select count(*)::int as count,sum(amount)::int as coins from public.bf_coin_events where user_id=$1 and event_key like 'chess:%'",[users[0].id])).rows[0];assert.deepEqual(events,{count:7,coins:267});
  const tiers=(await state()).stats.by_difficulty;
  for(const d of ['easy','normal','hard'])assert.equal(tiers[d].wins,1);
  // Isolated completed-room fixtures exercise the real results trigger, not browser-provided win counters.
  for(const [game,mode,capacity,outcome] of [
   ['youknow','solo',2,'win'],['youknow','teams',4,'win'],['youknow','solo',4,'win'],
   ['blackjack','solo',2,'win'],['blackjack','solo',2,'draw'],['blackjack','solo',2,'loss'],
  ]){
   const id=crypto.randomUUID();miniRooms.push(id);
   await db.query("insert into public.bf_mini_rooms(id,game,code,invite_token,host_id,capacity,status,mode) values($1,$2,$3,$4,$5,$6,'active',$7)",
    [id,game,crypto.randomBytes(8).toString('hex').toUpperCase(),crypto.randomBytes(24).toString('hex'),users[0].id,capacity,mode]);
   await db.query("insert into public.bf_mini_seats(room_id,seat,user_id,username,is_bot,ready) values($1,0,$2,'Record QA',false,true)",[id,users[0].id]);
   const result=JSON.stringify({game,results:[{seat:0,outcome,coins:20,bet:10}]});
   await db.query("update public.bf_mini_rooms set status='completed',state=$1::jsonb,updated_at=clock_timestamp() where id=$2",[result,id]);
   await db.query("update public.bf_mini_rooms set status='completed' where id=$1",[id]);
  }
  assert((await users[0].client.from('bf_minigame_records').insert({user_id:users[0].id,game:'blackjack',mode:'dealer',match_id:crypto.randomUUID(),outcome:'win'})).error);
  g=await start('hard','b');assert.equal(g.position.moves.length,1);assert.equal(g.position.turn,'b');await reload();
  const wallet=(await db.query('select balance from public.bf_wallets where user_id=$1',[users[0].id])).rows[0].balance;
  await b.wait(`document.querySelector('[data-testid=text-balance-header]')?.innerText==='${wallet.toLocaleString()}'`,30000);
  fs.mkdirSync(root+'/generated-artifacts/chess-tests',{recursive:true});
  for(const [width,height,dark] of [[390,844,false],[1440,900,true]]){
   await b.cmd('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<600});
   await b.evaluate(`document.documentElement.classList.toggle('dark',${dark});window.scrollTo(0,0)`);await sleep(200);
   const bounds=await b.evaluate("({width:innerWidth,scroll:document.documentElement.scrollWidth,squares:document.querySelectorAll('[data-testid^=chess-square-]').length,first:document.querySelector('[data-testid^=chess-square-]').getAttribute('data-square')})");
   assert(bounds.scroll<=bounds.width+1);assert.equal(bounds.squares,64);assert.equal(bounds.first,'h1','Black board orientation');
   assert(await b.evaluate("[...document.querySelectorAll('[data-testid^=chess-square-]')].every(e=>{const r=e.getBoundingClientRect();return Math.abs(r.width-r.height)<1})"),'All 64 cells must remain square, even empty ranks');
   const image=await b.cmd('Page.captureScreenshot',{format:'png'});fs.writeFileSync(root+`/generated-artifacts/chess-tests/${dark?'desktop-dark':'mobile'}.png`,Buffer.from(image.data,'base64'));
  }
  await b.navigate('/minigames');await b.wait("!!document.querySelector('[data-testid=link-minigames-chess]')");
  await b.wait("document.querySelector('[data-testid=text-minigame-wins-chess]')?.innerText==='3'",30000);
  for(const d of ['easy','normal','hard'])assert.equal(await b.evaluate(`document.querySelector('[data-testid=text-minigame-wins-chess-${d}]').innerText`),'1');
  const getRecords=async(u)=>{const r=await fetch('http://127.0.0.1:80/api/beast/minigame-records',{headers:{Authorization:'Bearer '+u.token}});assert.equal(r.status,200);return r.json()};
  assert.equal((await getRecords(users[0])).chess.wins,3);
  const records=await getRecords(users[0]);assert.equal(records.youknow.wins,3);assert.equal(records.youknow.played,3);
  for(const mode of ['solo','teams','royale'])assert.equal(records.youknow.modes.find(x=>x.mode===mode).wins,1);
  assert.deepEqual(records.blackjack,{played:3,wins:1,losses:1,draws:1});
  await b.wait("document.querySelector('[data-testid=text-minigame-wins-youknow]')?.innerText==='3' && document.querySelector('[data-testid=text-minigame-wins-blackjack]')?.innerText==='1'",30000);
  await b.evaluate("window.__recordsOldDoc=true");await b.cmd('Page.reload');
  await b.wait("!window.__recordsOldDoc && document.querySelector('[data-testid=text-minigame-wins-chess]')?.innerText==='3' && document.querySelector('[data-testid=text-minigame-wins-youknow]')?.innerText==='3'",30000);
  const panelShot=await b.cmd('Page.captureScreenshot',{format:'png'});fs.writeFileSync(root+'/generated-artifacts/chess-tests/records-desktop.png',Buffer.from(panelShot.data,'base64'));
  assert.equal((await getRecords(users[1])).chess.wins,0);
  assert((await users[0].client.rpc('bf_minigame_records',{p_user:users[1].id})).error);
  console.log('PASS Chess Easy/Normal/Hard and private per-game records: click/mouse/touch, promotion, persistence, legal moves, tier payouts, duplicate-safe 3 wins (one per tier), 550 XP/267 chess coins, mode stats, responsive themes and menu.');
 }catch(e){
  console.error('Original Chess test failure:',e.message);
  if(b)console.error('Chess UI diagnostic:',await b.evaluate("({balance:document.querySelector('[data-testid=text-balance-header]')?.innerText,error:document.querySelector('[data-testid=status-chess-error]')?.innerText,coins:document.querySelector('[data-testid=link-balance]')?.getAttribute('aria-label')})").catch(()=>null));
  if(db&&users[0])console.error('QA wallet diagnostic:',(await db.query('select balance from public.bf_wallets where user_id=$1',[users[0].id])).rows);
  throw e;
 }
 finally{
  b?.close();if(context)await cmd('Target.disposeBrowserContext',{browserContextId:context});socket?.close();
  if(db){await db.query("set statement_timeout='5s'");await sleep(1000);for(const id of miniRooms)await db.query('delete from public.bf_mini_rooms where id=$1',[id]);for(const u of users){for(let n=0;n<2;n++){try{await db.query('delete from auth.users where id=$1',[u.id]);break}catch(e){if(n===1){console.error('Chess fixture cleanup failed:',e.code);process.exitCode=1}else await sleep(1000)}}}await db.end()}
 }
}
main().catch(e=>{console.error(e.stack||e.message);process.exitCode=1});
