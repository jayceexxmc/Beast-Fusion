// Real authenticated UI; cosmetic fixture belongs only to a temporary account.
const fs=require('node:fs'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {browserTab,sleep}=require('./browser-test-tools.cjs');
const {createClient}=require('../node_modules/@supabase/supabase-js');
const root=require('node:path').resolve(__dirname,'../../..');
const pgDir=fs.readdirSync(root+'/node_modules/.pnpm').find(n=>n.startsWith('pg@'));
const {Client}=require(root+`/node_modules/.pnpm/${pgDir}/node_modules/pg`);
async function main(){
 const service=createClient(process.env.VITE_SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false}});
 let uid,db,b,socket,context,cmd;
 try{
  const email=`styles-${crypto.randomBytes(6).toString('hex')}@example.test`,password=crypto.randomBytes(24).toString('base64url');
  const created=await service.auth.admin.createUser({email,password,email_confirm:true,user_metadata:{username:`StylesQA${crypto.randomBytes(3).toString('hex')}`}});
  if(created.error)throw created.error;uid=created.data.user.id;
  db=new Client({connectionString:process.env.SUPABASE_DATABASE_URL,ssl:{ca:fs.readFileSync('/tmp/supabase-ca.crt','utf8'),rejectUnauthorized:true}});await db.connect();
  await db.query("select set_config('request.jwt.claim.sub',$1,false)",[uid]);await db.query('select public.initialize_profile()');
  await db.query('insert into public.bf_admin_users(user_id) values($1)',[uid]);
  await db.query("select public.bf_admin_player_adjust('grant_cosmetic',$1::jsonb)",[JSON.stringify({target_id:uid,request_id:crypto.randomUUID(),reason:'Private style gallery QA fixture',quantity:1,cosmetic_key:'galaxy'})]);
  const catalog=(await db.query('select key,kind,name from public.bf_cosmetic_catalog')).rows;
  const meta=await(await fetch('http://127.0.0.1:9230/json/version')).json();socket=new WebSocket(meta.webSocketDebuggerUrl);let seq=0;const waiters=new Map();
  await new Promise((resolve,reject)=>{socket.onopen=resolve;socket.onerror=reject});
  socket.onmessage=e=>{const m=JSON.parse(e.data);if(m.id){const p=waiters.get(m.id);if(p){waiters.delete(m.id);m.error?p.reject(Error(m.error.message)):p.resolve(m.result)}}};
  cmd=(method,params={})=>new Promise((resolve,reject)=>{const id=++seq;waiters.set(id,{resolve,reject});socket.send(JSON.stringify({id,method,params}))});
  context=(await cmd('Target.createBrowserContext')).browserContextId;
  b=await browserTab((await cmd('Target.createTarget',{url:'about:blank',browserContextId:context})).targetId,9230);
  await b.cmd('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await b.cmd('Page.addScriptToEvaluateOnNewDocument',{source:"localStorage.setItem('beast-fusion-theme','dark')"});
  await b.navigate('/collection');await b.wait("!!document.querySelector('[data-testid=input-email]')");
  await b.fill('[data-testid=input-email]',email);await b.fill('[data-testid=input-password]',password);await b.click('[data-testid=button-auth-submit]');
  await b.wait("!!document.querySelector('[data-testid=tab-collection-customize]')");
  await b.click('[data-testid=tab-collection-customize]');await b.wait("!!document.querySelector('[data-testid=button-cz-all-styles]')");
  // The helper's element.click() does not focus like a trusted pointer click.
  await b.evaluate("document.querySelector('[data-testid=button-cz-all-styles]').focus()");
  await b.click('[data-testid=button-cz-all-styles]');await b.wait("!!document.querySelector('[data-testid=dialog-all-styles]')");
  assert.equal(await b.evaluate("document.querySelectorAll('.cz-style-tile').length"),catalog.length);
  fs.mkdirSync(root+'/generated-artifacts/cosmetic-tests',{recursive:true});
  fs.writeFileSync(root+'/generated-artifacts/cosmetic-tests/mobile-gallery.png',Buffer.from((await b.cmd('Page.captureScreenshot',{format:'png'})).data,'base64'));
  assert.equal(catalog.filter(c=>c.kind==='border').length,74);
  assert.equal(catalog.filter(c=>c.kind==='sticker').length,61);
  assert.deepEqual(
   catalog.filter(c=>c.kind==='sticker'&&c.key.startsWith('flag-')).map(c=>c.key).sort(),
   ['flag-australia','flag-earth','flag-france','flag-germany','flag-india','flag-italy','flag-mexico','flag-south-korea','flag-spain','flag-ukraine'],
  );
  assert.equal(catalog.filter(c=>c.kind==='name_color').length,56);
  assert.equal(await b.evaluate("Array.from(document.querySelectorAll('.cz-style-tile .cos-sticker')).every(e=>{const s=getComputedStyle(e);return s.backgroundColor==='rgba(0, 0, 0, 0)' && parseFloat(s.borderTopWidth)===0 && !!e.querySelector('svg')})"),true);
  assert.equal(await b.evaluate("Array.from(document.querySelectorAll('.cz-style-tile .cos-border')).every(e=>getComputedStyle(e).getPropertyValue('--cos-ring').trim().length>0)"),true);
  assert.ok(await b.evaluate("(()=>{const r=document.querySelector('[data-testid=dialog-all-styles]').getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight&&r.left>=0&&r.right<=innerWidth})()"),'Gallery must be inside the viewport, not an animated ancestor');
  assert.equal(await b.evaluate("document.querySelector('[data-testid=style-status-galaxy]').innerText"),'Owned');
  assert.equal(await b.evaluate("document.querySelector('[data-testid=style-status-aurora]').innerText"),'Not found yet');
  for(const selector of ['[data-testid=filter-gallery-sticker]','[data-testid=style-status-aurora]','[data-testid=style-status-galaxy]']){
   const contrast=await b.evaluate(`(()=>{const s=getComputedStyle(document.querySelector(${JSON.stringify(selector)}));const l=c=>{const v=c.match(/[\\d.]+/g).slice(0,3).map(x=>Number(x)/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4);return v[0]*.2126+v[1]*.7152+v[2]*.0722};const a=l(s.color),d=l(s.backgroundColor);return (Math.max(a,d)+.05)/(Math.min(a,d)+.05)})()`);
   assert.ok(contrast>=4.5,`Readable dark-mode labels: ${selector}`);
  }
  assert.equal(await b.evaluate("Array.from(document.querySelectorAll('[data-testid=dialog-all-styles] button')).some(e=>/equip|unlock|buy/i.test(e.innerText))"),false);
  for(const kind of ['border','sticker','name_color']){
   await b.click(`[data-testid=filter-gallery-${kind}]`);
   assert.equal(await b.evaluate("document.querySelectorAll('.cz-style-tile').length"),catalog.filter(c=>c.kind===kind).length);
  }
  await b.click('[data-testid=filter-gallery-all]');await b.fill('[data-testid=input-gallery-search]','glowing galaxy');
  assert.equal(await b.evaluate("document.querySelectorAll('.cz-style-tile').length"),1);
  await b.fill('[data-testid=input-gallery-search]','no-style-matches-this');
  assert.equal(await b.evaluate("document.querySelectorAll('.cz-style-tile').length"),0);
  await b.fill('[data-testid=input-gallery-search]','');await b.click('[data-testid=filter-gallery-border]');
  assert.ok(await b.evaluate("document.querySelector('[data-testid=style-gallery-aurora]').innerText.includes('Animated')"));
  await b.cmd('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
  assert.equal(await b.evaluate("getComputedStyle(document.querySelector('[data-testid=style-gallery-aurora] .cos-swatch'),'::after').animationName"),'none');
  assert.equal(await b.evaluate('document.documentElement.scrollWidth>innerWidth+2'),false);
  await sleep(400);fs.writeFileSync('/tmp/beast-all-styles-mobile.png',Buffer.from((await b.cmd('Page.captureScreenshot',{format:'png'})).data,'base64'));
  assert.equal((await db.query('select count(*)::int n from public.bf_cosmetic_items where user_id=$1 and card_id is not null',[uid])).rows[0].n,0);
  await b.cmd('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
  await b.wait("!document.querySelector('[data-testid=dialog-all-styles]')");
  await b.wait("document.activeElement?.getAttribute('data-testid')==='button-cz-all-styles'");
  await b.click('[data-testid=button-cz-choose-border]');
  await b.wait("document.querySelector('[data-testid=category-border]')?.open");
  await b.click('[data-testid=button-equip-galaxy]');await b.wait("!!document.querySelector('[data-testid=button-unequip-galaxy]')");
  assert.equal((await db.query('select count(*)::int n from public.bf_cosmetic_items where user_id=$1 and card_id is not null',[uid])).rows[0].n,1);
  await b.click('[data-testid=button-cz-all-styles]');
  await b.cmd('Emulation.setDeviceMetricsOverride',{width:1280,height:900,deviceScaleFactor:1,mobile:false});
  assert.equal(await b.evaluate('document.documentElement.scrollWidth>innerWidth+2'),false);
  await b.click('[data-testid=button-close-all-styles]');
  await b.cmd('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'no-preference'}]});
  // Exercise real shared renderers in an isolated browser-only fixture; no game
  // data or rarity is changed. The fixture is removed before continuing.
  await b.evaluate(`(async()=>{
   const reactModule=await import('/node_modules/.vite/deps/react.js');const React=reactModule.default??reactModule;
   const domModule=await import('/node_modules/.vite/deps/react-dom_client.js');const createRoot=domModule.createRoot??domModule.default.createRoot;
   const {CardEffects}=await import('/src/components/cosmetics.tsx');
   const host=document.createElement('div');host.id='effect-qa';document.body.append(host);
   const root=createRoot(host);window.effectQaRoot=root;
   root.render(React.createElement('button',{className:'creature-card',style:{position:'fixed',top:0,left:0,width:220,height:300,zIndex:10000}},
    React.createElement('div',{className:'creature-art'},'Art fixture'),
    React.createElement('strong',null,'Readable card name'),
    React.createElement(CardEffects,{card:{rarity:'mythical',category:'Fusion',element:'Air',secondary_element:'Water',tertiary_element:'Earth',variant_id:'qa-variant'}})));
  })()`);
  await b.wait("document.querySelector('#effect-qa .cfx')?.getAttribute('data-effects')==='foil sparkle variant'");
  assert.equal(await b.evaluate("Array.from(document.querySelectorAll('#effect-qa .cfx-layer')).every(e=>getComputedStyle(e).pointerEvents==='none')"),true,'Effect layers ignore pointer input');
  assert.equal(await b.evaluate("Array.from(document.querySelectorAll('#effect-qa .cfx-layer')).every(e=>getComputedStyle(e).animationName!=='none')"),true,'Effect layers animate without reduced motion');
  assert.equal(await b.evaluate("(()=>{const a=document.querySelector('#effect-qa .creature-card').getBoundingClientRect(),b=document.querySelector('#effect-qa .cfx').getBoundingClientRect();return Math.abs(a.width-b.width)<4 && Math.abs(a.height-b.height)<4})()"),true,'Effects cover art and text across card bounds');
  await b.cmd('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
  assert.equal(await b.evaluate("Array.from(document.querySelectorAll('#effect-qa .cfx-layer')).every(e=>getComputedStyle(e).animationName==='none')"),true,'Reduced motion disables card animation');
  await b.cmd('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'no-preference'}]});
  await b.evaluate("window.effectQaRoot.unmount();document.querySelector('#effect-qa').remove();delete window.effectQaRoot;");
  // All decorative/avatar-face hats are drawn as crisp, compact artwork rather
  // than platform-dependent face emoji; smaller pieces leave more of the photo visible.
  await b.evaluate(`(async()=>{
   const reactModule=await import('/node_modules/.vite/deps/react.js');const React=reactModule.default??reactModule;
   const domModule=await import('/node_modules/.vite/deps/react-dom_client.js');const createRoot=domModule.createRoot??domModule.default.createRoot;
   const {PlayerAvatar}=await import('/src/components/player-avatar.tsx');
   const host=document.createElement('div');host.id='avatar-hat-qa';document.body.append(host);
   const root=createRoot(host);window.avatarHatQaRoot=root;
   root.render(React.createElement('div',null,['fedora','halo','horns','wizard','party-hat','cowboy','chef','jester','pirate','deer-antlers','turtle'].map(key=>React.createElement(PlayerAvatar,{key,name:'Photo Preview',hatKey:key,size:50}))));
  })()`);
  await b.wait("document.querySelectorAll('#avatar-hat-qa .player-avatar-hat svg').length===11");
  assert.equal(await b.evaluate("document.querySelectorAll('#avatar-hat-qa .pav-hat-emoji').length"),0,'Decorative headwear no longer uses emoji faces');
  assert.ok(await b.evaluate("parseFloat(getComputedStyle(document.querySelector('#avatar-hat-qa [data-avatar-hat=\"turtle\"]')).getPropertyValue('--pav-hat-size')) < parseFloat(getComputedStyle(document.querySelector('#avatar-hat-qa [data-avatar-hat=\"top-hat\"]')).getPropertyValue('--pav-hat-size'))"),'Small hats should leave more avatar photo visible');
  await b.evaluate("window.avatarHatQaRoot.unmount();document.querySelector('#avatar-hat-qa').remove();delete window.avatarHatQaRoot;");
  await db.query('delete from public.bf_cosmetic_items where user_id=$1',[uid]);
  await b.navigate('/collection');await b.wait("!!document.querySelector('[data-testid=tab-collection-customize]')");
  await b.click('[data-testid=tab-collection-customize]');await b.wait("!!document.querySelector('[data-testid=button-cz-all-styles]')");
  await b.click('[data-testid=button-cz-all-styles]');await b.wait("!!document.querySelector('[data-testid=dialog-all-styles]')");
  assert.equal(await b.evaluate("document.querySelectorAll('.cz-style-status.owned').length"),0);
  assert.equal(await b.evaluate("document.querySelectorAll('.cz-style-tile').length"),catalog.length);
  console.log(`PASS: ${catalog.length} real catalog styles including 13 new flags, decorative face-free hat artwork with compact scaling, all categories/search/empty results, owned versus unfound, animated/reduced-motion previews, mobile/desktop, Escape/focus restoration, no browse mutations, existing equip flow and browsing with empty inventory.`);
 }finally{
  b?.close();if(context)await cmd('Target.disposeBrowserContext',{browserContextId:context});socket?.close();
  if(db){await db.query('delete from public.bf_cosmetic_items where user_id=$1',[uid]);await db.query('delete from public.bf_admin_adjustments where actor_id=$1 and target_id=$1',[uid]);await db.query('delete from public.bf_admin_users where user_id=$1',[uid]);await db.end()}
  if(uid){const r=await service.auth.admin.deleteUser(uid);if(r.error)throw r.error}
 }
}
main().catch(e=>{console.error(e.message);process.exitCode=1});
