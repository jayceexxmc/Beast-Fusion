const fs=require('fs'),path=require('path'),crypto=require('crypto'),assert=require('assert/strict');
const {createClient}=require('../node_modules/@supabase/supabase-js');
const {browserTab,sleep}=require('./browser-test-tools.cjs');
function contrast(a,b){
 const lum=c=>c.map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((s,v,i)=>s+v*[.2126,.7152,.0722][i],0);
 const x=lum(a),y=lum(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);
}
async function main(){
 const admin=createClient(process.env.VITE_SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false}});
 let uid,client,socket,context,b,cmd;
 try{
  const email=`contrast-${crypto.randomBytes(6).toString('hex')}@example.test`,password=crypto.randomBytes(24).toString('base64url');
  const c=await admin.auth.admin.createUser({email,password,email_confirm:true,user_metadata:{username:'ContrastQA'+crypto.randomBytes(3).toString('hex')}});
  if(c.error)throw c.error;uid=c.data.user.id;
  client=createClient(process.env.VITE_SUPABASE_URL,process.env.VITE_SUPABASE_ANON_KEY,{auth:{persistSession:false}});
  const login=await client.auth.signInWithPassword({email,password});if(login.error)throw login.error;
  const init=await client.rpc('initialize_profile');if(init.error)throw init.error;
  const info=await(await fetch('http://127.0.0.1:9230/json/version')).json();
  socket=new WebSocket(info.webSocketDebuggerUrl);await new Promise(resolve=>socket.addEventListener('open',resolve,{once:true}));
  let n=0;const jobs=new Map();socket.addEventListener('message',e=>{const m=JSON.parse(String(e.data)),j=jobs.get(m.id);if(j){jobs.delete(m.id);m.error?j.reject(Error(m.error.message)):j.resolve(m.result)}});
  cmd=(method,params={})=>new Promise((resolve,reject)=>{const id=++n;jobs.set(id,{resolve,reject});socket.send(JSON.stringify({id,method,params}))});
  context=(await cmd('Target.createBrowserContext')).browserContextId;
  b=await browserTab((await cmd('Target.createTarget',{url:'about:blank',browserContextId:context})).targetId,9230);
  await b.navigate('/shop');await b.wait("!!document.querySelector('[data-testid=input-email]')");
  await b.fill('[data-testid=input-email]',email);await b.fill('[data-testid=input-password]',password);await b.click('[data-testid=button-auth-submit]');
  await b.wait("document.querySelectorAll('[data-testid=list-rates] dt').length===6",30000);
  await b.evaluate("document.documentElement.dataset.theme='light';document.documentElement.classList.remove('dark')");
  assert.equal(await b.evaluate("getComputedStyle(document.querySelector('.eco-rates dt')).color"),'rgb(102, 129, 115)');
  await b.evaluate("document.documentElement.dataset.theme='dark';document.documentElement.classList.add('dark')");
  await sleep(150);
  const colors=await b.evaluate("(()=>{const d=document.querySelector('.eco-rates'),parse=s=>s.match(/[\\d.]+/g).map(Number);return [...d.children].map(e=>({bg:parse(getComputedStyle(e).backgroundColor),label:parse(getComputedStyle(e.querySelector('dt')).color),value:parse(getComputedStyle(e.querySelector('dd')).color)}))})()");
  for(const c of colors){assert(contrast(c.bg,c.label)>=4.5);assert(contrast(c.bg,c.value)>=4.5);assert.equal(c.bg.length,3,'Opaque dark backgrounds prevent washed-out tiles')}
  await b.evaluate("document.querySelector('.eco-rates').parentElement.scrollIntoView({block:'center'})");
  fs.mkdirSync(path.resolve(__dirname,'../../../generated-artifacts/shop-contrast'),{recursive:true});
  fs.writeFileSync(path.resolve(__dirname,'../../../generated-artifacts/shop-contrast/dark-mobile.png'),Buffer.from((await b.cmd('Page.captureScreenshot',{format:'png'})).data,'base64'));
  assert.equal(await b.evaluate("document.documentElement.scrollWidth>innerWidth+1"),false);
  console.log('PASS signed-in mobile Shop: all six label/value contrast ratios >=4.5, opaque dark tiles, light label color unchanged, no horizontal overflow. No purchases or rewards claimed.');
 }finally{
  b?.close();if(context)await cmd('Target.disposeBrowserContext',{browserContextId:context});socket?.close();
  await client?.auth.signOut();if(uid){const r=await admin.auth.admin.deleteUser(uid);if(r.error)throw r.error}
 }
}
main().catch(e=>{console.error(e.message);process.exitCode=1});
