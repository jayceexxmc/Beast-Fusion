// Actual shield control and minigame client, isolated from real users and games.
const assert=require('node:assert/strict'),fs=require('node:fs');
const {browserTab}=require('./browser-test-tools.cjs');
const port=Number(process.env.BROWSER_PORT||9235);
(async()=>{
 let b,target;
 try{
  target=await(await fetch(`http://127.0.0.1:${port}/json/new?about:blank`,{method:'PUT'})).json();
  b=await browserTab(target.id,port);await b.navigate('/login');
  await b.wait("!!document.querySelector('#root input[type=password]')");
  await b.evaluate(`(async()=>{
   const React=(await import('/node_modules/.vite/deps/react.js')).default;
   const dom=await import('/node_modules/.vite/deps/react-dom_client.js'),{createRoot}=dom.default??dom;
   const {LobbyCoinShield}=await import('/src/components/lobby-coin-shield.tsx');
   const {miniReady}=await import('/src/lib/minigames-db.ts');
   const {requireDb}=await import('/src/lib/beast-db.ts');
   requireDb().auth.getSession=async()=>({data:{session:{access_token:'isolated-fixture',user:{id:'fixture-user'}}},error:null});
   const originalFetch=window.fetch;
   window.shieldRequests=[];
   window.fetch=async(input,init)=>{
    if(String(input).startsWith('/api/beast/minigames/ready')){
     shieldRequests.push(JSON.parse(init.body));
     return new Response(JSON.stringify({room:{id:'fixture-room',status:'waiting'},seats:[],state:null}),{status:200,headers:{'Content-Type':'application/json'}});
    }
    return originalFetch(input,init);
   };
   const host=document.createElement('main');host.style.cssText='max-width:600px;margin:24px auto;padding:20px';
   document.body.replaceChildren(host);const root=createRoot(host);
   window.shieldChecked=false;window.shieldBalance=2;window.shieldLocked=false;window.shieldGame='youknow';
   window.shieldRender=()=>root.render(React.createElement('section',{className:'panel'},
    React.createElement('h2',{},shieldGame==='youknow'?'YouKnow lobby':'Blackjack lobby'),
    React.createElement('div',{style:{display:'grid',gridTemplateColumns:'repeat(2,minmax(0,1fr))',gap:10}},
     React.createElement('button',{className:'btn',style:{whiteSpace:'normal',minWidth:0},'data-testid':'fixture-ready',
      onClick:()=>miniReady('fixture-room',shieldGame==='blackjack'?10:undefined,shieldChecked)},'Ready'),
     React.createElement(LobbyCoinShield,{balance:shieldBalance,checked:shieldChecked,disabled:shieldLocked,
      onChange:value=>{window.shieldChecked=value;shieldRender()}})),
    React.createElement('p',{className:'row-sub'},'Off by default. Consumed only to cover a loss in this game.')));
   shieldRender();
  })()`);
  await b.wait("!!document.querySelector('[data-testid=input-coin-shield]')");
  assert.equal(await b.evaluate("document.querySelector('[data-testid=input-coin-shield]').checked"),false);
  await b.click('[data-testid=fixture-ready]');
  await b.wait('shieldRequests.length===1');
  assert.equal(await b.evaluate('shieldRequests[0].use_coin_shield'),false);
  assert.equal(await b.evaluate("'bet' in shieldRequests[0]"),false);
  await b.click('[data-testid=input-coin-shield]');
  await b.wait('shieldChecked===true');
  await b.click('[data-testid=fixture-ready]');
  await b.wait('shieldRequests.length===2');
  assert.equal(await b.evaluate('shieldRequests[1].use_coin_shield'),true);
  await b.evaluate("shieldGame='blackjack';shieldChecked=false;shieldRender()");
  await b.wait("document.querySelector('h2').textContent==='Blackjack lobby'");
  await b.click('[data-testid=fixture-ready]');
  await b.wait('shieldRequests.length===3');
  assert.deepEqual(await b.evaluate('shieldRequests[2]'),{room_id:'fixture-room',bet:10,use_coin_shield:false});
  await b.click('[data-testid=input-coin-shield]');
  await b.click('[data-testid=fixture-ready]');
  await b.wait('shieldRequests.length===4');
  assert.deepEqual(await b.evaluate('shieldRequests[3]'),{room_id:'fixture-room',bet:10,use_coin_shield:true});
  await b.evaluate("shieldLocked=true;shieldRender()");
  await b.wait("document.querySelector('[data-testid=input-coin-shield]').disabled");
  assert.equal(await b.evaluate("document.querySelector('[data-testid=input-coin-shield]').checked"),true,'Consent remains visible after ready');
  await b.evaluate("shieldLocked=false;shieldChecked=false;shieldBalance=0;shieldRender()");
  await b.wait("document.querySelector('[data-testid=choice-coin-shield]').textContent.includes('0 available')");
  assert.equal(await b.evaluate("document.querySelector('[data-testid=input-coin-shield]').disabled"),true);
  fs.mkdirSync('generated-artifacts/coin-shields',{recursive:true});
  await b.evaluate('shieldBalance=2;shieldRender()');
  for(const width of[390,1280]){
   await b.cmd('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:width<600});
   await b.evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
   assert(await b.evaluate("document.documentElement.scrollWidth<=innerWidth+1"),'No horizontal overflow');
   const rects=await b.evaluate("['fixture-ready','choice-coin-shield'].map(id=>{const r=document.querySelector('[data-testid='+id+']').getBoundingClientRect();return{top:r.top,left:r.left,right:r.right}})");
   assert.equal(rects[0].top,rects[1].top,'Shield stays beside Ready on phone and desktop');
   const shot=await b.cmd('Page.captureScreenshot',{format:'jpeg',quality:85});
   fs.writeFileSync('generated-artifacts/coin-shields/control-'+width+'.jpg',Buffer.from(shot.data,'base64'));
  }
  const overlay=await b.evaluate("document.querySelector('vite-error-overlay')?.shadowRoot?.textContent");
  assert(!overlay,overlay);
  console.log('PASS real shield control and client: default off, opt-in for both games, correct bet payloads, locked consent remains visible, empty inventory disabled, side-by-side phone/desktop layout.');
 }finally{if(b){b.close();await fetch('http://127.0.0.1:'+port+'/json/close/'+target.id).catch(()=>{})}}
})().catch(e=>{console.error(e.stack);process.exitCode=1});
