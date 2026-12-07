// Real RaidArt in a long, transformed/clipped raid page. APIs are intercepted.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict'),{spawn}=require('node:child_process');
const {browserTab,sleep}=require('./browser-test-tools.cjs');
async function main(){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'raid-art-zoom-')),port=9256;
 const chrome=spawn('/repl/tools/bin/chromium',['--headless','--no-sandbox','--disable-dev-shm-usage',`--remote-debugging-port=${port}`,`--user-data-dir=${dir}`,'about:blank'],{stdio:'ignore'});
 const art=Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400"><rect width="600" height="400" fill="#b65132"/><circle cx="300" cy="170" r="100" fill="#e2bc67"/><text x="300" y="340" text-anchor="middle" font-family="sans-serif" font-size="35" fill="white">Raid artwork preview</text></svg>');
 let browser;
 try{
  for(let n=0;n<60;n++){try{if((await fetch(`http://127.0.0.1:${port}/json/version`)).ok)break;}catch{}await sleep(200);}
  const target=await(await fetch(`http://127.0.0.1:${port}/json/new?about:blank`,{method:'PUT'})).json();browser=await browserTab(target.id,port);
  browser.route(async req=>{
   const image=req.request.method==='GET'&&req.request.url.includes('/storage/v1/object/sign/');
   const signing=req.request.method==='POST'&&req.request.url.includes('/storage/v1/object/sign/');
   const value=image?art:Buffer.from(JSON.stringify(signing?{signedURL:'/object/sign/catalog-art/qa-preview.svg?token=fixture'}:{message:'Unexpected isolated API'}));
   await browser.cmd('Fetch.fulfillRequest',{requestId:req.requestId,responseCode:image||signing||req.request.method==='OPTIONS'?200:400,responseHeaders:[{name:'Content-Type',value:image?'image/svg+xml':'application/json'},{name:'Access-Control-Allow-Origin',value:'*'},{name:'Access-Control-Allow-Headers',value:'*'},{name:'Access-Control-Allow-Methods',value:'GET,POST,OPTIONS'}],body:value.toString('base64')});
  });
  await browser.cmd('Fetch.enable',{patterns:[{urlPattern:'*/storage/v1/*'},{urlPattern:'*/rest/v1/*'},{urlPattern:'*/auth/v1/*'}]});
  await browser.navigate('/');await browser.wait("!!document.querySelector('input[type=email]')");
  await browser.evaluate(`(async()=>{
   const [r,d,c]=await Promise.all([import('/node_modules/.vite/deps/react.js'),import('/node_modules/.vite/deps/react-dom_client.js'),import('/src/components/raid-art.tsx'),import('/src/pages/raid.css'),import('/src/pages/raid-rooms.css')]);
   const R=r.default||r,D=d.default||d;document.getElementById('root').style.display='none';document.body.style.overflow='auto';
   const host=document.createElement('main');host.style.cssText='transform:translateZ(0);overflow:hidden;height:2400px;padding-top:1000px';
   const stage=document.createElement('section');stage.className='rr-stage';stage.style.height='600px';host.appendChild(stage);document.body.appendChild(host);
   const slot=document.createElement('div');slot.className='rr-stage-top';stage.appendChild(slot);
   const nav=document.createElement('nav');nav.style.cssText='position:fixed;bottom:0;height:70px;width:100%;background:green;z-index:90';nav.textContent='Navigation';document.body.appendChild(nav);
   window.zoomQaRoot=D.createRoot(slot);window.zoomQaRoot.render(R.createElement(c.RaidArt,{path:'shared:catalog/qa-preview.png',label:'Royal Vampire boss — a long variant name that must stay readable on mobile',enlarge:true,testId:'qa-raid-art'}));
  })()`);
  const launcher='[data-testid=qa-raid-art]',dialog='[data-testid=raid-art-zoom-dialog]';
  await browser.wait(`!!document.querySelector('${launcher} img')&&document.querySelector('${launcher} img').complete&&document.querySelector('${launcher} img').naturalWidth>0`);
  async function tap(selector){
   const p=await browser.evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2}})()`);
   await browser.cmd('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',clickCount:1,...p});
   await browser.cmd('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',clickCount:1,...p});
  }
  await tap(launcher);await browser.wait(`!!document.querySelector('${dialog} img')&&document.querySelector('${dialog} img').complete`);
  for(const [width,height]of [[390,844],[844,390],[1280,800]]){
   await browser.cmd('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<900});await sleep(150);
   const bounds=await browser.evaluate(`(()=>{
    const d=document.querySelector('${dialog}'),b=d.parentElement,img=d.querySelector('img'),close=d.querySelector('button');
    const rect=e=>{const r=e.getBoundingClientRect();return{x:r.x,y:r.y,right:r.right,bottom:r.bottom,width:r.width,height:r.height}};
    const r=img.getBoundingClientRect();return{dialog:rect(d),image:rect(img),close:rect(close),backdrop:rect(b),bodyPortal:b.parentElement===document.body,decoded:img.naturalWidth>0,
     hit:document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)===img,focus:document.activeElement===close,overflow:document.body.style.overflow};
   })()`);
   assert(bounds.bodyPortal);assert(bounds.decoded);assert(bounds.hit);assert(bounds.focus);assert.equal(bounds.overflow,'hidden');
   for(const [name,r]of Object.entries({dialog:bounds.dialog,image:bounds.image,close:bounds.close})){
    assert(r.x>=-1&&r.y>=-1&&r.right<=width+1&&r.bottom<=height+1,`${name} outside ${width}x${height}: ${JSON.stringify(r)}`);
   }
   assert.equal(Math.round(bounds.backdrop.y),0);assert.equal(Math.round(bounds.backdrop.height),height);
   if(width===390){const shot=await browser.cmd('Page.captureScreenshot',{format:'jpeg',quality:80});fs.writeFileSync('/tmp/raid-art-zoom-mobile.jpg',Buffer.from(shot.data,'base64'));}
  }
  await tap('.raid-art-zoom-close');await browser.wait(`!document.querySelector('${dialog}')&&document.body.style.overflow==='auto'`);
  assert.equal(await browser.evaluate(`document.activeElement===document.querySelector('${launcher}')`),true);
  await tap(launcher);await browser.wait(`!!document.querySelector('${dialog}')`);
  await browser.cmd('Input.dispatchKeyEvent',{type:'keyDown',key:'Tab',code:'Tab',windowsVirtualKeyCode:9});
  assert.equal(await browser.evaluate("document.activeElement===document.querySelector('.raid-art-zoom-close')"),true);
  await browser.cmd('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});await browser.wait(`!document.querySelector('${dialog}')`);
  await tap(launcher);await browser.wait(`!!document.querySelector('${dialog}')`);
  await browser.evaluate(`document.querySelector('${dialog} img').dispatchEvent(new Event('error'));true`);
  await browser.wait(`!!document.querySelector('${dialog} [role=alert]')`);
  assert.equal(await browser.evaluate("!!document.querySelector('.raid-art-zoom-close')"),true);
  // Even a thumbnail failing during zoom must release the body scroll lock.
  await browser.evaluate(`document.querySelector('${launcher} img').dispatchEvent(new Event('error'));true`);
  await browser.wait(`!document.querySelector('${dialog}')&&document.body.style.overflow==='auto'`);
  console.log('PASS: real raid artwork preview escapes transformed/clipped containers; image/close fit phone portrait, landscape and desktop; focus, scroll, Escape and failed-image recovery work.');
 }finally{
  browser?.close();const stopped=new Promise(resolve=>chrome.once('exit',resolve));chrome.kill('SIGTERM');await Promise.race([stopped,sleep(1500)]);
  fs.rmSync(dir,{recursive:true,force:true,maxRetries:5,retryDelay:150});
 }
}
main().catch(error=>{console.error(error.stack);process.exitCode=1});
