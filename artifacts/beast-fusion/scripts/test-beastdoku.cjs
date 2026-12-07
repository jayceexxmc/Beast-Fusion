// Real Auth, API, database and browser checks using only isolated temporary users.
const fs=require('node:fs'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {browserTab,sleep}=require('./browser-test-tools.cjs');
const {createClient}=require('../node_modules/@supabase/supabase-js');
const root=require('node:path').resolve(__dirname,'../../..');
const pgPath=fs.readdirSync(root+'/node_modules/.pnpm').find(n=>n.startsWith('pg@'));
const {Client}=require(root+`/node_modules/.pnpm/${pgPath}/node_modules/pg`);
async function main(){
 const admin=createClient(process.env.VITE_SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false}});
 const users=[];let db,b,socket,cmd,context;
 try{
  db=new Client({connectionString:process.env.SUPABASE_DATABASE_URL,connectionTimeoutMillis:12000,query_timeout:20000,ssl:{ca:fs.readFileSync('/tmp/supabase-ca.crt','utf8'),rejectUnauthorized:true}});await db.connect();
  console.log('Phase: isolated Auth accounts');
  for(let n=0;n<2;n++){
   const tag=crypto.randomBytes(6).toString('hex'),email=`beastdoku-${tag}@example.test`,password=crypto.randomBytes(24).toString('base64url');
   const result=await admin.auth.admin.createUser({email,password,email_confirm:true,user_metadata:{username:'DokuQA'+tag}});if(result.error)throw result.error;
   const u={id:result.data.user.id,email,password};users.push(u);
   u.client=createClient(process.env.VITE_SUPABASE_URL,process.env.VITE_SUPABASE_ANON_KEY,{auth:{persistSession:false}});
   const login=await u.client.auth.signInWithPassword({email,password});if(login.error)throw login.error;u.token=login.data.session.access_token;
   const init=await u.client.rpc('initialize_profile');if(init.error)throw init.error;
  }
  const api=async(action,body,u=users[0])=>{
   const r=await fetch('http://127.0.0.1:80/api/beast/beastdoku/'+action,{method:body?'POST':'GET',headers:{...(u?{Authorization:'Bearer '+u.token}:{}),'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(20000)});
   return{status:r.status,data:await r.json()};
  };
  const row=async(id)=>(await db.query('select * from public.bf_beastdoku_puzzles where id=$1 and user_id=$2',[id,users[0].id])).rows[0];
  console.log('Phase: API ownership, privacy, locked clues and version checks');
  assert.equal((await api('state',null,null)).status,401);
  assert.equal((await api('start',{difficulty:'hard',request_id:crypto.randomUUID()})).status,400);
  const nonce=crypto.randomUUID();
  const first=await api('start',{difficulty:'easy',request_id:nonce});assert.equal(first.status,200,first.data.error);
  let p=first.data.puzzle;assert.equal(p.givens.filter(Boolean).length,46);assert.equal(p.difficulty,'easy');
  assert(!Object.hasOwn(p,'solution'));assert(!JSON.stringify(first.data).includes('"solution"'));
  assert.equal((await api('start',{difficulty:'easy',request_id:nonce})).data.puzzle.id,p.id);
  assert.equal((await api('start',{difficulty:'normal',request_id:crypto.randomUUID()})).data.puzzle.id,p.id);
  const bad=[...p.board];const clue=p.givens.findIndex(Boolean);bad[clue]=p.givens[clue]%9+1;
  assert.equal((await api('save',{puzzle_id:p.id,version:p.version,board:bad})).status,400);
  assert.equal((await api('save',{puzzle_id:p.id,version:p.version,board:Array(80).fill(0)})).status,400);
  assert.equal((await api('complete',{puzzle_id:p.id,version:p.version,board:p.board})).status,400);
  assert.equal((await api('save',{puzzle_id:p.id,version:p.version,board:p.board},users[1])).status,400);
  assert((await users[0].client.from('bf_beastdoku_puzzles').select('solution')).error);
  assert((await users[0].client.rpc('bf_beastdoku_complete',{p_user:users[0].id,p_id:p.id,p_version:p.version,p_board:(await row(p.id)).solution})).error);
  const firstBlank=p.givens.indexOf(0),record=await row(p.id),partial=[...p.board];partial[firstBlank]=record.solution[firstBlank];
  const saved=await api('save',{puzzle_id:p.id,version:p.version,board:partial});assert.equal(saved.status,200);assert.equal(saved.data.puzzle.version,p.version+1);
  assert.equal((await api('save',{puzzle_id:p.id,version:p.version,board:p.board})).status,409);
  p=saved.data.puzzle;
  assert.equal((await api('start',{difficulty:'normal',request_id:crypto.randomUUID(),replace_id:crypto.randomUUID()})).status,409);
  const rls=(await db.query("select relrowsecurity from pg_class where oid='public.bf_beastdoku_puzzles'::regclass")).rows[0];assert(rls.relrowsecurity);
  console.log('Phase: signed-in mobile UI, input, erase, autosave and refresh');
  const meta=await(await fetch('http://127.0.0.1:9230/json/version')).json();socket=new WebSocket(meta.webSocketDebuggerUrl);
  await new Promise((yes,no)=>{socket.onopen=yes;socket.onerror=no});
  let seq=0;const pending=new Map();
  socket.onmessage=e=>{const m=JSON.parse(e.data);if(m.id){const a=pending.get(m.id);pending.delete(m.id);m.error?a.no(Error(m.error.message)):a.yes(m.result)}};
  cmd=(method,params={})=>new Promise((yes,no)=>{const id=++seq;pending.set(id,{yes,no});socket.send(JSON.stringify({id,method,params}))});
  context=(await cmd('Target.createBrowserContext')).browserContextId;
  b=await browserTab((await cmd('Target.createTarget',{url:'about:blank',browserContextId:context})).targetId,9230);
  await b.navigate('/minigames/beastdoku');await b.wait("!!document.querySelector('[data-testid=input-email]')");
  await b.fill('[data-testid=input-email]',users[0].email);await b.fill('[data-testid=input-password]',users[0].password);await b.click('[data-testid=button-auth-submit]');
  await b.wait("document.querySelectorAll('[data-testid^=beastdoku-cell-]').length===81",45000);
  assert.equal(await b.evaluate(`document.querySelector('[data-testid=beastdoku-cell-${firstBlank}]').innerText`),String(partial[firstBlank]));
  await b.click(`[data-testid=beastdoku-cell-${firstBlank}]`);await b.click('[data-testid=button-beastdoku-erase]');
  await b.wait(`document.querySelector('[data-testid=beastdoku-cell-${firstBlank}]').innerText===''`);
  await b.click(`[data-testid=beastdoku-number-${record.solution[firstBlank]}]`);
  await b.wait("document.querySelector('[data-testid=status-beastdoku-save]').innerText.includes('All changes saved')");
  await b.evaluate('window.previousDokuDocument=true');await b.cmd('Page.reload',{ignoreCache:true});
  await b.wait(`!window.previousDokuDocument && document.querySelector('[data-testid=beastdoku-cell-${firstBlank}]')?.innerText==='${partial[firstBlank]}'`,45000);
  // Keyboard events exercise the real input handler; solution read only for this QA fixture.
  async function fillPuzzle(id){
   const current=await row(id);
   await b.evaluate(`(()=>{const givens=${JSON.stringify(current.givens)},solution=${JSON.stringify(current.solution)};for(let i=0;i<81;i++)if(!givens[i])document.querySelector('[data-testid=beastdoku-cell-'+i+']').dispatchEvent(new KeyboardEvent('keydown',{key:String(solution[i]),bubbles:true}));})()`);
   await b.wait("!document.querySelector('[data-testid=button-beastdoku-complete]').disabled",30000);
   return current.solution;
  }
  await fillPuzzle(p.id);await b.click('[data-testid=button-beastdoku-complete]');
  await b.wait("document.querySelector('[data-testid=status-beastdoku-rewards]')?.innerText.includes('+50 XP')",30000);
  const done=(await api('state')).data;assert(done.puzzle.completed_at);
  assert.equal(done.puzzle.receipt.coins,25);assert.equal(done.stats.easy_completed,1);
  await b.wait("document.querySelector('[data-testid=text-beastdoku-easy-cleared]')?.innerText==='1' && document.querySelector('[data-testid=text-beastdoku-normal-cleared]')?.innerText==='0' && document.querySelector('[data-testid=text-beastdoku-total-cleared]')?.innerText==='1'");
  await b.evaluate("window.__clearedOldDoc=true");await b.cmd('Page.reload');
  await b.wait("!window.__clearedOldDoc && document.querySelector('[data-testid=text-beastdoku-easy-cleared]')?.innerText==='1' && document.querySelector('[data-testid=text-beastdoku-normal-cleared]')?.innerText==='0'",30000);
  const retry=await Promise.all([1,2,3].map(()=>api('complete',{puzzle_id:p.id,version:1,board:record.solution})));
  assert(retry.every(r=>r.status===200));
  console.log('Phase: Normal, concurrent completion, level progression, endless new puzzles');
  await b.click('[data-testid=button-beastdoku-normal]');await b.click('[data-testid=button-beastdoku-new]');
  await b.wait("document.querySelectorAll('[data-testid^=beastdoku-cell-].given').length===36",30000);
  const normal=(await api('state')).data.puzzle;assert.equal(normal.difficulty,'normal');assert.equal(normal.number,2);
  const solution=await fillPuzzle(normal.id);
  // Let pending autosave finish, then race browser completion with another request.
  await b.wait("document.querySelector('[data-testid=status-beastdoku-save]').innerText.includes('All changes saved')",30000);
  const normalRow=await row(normal.id);await b.click('[data-testid=button-beastdoku-complete]');
  const racing=await api('complete',{puzzle_id:normal.id,version:normalRow.version,board:solution});assert.equal(racing.status,200,racing.data.error);
  await b.wait("document.querySelector('[data-testid=status-beastdoku-rewards]')?.innerText.includes('+100 XP')",30000);
  const final=(await api('state')).data;assert.equal(final.stats.completed,2);assert.equal(final.stats.normal_completed,1);
  assert.equal(final.puzzle.receipt.coins,50);assert.equal(final.puzzle.receipt.level_after,2);
  await b.wait("document.querySelector('[data-testid=text-beastdoku-easy-cleared]')?.innerText==='1' && document.querySelector('[data-testid=text-beastdoku-normal-cleared]')?.innerText==='1' && document.querySelector('[data-testid=text-beastdoku-total-cleared]')?.innerText==='2'");
  const profile=(await db.query('select total_xp,level from public.profiles where id=$1',[users[0].id])).rows[0];assert.equal(profile.total_xp,150);assert.equal(profile.level,2);
  const events=(await db.query("select count(*)::int as count,sum(amount)::int as coins from public.bf_coin_events where user_id=$1 and event_key like 'beastdoku:%'",[users[0].id])).rows[0];
  assert.deepEqual(events,{count:2,coins:75});
  const wallet=(await db.query('select balance from public.bf_wallets where user_id=$1',[users[0].id])).rows[0].balance;
  await b.wait(`document.querySelector('[data-testid=text-balance-header]')?.innerText==='${wallet.toLocaleString()}'`,30000);
  await b.click('[data-testid=button-beastdoku-new]');await b.wait("!document.querySelector('[data-testid=status-beastdoku-rewards]') && document.querySelectorAll('[data-testid^=beastdoku-cell-]').length===81",30000);
  assert.equal((await api('state')).data.puzzle.number,3);
  fs.mkdirSync(root+'/generated-artifacts/beastdoku-tests',{recursive:true});
  for(const [width,height,dark] of [[390,844,false],[1440,900,true]]){
   await b.cmd('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<700});
   await b.evaluate(`document.documentElement.classList.toggle('dark',${dark})`);
   assert.equal(await b.evaluate('document.documentElement.scrollWidth>innerWidth+2'),false);
   const bound=await b.evaluate("(()=>{const r=document.querySelector('[role=grid]').getBoundingClientRect();return {x:r.x,right:r.right,width:r.width}})()");assert(bound.x>=0&&bound.right<=width+1);
   fs.writeFileSync(root+`/generated-artifacts/beastdoku-tests/${dark?'desktop-dark':'mobile'}.png`,Buffer.from((await b.cmd('Page.captureScreenshot',{format:'png'})).data,'base64'));
  }
  // Replacing an unfinished puzzle requires confirmation; cancel preserves it.
  await b.click('[data-testid=button-beastdoku-easy]');await b.click('[data-testid=button-beastdoku-new]');
  await b.wait("!!document.querySelector('[data-testid=button-beastdoku-confirm-replace]')");
  await b.click('[data-testid=button-beastdoku-cancel-replace]');assert.equal((await api('state')).data.puzzle.number,3);
  await b.click('[data-testid=button-beastdoku-new]');await b.click('[data-testid=button-beastdoku-confirm-replace]');
  await b.wait("document.querySelectorAll('[data-testid^=beastdoku-cell-].given').length===46",30000);
  const fresh=(await api('state')).data.puzzle;assert.equal(fresh.number,4);
  const freshRow=await row(fresh.id),blank=fresh.givens.indexOf(0);
  await b.click(`[data-testid=beastdoku-cell-${blank}]`);await b.click(`[data-testid=beastdoku-number-${freshRow.solution[blank]}]`);
  // Leave immediately (before the debounce) through the page's save-and-back link.
  await b.click('[data-testid=link-beastdoku-back]');await b.wait("!!document.querySelector('[data-testid=link-minigames-beastdoku]')");
  assert.equal((await api('state')).data.puzzle.board[blank],freshRow.solution[blank]);
  assert.equal((await api('state')).data.stats.completed,2);
  const recordsResponse=await fetch('http://127.0.0.1:80/api/beast/minigame-records',{headers:{Authorization:'Bearer '+users[0].token}});
  assert.equal(recordsResponse.status,200);const records=await recordsResponse.json();
  assert.deepEqual(records.beastdoku,{cleared:2,easy:1,normal:1});assert.equal(records.chess.wins,0);
  console.log('PASS Beastdoku: real Easy/Normal completion; locked clues; keyboard/keypad/erase; saved refresh; hidden solutions; ownership and RLS/RPC restrictions; stale-version conflicts; idempotent start; concurrent/duplicate rewards exactly once; 150 XP/75 coins/level 2; unlimited replay; mobile/desktop themes and menu entry.');
 }catch(error){
  console.error('Original Beastdoku test failure:',error.message);throw error;
 }finally{
  b?.close();if(context)await cmd('Target.disposeBrowserContext',{browserContextId:context});socket?.close();
  if(db){
   await db.query("set statement_timeout='5s'");
   await sleep(1000);
   for(const u of users){
    for(let attempt=0;attempt<2;attempt++){
     try{await db.query('delete from auth.users where id=$1',[u.id]);break}
     catch(error){if(attempt===1){console.error('Isolated fixture cleanup failed:',error.code);process.exitCode=1}else await sleep(1000)}
    }
   }
   await db.end();
  }
 }
}
main().catch(e=>{console.error(e.stack||e.message);process.exitCode=1});
