// Real Auth/API checks in temporary two-human rooms; never changes real players.
const fs=require('node:fs'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {browserTab,sleep}=require('./browser-test-tools.cjs');
const {createClient}=require('../node_modules/@supabase/supabase-js');
const root=require('node:path').resolve(__dirname,'../../..');
const port=Number(process.env.BJ_STATUS_QA_PORT||9235);
const pgDir=fs.readdirSync(root+'/node_modules/.pnpm').find(n=>n.startsWith('pg@'));
const {Client}=require(root+`/node_modules/.pnpm/${pgDir}/node_modules/pg`);
async function main(){
 const service=createClient(process.env.VITE_SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false}});
 const users=[];let db,rid,b,socket,cmd,context;
 try{
  db=new Client({connectionString:process.env.SUPABASE_DATABASE_URL,connectionTimeoutMillis:15000,query_timeout:30000,ssl:{ca:fs.readFileSync('/tmp/supabase-ca.crt','utf8'),rejectUnauthorized:true}});await db.connect();
  for(let n=0;n<2;n++){
   const tag=crypto.randomBytes(5).toString('hex'),email=`bj-status-${tag}@example.test`,password=crypto.randomBytes(24).toString('base64url');
   const created=await service.auth.admin.createUser({email,password,email_confirm:true,user_metadata:{username:'StatusQA'+tag}});if(created.error)throw created.error;
   const u={uid:created.data.user.id,email,password};users.push(u);
   u.client=createClient(process.env.VITE_SUPABASE_URL,process.env.VITE_SUPABASE_ANON_KEY,{auth:{persistSession:false}});
   const login=await u.client.auth.signInWithPassword({email,password});if(login.error)throw login.error;u.token=login.data.session.access_token;
   const init=await u.client.rpc('initialize_profile');if(init.error)throw init.error;
   await db.query("select public.bf_credit_coins($1,'blackjack-status-ui-fixture','admin',100,'{}')",[u.uid]);
  }
  async function api(action,body,u=users[0]){
   const r=await fetch('http://127.0.0.1:80/api/beast/minigames/'+action,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+u.token,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});
   const data=await r.json();assert(r.ok,data.error);return data;
  }
  const room=await api('create',{game:'blackjack',capacity:2,private:true});rid=room.room.id;
  await api('join',{code:room.room.code},users[1]);
  await api('ready',{room_id:rid,bet:10});await api('ready',{room_id:rid,bet:10},users[1]);await api('start',{room_id:rid});
  const meta=await(await fetch(`http://127.0.0.1:${port}/json/version`)).json();socket=new WebSocket(meta.webSocketDebuggerUrl);
  await new Promise((resolve,reject)=>{socket.onopen=resolve;socket.onerror=reject});
  let seq=0;const pending=new Map();
  socket.onmessage=e=>{const m=JSON.parse(e.data);if(m.id){const p=pending.get(m.id);if(p){pending.delete(m.id);m.error?p.reject(Error(m.error.message)):p.resolve(m.result)}}};
  cmd=(method,params={})=>new Promise((resolve,reject)=>{const id=++seq;pending.set(id,{resolve,reject});socket.send(JSON.stringify({id,method,params}))});
  context=(await cmd('Target.createBrowserContext')).browserContextId;
  b=await browserTab((await cmd('Target.createTarget',{url:'about:blank',browserContextId:context})).targetId,port);
  await b.navigate(`/minigames/room/${rid}`);await b.wait("!!document.querySelector('[data-testid=input-email]')");
  await b.fill('[data-testid=input-email]',users[0].email);await b.fill('[data-testid=input-password]',users[0].password);await b.click('[data-testid=button-auth-submit]');
  await b.wait("!!document.querySelector('[data-testid=button-hit]')");
  const state=async()=>(await db.query('select state from public.bf_mini_rooms where id=$1',[rid])).rows[0].state;
  const original=await state();let step=original.step+100;
  const card=(rank,id)=>({...original.deck[0],id,rank,label:String(rank)});
  async function seed(ranks=[2,4],opponent='playing',dealerRanks){
   const st=structuredClone(original);step+=20;st.step=step;
   delete st.results;delete st.reveal_until;delete st.dealer_reveal_at;
   st.deadline=new Date(Date.now()+3600000).toISOString();
   st.players[0].hand=ranks.map((rank,i)=>card(rank,'me-'+i));st.players[0].status='playing';delete st.players[0].last_action;
   st.players[1].hand=[card(10,'other-a'),card(opponent==='bust'?13:7,'other-b')];
   if(opponent==='bust')st.players[1].hand.push(card(5,'other-c'));
   st.players[1].status=opponent;st.players[1].last_action={action:opponent==='stand'?'stand':'hit',step:step-1};
   st.deck=[card(3,'hit-three'),card(9,'hit-nine')];
   if(dealerRanks)st.dealer=dealerRanks.map((rank,i)=>card(rank,'dealer-'+i));
   await db.query('begin');
   await db.query('update public.bf_mini_seats set last_seen_at=clock_timestamp(),control_bot=false where room_id=$1',[rid]);
   await db.query("update public.bf_mini_rooms set status='active',state=$2::jsonb,version=version+1 where id=$1",[rid,JSON.stringify(st)]);
   await db.query('commit');
   await b.wait(`document.querySelector('.mg-status')?.innerText.includes('Step ${step}')`);
  }
  if(!process.env.BJ_REFUND_QA_ONLY&&!process.env.BJ_CARD_SIZE_QA_ONLY){
  await seed();await b.click('[data-testid=button-hit]');
  await b.wait("document.querySelector('[data-testid=bj-action-0]')?.innerText==='HIT!'");
  assert.equal((await state()).players[0].last_action.action,'hit');
  assert.equal(await b.evaluate("document.querySelector('[data-testid=bj-action-1]')?.innerText"),'HIT!');
  await sleep(3100);await b.click('[data-testid=button-stand]');
  await b.wait("document.querySelector('[data-testid=bj-action-0]')?.innerText==='STAND'");
  assert.equal((await state()).players[0].last_action.action,'stand');
  await seed([10,9]);await b.click('[data-testid=button-hit]');
  await b.wait("document.querySelector('[data-testid=bj-action-0]')?.innerText==='BUST'");
  assert.equal((await state()).players[0].status,'bust');
  // Refresh checks a new document and server-persisted bust, not the old DOM.
  await b.evaluate("window.oldBjPage=true");await b.cmd('Page.reload',{ignoreCache:true});
  await b.wait("!window.oldBjPage && document.querySelector('[data-testid=bj-action-0]')?.innerText==='BUST'");
  for(const status of ['stand','bust']){
   await seed([2,4],status);
   await b.wait(`document.querySelector('[data-testid=bj-action-1]')?.innerText==='${status.toUpperCase()}'`);
  }
  for(const [width,height] of [[390,844],[360,640],[844,390],[1440,900]]){
   await b.cmd('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<700});
   assert.equal(await b.evaluate('document.documentElement.scrollWidth>innerWidth+2'),false);
   assert.equal(await b.evaluate("getComputedStyle(document.querySelector('[data-testid=bj-action-1]')).position"),'absolute');
   const size=await b.evaluate("parseFloat(getComputedStyle(document.querySelector('[data-testid=bj-action-1]')).fontSize)");assert(size>=30);
   if(width<1000){
    const layout=await b.evaluate(`(()=>{const rect=s=>{const e=document.querySelector(s);if(!e)return null;const r=e.getBoundingClientRect();return{top:r.top,bottom:r.bottom,width:r.width,height:r.height,display:getComputedStyle(e).display}};return{viewport:[innerWidth,innerHeight],nav:rect('.mobile-nav'),dealer:rect('.mg-dealer'),opponents:rect('.mg-bj-players'),hand:rect('.mg-hand-panel'),handCards:rect('.mg-hand .mg-card'),hit:rect('[data-testid=button-hit]'),stand:rect('[data-testid=button-stand]'),timer:rect('.mg-status')}})()`);
    for(const key of ['dealer','opponents','hand','hit','stand','timer'])assert(layout[key]&&layout[key].width>0&&layout[key].height>0,`${key} not visible at ${width}x${height}`);
    if(width<700){const bottom=layout.nav?.top??height;for(const key of ['hit','stand'])assert(layout[key].bottom<=bottom+1,`${key} is obscured by mobile navigation at ${width}x${height}: ${JSON.stringify(layout[key])}`);assert(layout.handCards.bottom<=layout.hit.top+1,`Hand cards overlap the controls at ${width}x${height}: ${JSON.stringify(layout)}`);}
    fs.mkdirSync(root+'/generated-artifacts/blackjack-tests',{recursive:true});
    fs.writeFileSync(root+`/generated-artifacts/blackjack-tests/mobile-${width}x${height}.png`,Buffer.from((await b.cmd('Page.captureScreenshot',{format:'png'})).data,'base64'));
   }
  }
  fs.mkdirSync(root+'/generated-artifacts/blackjack-tests',{recursive:true});
  fs.writeFileSync(root+'/generated-artifacts/blackjack-tests/desktop-status.png',Buffer.from((await b.cmd('Page.captureScreenshot',{format:'png'})).data,'base64'));
  }
  fs.mkdirSync(root+'/generated-artifacts/blackjack-tests',{recursive:true});
  if(process.env.BJ_CARD_SIZE_QA_ONLY){
   for(const [width,height] of [[390,844],[360,640],[844,390],[1440,900]]){
    await b.cmd('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<1000});
    await b.cmd('Emulation.setTouchEmulationEnabled',{enabled:width<1000,maxTouchPoints:1});
    for(const count of [2,8]){
     await seed(Array(count).fill(2));
     await b.sleep(450);
     const layout=await b.evaluate(`(()=>{
      const hand=document.querySelector('.mg-hand'),card=hand.querySelector('.mg-card'),art=card.querySelector('.mg-art');
      const r=card.getBoundingClientRect(),a=art.getBoundingClientRect();
      return{width:r.width,height:r.height,artHeight:a.height,scrollWidth:hand.scrollWidth,clientWidth:hand.clientWidth,
       pageOverflow:document.documentElement.scrollWidth>innerWidth+2,
       rankSize:parseFloat(getComputedStyle(card.querySelector('.mg-badge')).fontSize)};
     })()`);
     assert(layout.width>=111&&layout.height>=155,'Readable fixed-size cards: '+JSON.stringify({width,height,count,...layout}));
     assert(Math.abs(layout.height/layout.width-1.4)<.03,'Card shape must not flatten: '+JSON.stringify(layout));
     assert(layout.artHeight>=110&&layout.rankSize>=18,'Art and values stay large: '+JSON.stringify(layout));
     assert.equal(layout.pageOverflow,false,'Only the hand, not the page, may overflow horizontally');
     if(count===8&&width<1000){
      assert(layout.scrollWidth>layout.clientWidth,'Large hands scroll instead of shrinking cards');
      await b.evaluate("document.querySelector('.mg-hand').scrollIntoView({block:'center'})");
      const point=await b.evaluate("(()=>{const r=document.querySelector('.mg-hand').getBoundingClientRect();return{x:r.left+r.width*.75,y:Math.max(1,Math.min(innerHeight-2,r.top+r.height/2))}})()");
      fs.writeFileSync(root+'/generated-artifacts/blackjack-tests/hand-before-swipe.png',Buffer.from((await b.cmd('Page.captureScreenshot',{format:'png'})).data,'base64'));
      await b.cmd('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{...point,id:1}]});
      for(let n=1;n<=8;n++){
       await b.cmd('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:point.x-n*24,y:point.y,id:1}]});
       await b.sleep(35);
      }
      await b.cmd('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
      await b.sleep(450);
      assert(await b.evaluate("document.querySelector('.mg-hand').scrollLeft>20"),'Trusted swipe did not scroll '+JSON.stringify({width,height,point,layout}));
     }
     fs.writeFileSync(root+'/generated-artifacts/blackjack-tests/hand-'+width+'x'+height+'-'+count+'.png',Buffer.from((await b.cmd('Page.captureScreenshot',{format:'png'})).data,'base64'));
    }
   }
   console.log('PASS Blackjack hand sizes/proportions, large readable artwork and ranks, 2/8 cards at phone portrait/landscape and desktop sizes, and trusted horizontal touch scrolling.');
   return;
  }
  await b.cmd('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await seed([10,9],'stand',[10,5]); // 19 + 3 = 22; dealer 15 + 9 = 24.
  await b.click('[data-testid=button-hit]');
  await b.wait("document.querySelector('.mg-verdict h2')?.textContent==='Bet refunded'",60000);
  assert.match(await b.evaluate("document.querySelector('[data-testid=text-blackjack-bust-refund]')?.textContent||''"),/full bet was refunded; this is not a win/);
  const refunded=(await state()).results.find(r=>r.seat===0);
  assert.equal(refunded.outcome,'draw');assert.equal(refunded.coins,10);assert.equal(refunded.refund_reason,'lower_bust');
  fs.writeFileSync(root+'/generated-artifacts/blackjack-tests/bust-refund-mobile.png',Buffer.from((await b.cmd('Page.captureScreenshot',{format:'png'})).data,'base64'));
  await b.evaluate("window.oldRefundPage=true");await b.cmd('Page.reload',{ignoreCache:true});
  await b.wait("!window.oldRefundPage&&document.querySelector('.mg-verdict h2')?.textContent==='Bet refunded'",45000);
  console.log('PASS Blackjack lower-bust refund explanation and returned stake, including a fresh-page reload.');
  if(!process.env.BJ_REFUND_QA_ONLY)console.log('PASS Blackjack self/opponent HIT/STAND/BUST, real server actions, refresh persistence, large bust overlay, mobile/desktop no overflow.');
 }finally{
  b?.close();if(context)await cmd('Target.disposeBrowserContext',{browserContextId:context});socket?.close();
  if(db){if(rid)await db.query('delete from public.bf_mini_rooms where id=$1',[rid]);await db.end()}
  for(const u of users){
   let error;
   for(let attempt=0;attempt<4;attempt++){
    const result=await service.auth.admin.deleteUser(u.uid);error=result.error;
    if(!error)break;await sleep(500*(attempt+1));
   }
   if(error)throw error;
  }
 }
}
main().catch(e=>{console.error(e.stack||e.message);process.exitCode=1});
