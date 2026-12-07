// Ephemeral real account, real Auth/RPCs, private-only fixtures and cleanup.
const fs=require('node:fs'),crypto=require('node:crypto');
const {browserTab,sleep}=require('./browser-test-tools.cjs');
const {createClient}=require('../node_modules/@supabase/supabase-js');
const root=require('node:path').resolve(__dirname,'../../..');
const dir=fs.readdirSync(root+'/node_modules/.pnpm').find(n=>n.startsWith('pg@'));
const {Client}=require(root+`/node_modules/.pnpm/${dir}/node_modules/pg`);
async function main(){
 const service=createClient(process.env.VITE_SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false}});
 let uid,db,b,browserSocket,browserCmd,context;
 try{
  const email=`care-ui-${crypto.randomBytes(5).toString('hex')}@example.test`,password=crypto.randomBytes(24).toString('base64url');
  const created=await service.auth.admin.createUser({email,password,email_confirm:true,user_metadata:{username:'CareUI'+crypto.randomBytes(3).toString('hex')}});
  if(created.error)throw created.error;uid=created.data.user.id;
  const u=new URL(process.env.SUPABASE_DATABASE_URL);for(const k of['sslmode','sslrootcert','sslcert','sslkey'])u.searchParams.delete(k);
  db=new Client({connectionString:u.toString(),ssl:{rejectUnauthorized:true,ca:fs.readFileSync('/tmp/supabase-ca.crt')}});
  await db.connect();await db.query("select set_config('request.jwt.claim.sub',$1,false)",[uid]);await db.query('select public.initialize_profile()');
  const {rows:[card]}=await db.query('select id from public.cards where owner_id=$1 order by id limit 1',[uid]);
  await db.query("select public.bf_care_action('select',$1::jsonb)",[JSON.stringify({card_id:card.id,request_id:crypto.randomUUID()})]);
  const meta=await(await fetch('http://127.0.0.1:9230/json/version')).json();
  browserSocket=new WebSocket(meta.webSocketDebuggerUrl);
  await new Promise((resolve,reject)=>{browserSocket.onopen=resolve;browserSocket.onerror=reject;});
  let seq=0;const pending=new Map();
  browserSocket.onmessage=e=>{const m=JSON.parse(e.data),p=pending.get(m.id);if(p){pending.delete(m.id);m.error?p.reject(new Error(m.error.message)):p.resolve(m.result)}};
  browserCmd=(method,params={})=>new Promise((resolve,reject)=>{const id=++seq;pending.set(id,{resolve,reject});browserSocket.send(JSON.stringify({id,method,params}))});
  context=(await browserCmd('Target.createBrowserContext')).browserContextId;
  const target=await browserCmd('Target.createTarget',{url:'about:blank',browserContextId:context});
  b=await browserTab(target.targetId,9230);
  await b.cmd('Page.addScriptToEvaluateOnNewDocument',{source:"localStorage.setItem('beast-fusion-theme','dark')"});
  await b.navigate('/minigames/care');await b.wait("!!document.querySelector('[data-testid=input-email]')");
  await b.fill('[data-testid=input-email]',email);await b.fill('[data-testid=input-password]',password);await b.click('[data-testid=button-auth-submit]');
  await b.wait("!!document.querySelector('.care-stage')");
  await b.wait("document.querySelector('[data-testid=text-care-xp]')?.innerText.includes('/ 200 XP')");
  if(await b.evaluate('document.documentElement.scrollWidth>innerWidth'))throw Error('Care Den mobile overflow');
  const result=await b.evaluate(`(()=>{
   const lum=rgb=>rgb.map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4}).reduce((s,v,i)=>s+v*[.2126,.7152,.0722][i],0);
   const contrast=(fg,bg)=>{const a=lum(fg),b=lum(bg);return(Math.max(a,b)+.05)/(Math.min(a,b)+.05)};
   const colors=['.care-name-row h2','.care-xprow','.care-stage .row-sub'].map(s=>{
    const c=getComputedStyle(document.querySelector(s)).color.match(/[\\d.]+/g).slice(0,3).map(Number);
    return {selector:s,ratio:Math.min(...[[60,66,37],[33,57,46],[25,46,44]].map(bg=>contrast(c,bg)))};
   });
   return{colors,background:getComputedStyle(document.querySelector('.care-stage')).backgroundImage};
  })()`);
  if(!result.background.includes('33, 57, 46')||result.colors.some(c=>c.ratio<4.5))throw Error('Care Den dark contrast failed: '+JSON.stringify(result));
  fs.writeFileSync('/tmp/beast-care-dark-mobile.png',Buffer.from((await b.cmd('Page.captureScreenshot',{format:'png'})).data,'base64'));
  if(!await b.evaluate("document.querySelector('.a-battle')?.innerText.includes('+50 XP')"))throw Error('Spar label outdated');
  await b.click('[data-testid=button-switch-card]');await b.wait("!!document.querySelector('.care-pick .row-title')");
  if(!await b.evaluate("getComputedStyle(document.querySelector('.care-pick .row-title')).color==='rgb(236, 230, 214)'"))throw Error('Picker name contrast not updated');
  await b.click('[data-testid=button-switch-card]');
  await b.click('[data-testid=button-theme-toggle]');await b.wait("document.documentElement.dataset.theme==='light'");
  if(!await b.evaluate("getComputedStyle(document.querySelector('.care-stage')).backgroundImage.includes('220, 233, 206')"))throw Error('Light palette changed');
  await b.navigate('/minigames/care');await b.wait("document.querySelector('[data-testid=text-care-xp]')?.innerText.includes('/ 200 XP')");
  await b.wait("document.querySelector('[data-testid=panel-explore-odds]')?.innerText.includes('12.5%')");
  await b.evaluate("document.querySelector('[data-testid=panel-explore-odds]').open=true");
  const preview=await b.evaluate("document.querySelector('[data-testid=panel-explore-odds]').innerText");
  if(preview.includes('XP loss')||!preview.includes('18.5%')||!preview.includes('26%'))throw Error('Wrong Care Den exploration preview');
  await b.click('[data-testid=button-start-explore]');
  await b.wait("!!document.querySelector('[data-testid=button-finish-explore]')");
  const {rows:[active]}=await db.query('select exploration from public.bf_care_active where user_id=$1',[uid]);
  const minutes=active.exploration.minutes,style=(25+3*(minutes-1))/2;
  await b.evaluate("document.querySelector('[data-testid=panel-explore-odds]').open=true");
  const trip=await b.evaluate("document.querySelector('[data-testid=panel-explore-odds]').innerText");
  if(trip.includes('XP loss')||!trip.includes(`${style}%`))throw Error('Current-trip odds differ from assigned duration');
  await b.navigate('/odds');
  await b.wait("!!document.querySelector('[data-testid=section-odds-exploration] .care-odds-tiers')");
  for(const theme of ['light','dark']){
   if(await b.evaluate("document.documentElement.dataset.theme")!==theme)await b.click('[data-testid=button-theme-toggle]');
   const shown=await b.evaluate(`Array.from(document.querySelectorAll('[data-testid=section-odds-exploration] .care-odds-tiers>div')).map(e=>({text:e.innerText,rows:Array.from(e.querySelectorAll('li')).map(li=>({label:li.querySelector('span').innerText,percent:li.querySelector('b').innerText}))}))`);
   if(shown.length!==10)throw Error('Missing exploration durations');
   shown.forEach((tier,i)=>{
    const chances=Object.fromEntries(tier.rows.map(r=>[r.label,r.percent]));
    if(chances['XP loss']||chances['Bonus style']!==`${(25+3*i)/2}%`||chances['XP gain']!==`${34-i}%`)throw Error('Incorrect exact odds on Odds page');
   });
   if(await b.evaluate('document.documentElement.scrollWidth>innerWidth'))throw Error('Odds mobile overflow');
   if(await b.evaluate(`Array.from(document.querySelectorAll('[data-testid=section-odds-exploration] .care-odds-tiers>div')).some(tile=>
    tile.scrollWidth>tile.clientWidth+1||Array.from(tile.querySelectorAll('li>*')).some(e=>e.scrollWidth>e.clientWidth+1))`))throw Error('Odds tile text is clipped');
   if(await b.evaluate("getComputedStyle(document.querySelector('[data-testid=section-odds-exploration] li span')).color")!=='rgb(230, 237, 229)')throw Error('Odds labels unreadable on dark tiles');
   await b.evaluate("document.querySelector('[data-testid=section-odds-exploration]').scrollIntoView()");
   fs.mkdirSync(root+'/generated-artifacts/care-exploration-tests',{recursive:true});
   fs.writeFileSync(root+`/generated-artifacts/care-exploration-tests/${theme}.png`,Buffer.from((await b.cmd('Page.captureScreenshot',{format:'png'})).data,'base64'));
  }
  // Never resolve a real random card find: that could create a public founder.
  // SQL fixtures test every reward and retry safely inside rollback.
  console.log('PASS: real signed-in mobile Care Den and all ten exact exploration odds, current trip, no XP-loss option, dark/light/no overflow, 200 XP/reload, readable card names and unchanged +50 spar label.');
 }catch(e){
  if(b)console.error('Care UI failure screen:',await b.evaluate("({path:location.pathname,text:document.body.innerText.slice(0,1000)})").catch(()=>null));
  throw e;
 }finally{b?.close();if(context)await browserCmd('Target.disposeBrowserContext',{browserContextId:context});browserSocket?.close();if(db)await db.end();if(uid){const r=await service.auth.admin.deleteUser(uid);if(r.error)throw r.error;}}
}
main().catch(e=>{console.error('Care UI test failed:',e.message);process.exitCode=1});
