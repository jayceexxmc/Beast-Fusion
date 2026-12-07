// Real Auth and real pages; no RPC interception or shared-setting writes.
const fs=require('node:fs'),crypto=require('node:crypto');
const {browserTab}=require('./browser-test-tools.cjs');
const {createClient}=require('../node_modules/@supabase/supabase-js');
async function main(){
 const service=createClient(process.env.VITE_SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false}});
 let uid,b,socket,cmd,context;
 try{
  const email=`navigation-${crypto.randomBytes(5).toString('hex')}@example.test`,password=crypto.randomBytes(24).toString('base64url');
  const r=await service.auth.admin.createUser({email,password,email_confirm:true,user_metadata:{username:'NavQA'+crypto.randomBytes(3).toString('hex')}});
  if(r.error)throw r.error;uid=r.data.user.id;
  const meta=await(await fetch('http://127.0.0.1:9230/json/version')).json();
  socket=new WebSocket(meta.webSocketDebuggerUrl);
  await new Promise((resolve,reject)=>{socket.onopen=resolve;socket.onerror=reject;});
  let seq=0;const pending=new Map();
  socket.onmessage=e=>{const m=JSON.parse(e.data),p=pending.get(m.id);if(p){pending.delete(m.id);m.error?p.reject(new Error(m.error.message)):p.resolve(m.result)}};
  cmd=(method,params={})=>new Promise((resolve,reject)=>{const id=++seq;pending.set(id,{resolve,reject});socket.send(JSON.stringify({id,method,params}))});
  context=(await cmd('Target.createBrowserContext')).browserContextId;
  const target=await cmd('Target.createTarget',{url:'about:blank',browserContextId:context});
  b=await browserTab(target.targetId,9230);
  await b.cmd('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await b.navigate('/');
  await b.wait("!!document.querySelector('[data-testid=input-email]')");
  await b.fill('[data-testid=input-email]',email);await b.fill('[data-testid=input-password]',password);
  await b.click('[data-testid=button-auth-submit]');
  await b.wait("!!document.querySelector('[data-testid=link-mobile-shop]')");
  if(await b.evaluate("!!document.querySelector('[data-testid=link-mobile-decks]')"))throw Error('Decks still in mobile navigation');
  await b.click('[data-testid=link-mobile-shop]');
  await b.wait("location.pathname==='/shop' && !!document.querySelector('[data-testid=link-shop-real-money-store]')");
  await b.click('[data-testid=link-shop-real-money-store]');
  await b.wait("location.pathname==='/store' && document.querySelector('[data-testid=link-mobile-shop]')?.getAttribute('aria-current')==='page'");
  await b.wait("!!document.querySelector('.ps-card')");
  await b.click('[data-testid=link-shop-trading-post]');
  await b.wait("location.pathname==='/shop' && document.querySelector('[data-testid=link-shop-trading-post]')?.getAttribute('aria-current')==='page'");
  await b.wait("!!document.querySelector('.eco-hero')");
  await new Promise(resolve=>setTimeout(resolve,400));
  if(await b.evaluate('document.documentElement.scrollWidth>innerWidth+2'))throw Error('Shop horizontal overflow');
  fs.writeFileSync('/tmp/beast-shop-navigation-mobile.png',Buffer.from((await b.cmd('Page.captureScreenshot',{format:'png'})).data,'base64'));
  await b.click('[data-testid=link-mobile-battle]');
  await b.wait("!!document.querySelector('[data-testid=link-battle-decks]')");
  await b.click('[data-testid=link-battle-decks]');
  await b.wait("location.pathname==='/decks' && document.querySelector('[data-testid=link-mobile-battle]')?.getAttribute('aria-current')==='page'");
  await b.click('[data-testid=link-decks-battle]');
  await b.wait("location.pathname==='/play'");
  await b.cmd('Emulation.setDeviceMetricsOverride',{width:1280,height:900,deviceScaleFactor:1,mobile:false});
  await b.click('[data-testid=link-nav-shop]');
  await b.wait("location.pathname==='/shop'");
  await b.click('[data-testid=link-shop-real-money-store]');
  await b.wait("location.pathname==='/store' && document.querySelector('[data-testid=link-nav-shop]')?.getAttribute('aria-current')==='page'");
  if(await b.evaluate("!!document.querySelector('[data-testid=link-nav-decks]')"))throw Error('Decks still in desktop navigation');
  console.log('PASS: signed-in mobile/desktop Shop navigation, both store sections, active states, Battle-to-Decks round trip and mobile width.');
 }finally{
  b?.close();if(context)await cmd('Target.disposeBrowserContext',{browserContextId:context});socket?.close();
  if(uid){const r=await service.auth.admin.deleteUser(uid);if(r.error)throw r.error;}
 }
}
main().catch(e=>{console.error(e.message);process.exitCode=1});
