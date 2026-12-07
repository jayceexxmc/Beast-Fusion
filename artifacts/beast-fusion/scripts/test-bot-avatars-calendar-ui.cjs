// Isolated real-component checks. No player accounts or game state are modified.
const assert=require('node:assert/strict'),fs=require('node:fs');
const {browserTab}=require('./browser-test-tools.cjs');
const port=Number(process.env.BROWSER_PORT||9235);
(async()=>{
 let b,target;
 try{
  target=await(await fetch(`http://127.0.0.1:${port}/json/new?about:blank`,{method:'PUT'})).json();
  b=await browserTab(target.id,port);await b.navigate('/login');
  await b.wait("!!document.querySelector('#root input[type=password]')");
  await b.cmd('Emulation.setTimezoneOverride',{timezoneId:'Asia/Tokyo'});
  const report=await b.evaluate(`(async()=>{
   const React=(await import('/node_modules/.vite/deps/react.js')).default;
   const dom=await import('/node_modules/.vite/deps/react-dom_client.js'),{createRoot}=dom.default??dom;
   const {PlayerAvatar}=await import('/src/components/player-avatar.tsx');
   const {BOT_AVATARS,botAvatarFor}=await import('/src/lib/bot-avatars.ts');
   const time=await import('/src/lib/game-time.ts');
   const keys=new Map();
   for(let i=0;i<10000&&keys.size<30;i++){const key='fixture-match:'+i;keys.set(botAvatarFor(key).imageUrl,key);}
   const host=document.createElement('main');
   host.style.cssText='max-width:740px;margin:20px auto;padding:16px';
   document.body.replaceChildren(host);
   const humanPhoto='data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144"><rect width="144" height="144" fill="skyblue"/></svg>');
   const portraits=BOT_AVATARS.map((art,i)=>React.createElement('div',{key:art.imageUrl,style:{textAlign:'center',minWidth:0}},
    React.createElement(PlayerAvatar,{name:'Bot '+i,bot:true,botKey:keys.get(art.imageUrl),size:48}),
    React.createElement('small',{style:{display:'block',fontSize:10,whiteSpace:'nowrap',overflow:'hidden',textOverflow:'ellipsis'}},art.name)));
   createRoot(host).render(React.createElement('section',{className:'panel'},
    React.createElement('h2',{},'Bot animal portraits'),
    React.createElement('p',{},'30 small portraits · shared card art'),
    React.createElement('div',{id:'portrait-grid',style:{display:'grid',gridTemplateColumns:'repeat(5,minmax(0,1fr))',gap:'12px 6px'}},portraits),
    React.createElement('div',{id:'human-photo'},React.createElement(PlayerAvatar,{name:'Human photo',imageUrl:humanPhoto,size:48})),
    React.createElement('div',{id:'human-initials'},React.createElement(PlayerAvatar,{name:'Human Initials',size:48}))));
   return {pool:BOT_AVATARS.length,reachable:keys.size,stable:botAvatarFor('same-match:bot')===botAvatarFor('same-match:bot'),
    distinct:new Set(Array.from({length:300},(_,i)=>botAvatarFor('match-'+i+':bot').imageUrl)).size,
    summer:time.gameDateKey('2026-07-01T03:59:59Z'),winter:time.gameDateKey('2026-12-01T04:59:59Z'),
    dateOnly:time.gameCalendarDate('2026-10-12',{month:'long',day:'numeric'}),
    month:time.gameCalendarDate('2026-11-01',{month:'long',day:'numeric'}),
    monday:time.nextEasternMonday(new Date('2026-10-19T01:00:00Z')),
    nextMonday:time.nextEasternMonday(new Date('2026-10-19T05:00:00Z')),humanPhoto};
  })()`);
  assert.equal(report.pool,30);assert.equal(report.reachable,30);assert.equal(report.distinct,30);assert(report.stable);
  assert.equal(report.summer,'2026-06-30');assert.equal(report.winter,'2026-11-30');
  assert.equal(report.dateOnly,'October 12');assert.equal(report.month,'November 1');
  assert.equal(report.monday,'2026-10-19');assert.equal(report.nextMonday,'2026-10-26');
  await b.wait("document.querySelectorAll('#portrait-grid img').length===30&&[...document.querySelectorAll('#portrait-grid img')].every(i=>i.complete&&i.naturalWidth===144)");
  assert.equal(await b.evaluate("document.querySelector('#human-photo img').getAttribute('src')"),report.humanPhoto);
  assert.equal(await b.evaluate("document.querySelector('#human-initials img')===null"),true);
  assert.equal(await b.evaluate("document.querySelector('#human-initials').textContent"),'HI');
  fs.mkdirSync('generated-artifacts/bot-avatars',{recursive:true});
  for(const width of[390,1280]){
   await b.cmd('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:width<600});
   await b.evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
   assert(await b.evaluate("document.documentElement.scrollWidth<=innerWidth+1"),'No horizontal overflow');
   assert.equal(await b.evaluate("!!document.querySelector('vite-error-overlay')"),false);
   const image=await b.cmd('Page.captureScreenshot',{format:'jpeg',quality:85});
   fs.writeFileSync('generated-artifacts/bot-avatars/gallery-'+width+'.jpg',Buffer.from(image.data,'base64'));
  }
  console.log('PASS 30 loaded real-component animal portraits, full pool rotation, stable rerenders, human avatars unchanged, mobile/desktop fit, and Eastern dates/Monday scheduling from a Tokyo browser.');
 }finally{
  b?.close();
  if(target)await fetch(`http://127.0.0.1:${port}/json/close/${target.id}`);
 }
})().catch(e=>{console.error(e);process.exitCode=1});
