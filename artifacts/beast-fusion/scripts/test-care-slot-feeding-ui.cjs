// Verify slot-specific feeding targets an inactive pet and keeps the result in that slot.
const fs=require('node:fs'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {browserTab}=require('./browser-test-tools.cjs');
const {createClient}=require('../node_modules/@supabase/supabase-js');
const root=require('node:path').resolve(__dirname,'../../..');
const pgDir=fs.readdirSync(root+'/node_modules/.pnpm').find(n=>n.startsWith('pg@'));
const {Client}=require(root+`/node_modules/.pnpm/${pgDir}/node_modules/pg`);

async function main(){
  const service=createClient(process.env.VITE_SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false}});
  const player=createClient(process.env.VITE_SUPABASE_URL,process.env.VITE_SUPABASE_ANON_KEY,{auth:{persistSession:false}});
  const email=`care-feed-${crypto.randomBytes(6).toString('hex')}@example.test`;
  const password=crypto.randomBytes(24).toString('base64url');
  let uid,db,b,socket,context,cmd;
  try{
    const created=await service.auth.admin.createUser({email,password,email_confirm:true,user_metadata:{username:`CareFeed${crypto.randomBytes(4).toString('hex')}`}});
    if(created.error)throw created.error;
    uid=created.data.user.id;
    db=new Client({connectionString:process.env.SUPABASE_DATABASE_URL,ssl:{ca:fs.readFileSync('/tmp/supabase-ca.crt','utf8'),rejectUnauthorized:true}});
    await db.connect();
    await db.query("select set_config('request.jwt.claim.sub',$1,false)",[uid]);
    await db.query('select public.initialize_profile()');
    const cards=(await db.query("select id from public.cards where owner_id=$1 and category='Animal' order by id limit 2",[uid])).rows;
    assert.equal(cards.length,2,'QA account needs two starter animals');
    const action=async(p_action,payload={})=>{
      const result=await db.query('select public.bf_care_action($1,$2::jsonb) result',[p_action,JSON.stringify({...payload,request_id:crypto.randomUUID()})]);
      return result.rows[0].result;
    };
    await action('select',{card_id:cards[0].id});
    await action('assign_slot',{slot_number:2,card_id:cards[1].id});
    await action('activate_slot',{slot_number:2});
    await db.query('update public.bf_care_wallets set food=100 where user_id=$1',[uid]);
    await db.query("update public.bf_companions set level=1,xp=0,hunger=40,last_tick=clock_timestamp() where user_id=$1 and card_id=$2",[uid,cards[0].id]);

    const login=await player.auth.signInWithPassword({email,password});
    if(login.error)throw login.error;
    const meta=await(await fetch('http://127.0.0.1:9230/json/version')).json();
    socket=new WebSocket(meta.webSocketDebuggerUrl);
    let seq=0;const waiters=new Map();
    await new Promise((resolve,reject)=>{socket.onopen=resolve;socket.onerror=reject});
    socket.onmessage=e=>{const m=JSON.parse(e.data);if(m.id){const pending=waiters.get(m.id);if(pending){waiters.delete(m.id);m.error?pending.reject(Error(m.error.message)):pending.resolve(m.result)}}};
    cmd=(method,params={})=>new Promise((resolve,reject)=>{const id=++seq;waiters.set(id,{resolve,reject});socket.send(JSON.stringify({id,method,params}))});
    context=(await cmd('Target.createBrowserContext')).browserContextId;
    b=await browserTab((await cmd('Target.createTarget',{url:'about:blank',browserContextId:context})).targetId,9230);
    await b.cmd('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
    await b.navigate('/');
    await b.wait("!!document.querySelector('[data-testid=input-email]')");
    await b.fill('[data-testid=input-email]',email);
    await b.fill('[data-testid=input-password]',password);
    await b.click('[data-testid=button-auth-submit]');
    await b.wait("!!document.querySelector('[data-testid=link-mobile-care-den]')");
    await b.click('[data-testid=link-mobile-care-den]');
    await b.wait("!!document.querySelector('[data-testid=panel-feed-slot-1] summary')");
    assert.equal(await b.evaluate("!!document.querySelector('[data-testid=care-slot-1] .care-slot-inactive')"),true,'Pet one is inactive before feeding');
    await b.click('[data-testid=panel-feed-slot-1] summary');
    await b.wait("document.querySelector('[data-testid=button-feed-slot-1-1]')?.disabled===false");
    await b.click('[data-testid=button-feed-slot-1-1]');
    await b.wait("!!document.querySelector('[data-testid=panel-care-slot-event-1] [data-care-activity=feed]')");
    assert.equal(await b.evaluate("!!document.querySelector('[data-testid=care-slot-1] [data-testid=panel-care-slot-event-1]')"),true,'Feeding reward is rendered in the fed pet slot');
    assert.equal(await b.evaluate("document.querySelector('[data-testid=care-slot-2] .care-slot-active')?.innerText.includes('Using')"),true,'Feeding does not change the active pet');
    const persisted=(await db.query('select cp.xp,cp.hunger,w.food,a.card_id active_id from public.bf_companions cp join public.bf_care_wallets w on w.user_id=cp.user_id join public.bf_care_active a on a.user_id=cp.user_id where cp.user_id=$1 and cp.card_id=$2',[uid,cards[0].id])).rows[0];
    assert.equal(persisted.xp,20);
    assert.equal(persisted.hunger,50);
    assert.equal(persisted.food,99);
    assert.equal(persisted.active_id,cards[1].id);
    assert.equal(await b.evaluate('document.documentElement.scrollWidth<=innerWidth+2'),true,'Slot feed options do not overflow on mobile');
    console.log('PASS: inactive pet fed from its own slot; food, hunger and XP persisted; active pet unchanged; reward shown under correct slot.');
  }finally{
    b?.close();
    if(context&&cmd)await cmd('Target.disposeBrowserContext',{browserContextId:context});
    socket?.close();
    if(db)await db.end();
    await player.auth.signOut();
    if(uid){const removed=await service.auth.admin.deleteUser(uid);if(removed.error)throw removed.error;}
  }
}
main().catch(error=>{console.error(error.message);process.exitCode=1});
