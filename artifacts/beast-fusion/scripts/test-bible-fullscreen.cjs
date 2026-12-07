const fs=require('node:fs'),assert=require('node:assert/strict');
const {browserTab}=require('./browser-test-tools.cjs');
async function main(){
 const meta=await(await fetch('http://127.0.0.1:9230/json/version')).json();
 const socket=new WebSocket(meta.webSocketDebuggerUrl);
 await new Promise((yes,no)=>{socket.onopen=yes;socket.onerror=no});
 let seq=0;const pending=new Map();
 socket.onmessage=e=>{const m=JSON.parse(e.data);if(m.id){const p=pending.get(m.id);pending.delete(m.id);m.error?p.no(Error(m.error.message)):p.yes(m.result)}};
 const cmd=(method,params={})=>new Promise((yes,no)=>{const id=++seq;pending.set(id,{yes,no});socket.send(JSON.stringify({id,method,params}))});
 const context=(await cmd('Target.createBrowserContext')).browserContextId;
 const b=await browserTab((await cmd('Target.createTarget',{url:'about:blank',browserContextId:context})).targetId,9230);
 try{
  const js=fs.readFileSync('/tmp/bible-fullscreen-harness.js','utf8').replace(/<\/script/gi,'<\\/script');
  const html='<html><meta name="viewport" content="width=device-width, initial-scale=1"><style>:root{--app-font-serif:Georgia;--app-font-mono:monospace}body{margin:0}</style><div id="root"></div><script>'+js+'</script></html>';
  await b.cmd('Page.navigate',{url:'data:text/html;base64,'+Buffer.from(html).toString('base64')});
  await b.wait("!!document.querySelector('[data-testid=button-bible-fullscreen]')");
  const trustedClick=async selector=>{
   const p=await b.evaluate(`(()=>{const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2}})()`);
   await b.cmd('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',clickCount:1,...p});
   await b.cmd('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',clickCount:1,...p});
  };
  // Real browser API, including browser-native Escape and focus restoration.
  await trustedClick('[data-testid=button-bible-fullscreen]');
  await b.wait("!!document.fullscreenElement && !!document.querySelector('[data-testid=bible-fullscreen-reader]')");
  await b.evaluate("document.querySelector('[data-testid=counter]').click()");
  await b.evaluate("document.querySelector('[aria-label=\"Next chapter\"]').click()");
  assert.equal(await b.evaluate("document.querySelector('[data-testid=chapter]').innerText"),'Genesis 2');
  await b.cmd('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
  await b.cmd('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
  await b.wait("!document.querySelector('[data-testid=bible-fullscreen-reader]')");
  assert.equal(await b.evaluate("document.querySelector('[data-testid=persistent-counter]').innerText"),'Parent state: 1');
  await b.wait("document.activeElement?.dataset.testid==='button-bible-fullscreen'");
  // Unsupported/mobile fallback, denied API and actual viewport bounds.
  for(const [width,height,dark,denied] of [[390,844,false,false],[1440,900,true,true]]){
   await b.cmd('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<700});
   await b.evaluate(`document.documentElement.classList.toggle('dark',${dark});Object.defineProperty(document,'fullscreenEnabled',{configurable:true,value:${denied}});${denied?"HTMLElement.prototype.requestFullscreen=()=>Promise.reject(Error('Denied'));":''}`);
   await trustedClick('[data-testid=button-bible-fullscreen]');
   await b.wait("!!document.querySelector('[data-testid=bible-fullscreen-reader]')");
   const bounds=await b.evaluate("(()=>{const r=document.querySelector('[data-testid=bible-fullscreen-reader]').getBoundingClientRect();return{x:r.x,y:r.y,width:r.width,height:r.height,screenWidth:innerWidth,screenHeight:innerHeight}})()");
   assert.equal(bounds.x,0);assert.equal(bounds.y,0);
   assert(Math.abs(bounds.width-bounds.screenWidth)<=1);assert(Math.abs(bounds.height-bounds.screenHeight)<=1);
   assert.equal(await b.evaluate("document.body.style.overflow"),'hidden');
   await b.evaluate("document.querySelector('.bible-fullscreen-content').scrollTop=1000");
   assert.equal(await b.evaluate("document.querySelector('[data-testid=button-bible-exit-fullscreen]').getBoundingClientRect().bottom<innerHeight"),true);
   fs.mkdirSync('generated-artifacts/bible-fullscreen-tests',{recursive:true});
   fs.writeFileSync(`generated-artifacts/bible-fullscreen-tests/${dark?'desktop-dark':'mobile'}.png`,Buffer.from((await b.cmd('Page.captureScreenshot',{format:'png'})).data,'base64'));
   await trustedClick('[data-testid=button-bible-exit-fullscreen]');
   await b.wait("!document.querySelector('[data-testid=bible-fullscreen-reader]')");
   assert.notEqual(await b.evaluate("document.body.style.overflow"),'hidden');
  }
  console.log('PASS Bible fullscreen: real native API, Escape, focus restoration, chapter navigation, preserved parent state, unsupported/denied fallback, mobile/desktop bounds, light/dark styling, sticky exit and scroll-lock cleanup.');
 }finally{b.close();await cmd('Target.disposeBrowserContext',{browserContextId:context});socket.close()}
}
main().catch(e=>{console.error(e.stack||e.message);process.exitCode=1});
