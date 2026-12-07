// Isolated real-component rendering; no authentication or live account writes.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict'),{spawn}=require('node:child_process');
const {browserTab,sleep}=require('./browser-test-tools.cjs');
async function main(){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'cosmetic-name-')),port=9252;
 const chrome=spawn('/repl/tools/bin/chromium',['--headless','--no-sandbox','--disable-dev-shm-usage',`--remote-debugging-port=${port}`,`--user-data-dir=${dir}`,'about:blank'],{stdio:'ignore'});
 let browser;
 try{
  for(let n=0;n<60;n++){try{if((await fetch(`http://127.0.0.1:${port}/json/version`)).ok)break;}catch{}await sleep(200);}
  const target=await(await fetch(`http://127.0.0.1:${port}/json/new?about:blank`,{method:'PUT'})).json();
  browser=await browserTab(target.id,port);
  await browser.cmd('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await browser.navigate('/');await browser.wait("!!document.querySelector('input[type=email]')");
  await browser.evaluate(`(async()=>{
   const [rm,dm,cos,card]=await Promise.all([import('/node_modules/.vite/deps/react.js'),import('/node_modules/.vite/deps/react-dom_client.js'),
    import('/src/components/cosmetics.tsx'),import('/src/components/specimen-card.tsx')]);
   const R=rm.default||rm,D=dm.default||dm;document.getElementById('root').style.display='none';
   const host=document.createElement('main');host.id='name-qa';host.style.cssText='padding:16px;background:#16392d;color:#fff;min-height:100vh';document.body.appendChild(host);
   const samples=['name-animated-rainbow','name-duo-spots-strawberry-vanilla','name-duo-half-ice-flame','name-duo-stripe-ember-current','name-blue','name-animated-gold',
    'name-rainbow','name-galaxy','name-fire','name-ice',
    ...cos.ANIMATED_NAME_KEYS.map(k=>'name-'+k),...cos.DUO_NAME_KEYS];
   const keys=[...new Set(samples)];window.nameQa={keys};
   D.createRoot(host).render(R.createElement(R.Fragment,null,
    R.createElement('section',{style:{display:'grid',gridTemplateColumns:'1fr 1fr',gap:12}},keys.map(key=>R.createElement('div',{key,'data-style':key,style:{padding:12,border:'1px solid #586',borderRadius:12}},
      R.createElement(cos.CosmeticSwatch,{kind:'name_color',styleKey:key,label:key}),
      R.createElement('div',{className:cos.nameClass({name_color:key}),style:{fontSize:24,marginTop:12}},'Beast Fusion'),
      R.createElement('small',{style:{display:'block',color:'#eee',overflowWrap:'anywhere',marginTop:6}},key)))),
    R.createElement(card.SpecimenCard,{testId:'qa-name-card',item:{id:'qa',name:'Rainbow Creature',element:'Earth',rarity:'common',category:'Animal',power:4,cosmetics:{name_color:'name-animated-rainbow'}}})));
  })()`);
  await browser.wait("document.querySelectorAll('#name-qa [data-style]').length>60");
  const metrics=await browser.evaluate(`Array.from(document.querySelectorAll('#name-qa [data-style]')).map(tile=>{
   const swatch=tile.querySelector('.cos-swatch'),text=swatch.querySelector('.cos-name')||swatch,s=getComputedStyle(text),card=getComputedStyle(tile.children[1]);
   return {key:tile.dataset.style,swatch:{fill:s.webkitTextFillColor,color:s.color,image:s.backgroundImage,clip:s.backgroundClip,stroke:s.webkitTextStrokeWidth,display:s.display,animation:s.animationName,shadow:s.textShadow},
    card:{fill:card.webkitTextFillColor,image:card.backgroundImage,shadow:card.textShadow}};
  })`);
  fs.writeFileSync('/tmp/cosmetic-name-rendering.json',JSON.stringify(metrics,null,2));
  fs.writeFileSync('/tmp/cosmetic-name-rendering.png',Buffer.from((await browser.cmd('Page.captureScreenshot',{format:'png'})).data,'base64'));
  if(process.env.NAME_COSMETIC_DIAGNOSE){console.log(JSON.stringify(metrics.slice(0,6),null,2));return;}
  for(const row of metrics.filter(x=>x.key!=='name-blue')){
   assert.notEqual(row.swatch.image,'none',row.key+' preview must retain its pattern');
   assert.equal(row.swatch.fill,'rgba(0, 0, 0, 0)',row.key+' preview must expose patterned fill');
   assert.notEqual(row.swatch.display,'grid',row.key+' patterned text must not be an anonymous grid item');
   assert.equal(row.swatch.shadow,'none',row.key+' must not cover its gradient with an opaque white glyph shadow');
   assert.notEqual(row.card.image,'none',row.key+' equipped card name must retain its pattern');
   assert.equal(row.card.shadow,'none',row.key+' equipped name must not be covered by a white shadow');
  }
  assert.equal(new Set(metrics.filter(x=>x.key.startsWith('name-duo-')).map(x=>x.swatch.image)).size,50,'Every two-tone palette must be distinct');
  assert.equal(await browser.evaluate("getComputedStyle(document.querySelector('[data-testid=qa-name-card] .card-name')).textShadow"),'none');
  for(const theme of ['light','dark']){
   await browser.evaluate(`document.documentElement.dataset.theme=${JSON.stringify(theme)}`);
   assert.equal(await browser.evaluate("Array.from(document.querySelectorAll('#name-qa .cos-name')).filter(e=>getComputedStyle(e).backgroundImage!=='none').every(e=>getComputedStyle(e).textShadow==='none')"),true,theme+' theme must preserve all patterned fills');
  }
  await browser.evaluate("document.documentElement.dataset.cardEffects='off';document.documentElement.dataset.motionEffects='reduced'");
  assert.equal(await browser.evaluate("Array.from(document.querySelectorAll('#name-qa .cos-n-anim')).every(e=>getComputedStyle(e).animationName==='none' && getComputedStyle(e).backgroundImage!=='none')"),true,'Effects off preserves unique static colors without animation');
  console.log('PASS: every animated and two-tone name retains its own patterned fill in actual swatches and equipped-name classes.');
 }finally{
  browser?.close();const exit=new Promise(resolve=>chrome.once('exit',resolve));chrome.kill('SIGTERM');
  await Promise.race([exit,sleep(1500)]);fs.rmSync(dir,{recursive:true,force:true,maxRetries:5,retryDelay:150});
 }
}
main().catch(error=>{console.error(error.message);process.exitCode=1});
