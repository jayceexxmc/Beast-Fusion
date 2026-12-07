// Actual ArenaCard rendered with isolated signed-image fixtures; no live account.
const assert=require('node:assert/strict'),fs=require('node:fs');
const {browserTab}=require('./browser-test-tools.cjs');
const port=Number(process.env.BROWSER_PORT||9235);
(async()=>{
 let b,target;
 try{
  target=await(await fetch(`http://127.0.0.1:${port}/json/new?about:blank`,{method:'PUT'})).json();
  b=await browserTab(target.id,port);
  await b.navigate('/login');
  await b.wait("!!document.querySelector('#root input[type=password]')");
  await b.evaluate(`(async()=>{
   const React=(await import('/node_modules/.vite/deps/react.js')).default;
   const dom=await import('/node_modules/.vite/deps/react-dom_client.js'),{createRoot}=dom.default??dom;
   const {ArenaCard}=await import('/src/pages/online.tsx');
   const image=(w,h)=>'data:image/svg+xml;base64,'+btoa('<svg xmlns="http://www.w3.org/2000/svg" width="'+w+'" height="'+h+'"><rect width="100%" height="100%" fill="#227a91"/><rect x="0" y="0" width="12%" height="100%" fill="#f8cc54"/><rect x="88%" y="0" width="12%" height="100%" fill="#f07568"/><rect x="12%" y="0" width="76%" height="10%" fill="#c6f2cc"/><rect x="12%" y="90%" width="76%" height="10%" fill="#f5ebd6"/><text x="50%" y="52%" text-anchor="middle" fill="white" font-size="32">FULL ART</text></svg>');
   const images={wide:image(600,300),tall:image(300,600),square:image(400,400)};
   const {requireDb}=await import('/src/lib/beast-db.ts');window.artSigns=0;
   requireDb().storage.from=()=>({createSignedUrl:async name=>{
    window.artSigns++;return{data:{signedUrl:images[name]},error:null};
   }});
   const host=document.createElement('main');host.style.cssText='max-width:1000px;margin:auto;padding:12px';document.body.replaceChildren(host);
   const root=createRoot(host),cards=['wide','tall','square'].map((shape,i)=>({
    name:['Wide sea turtle artwork','Tall owl artwork','Square artwork'][i],element:'Water',power:i+1,rarity:['rare','common','epic'][i],
    category:'Animal',image_path:shape,crop_x:0,crop_y:100
   }));
   window.arenaArtRender=reveal=>root.render(React.createElement('section',{className:'bt-arena'},
    React.createElement('h2',null,reveal?'Revealed cards':'Your hand'),
    React.createElement('div',{className:'bt-hand'+(reveal?' reveal n3':''),style:{display:'flex',gap:10,alignItems:'stretch'}},
     ...cards.map((card,i)=>React.createElement(ArenaCard,{key:i,card,testId:'art-card-'+i,footer:React.createElement('strong',null,'2 pts'),...(!reveal?{onClick:()=>{window.arenaArtClicks=(window.arenaArtClicks||0)+1}}:{})})))
   ));
   window.arenaArtRender(false);
  })()`);
  await b.wait("document.querySelectorAll('.arena-art-image').length===3&&Array.from(document.querySelectorAll('.arena-art-image')).every(i=>i.complete&&i.naturalWidth>0)");
  fs.mkdirSync('generated-artifacts/arena-full-art',{recursive:true});
  for(const [width,height]of [[390,844],[844,390],[1280,900]])for(const reveal of [false,true]){
   await b.cmd('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<900});
   await b.evaluate(`arenaArtRender(${reveal})`);
   await b.wait(`document.querySelector('.bt-hand').classList.contains('reveal')===${reveal}&&Array.from(document.querySelectorAll('.arena-art-image')).every(i=>i.complete&&i.naturalWidth>0)`);
   // Reveal cards rotate into view; measuring mid-flip falsely reports a narrow frame.
   await b.wait("Array.from(document.querySelectorAll('.bt-card')).every(c=>Math.abs(c.getBoundingClientRect().width-c.offsetWidth)<1)");
   const state=await b.evaluate(`(()=>{const cards=Array.from(document.querySelectorAll('.bt-card'));return{
    sizes:cards.map(c=>{const r=c.getBoundingClientRect(),a=c.querySelector('.bt-card-art').getBoundingClientRect();return{w:r.width,h:r.height,aw:a.width,ah:a.height}}),
     art:cards.map(c=>{const i=c.querySelector('.arena-art-image'),s=getComputedStyle(i),r=i.getBoundingClientRect();const scale=Math.min(r.width/i.naturalWidth,r.height/i.naturalHeight);return{fit:s.objectFit,position:s.objectPosition,whole:i.naturalWidth*scale<=r.width+.1&&i.naturalHeight*scale<=r.height+.1,back:!!c.querySelector('.arena-art-backdrop'),blur:s.filter,images:c.querySelectorAll('.bt-card-art img').length}}),
    signs:artSigns,overflow:document.documentElement.scrollWidth>innerWidth+1};})()`);
    assert.equal(state.signs,3,'One signing request per artwork, not per rerender');
   assert.equal(state.overflow,false);
   for(const size of state.sizes){assert(Math.abs(size.aw-size.ah)<1,'Square art frame '+JSON.stringify({width,height,reveal,state}));assert(Math.abs(size.h-state.sizes[0].h)<1,'Uniform card heights '+JSON.stringify(state.sizes));}
    for(const art of state.art){assert.equal(art.fit,'contain');assert.equal(art.position,'50% 50%');assert(art.whole);assert.equal(art.back,false,'No blurred background copy');assert.equal(art.blur,'none');assert.equal(art.images,1);}
   if(!reveal){await b.click('[data-testid=art-card-0]');assert(await b.evaluate('arenaArtClicks>0'));}
   const shot=await b.cmd('Page.captureScreenshot',{format:'jpeg',quality:85});
   fs.writeFileSync('generated-artifacts/arena-full-art/'+width+'-'+(reveal?'reveal':'hand')+'.jpg',Buffer.from(shot.data,'base64'));
  }
   console.log('PASS full wide/portrait/square artwork without blurred backgrounds, equal square frames/card sizes, hand and reveal, portrait/landscape/desktop, click-through and no extra signing requests.');
 }finally{b?.close();if(target)await fetch('http://127.0.0.1:'+port+'/json/close/'+target.id).catch(()=>{});}
})().catch(e=>{console.error(e.message);process.exitCode=1});
