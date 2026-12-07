// Actual playback/admin components with intercepted APIs and deterministic media
// clocks (native headless MP3 clocks can stall). No real users/settings are changed.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict'),{spawn}=require('node:child_process');
const {browserTab,sleep}=require('./browser-test-tools.cjs');
async function main(){
 const profile=fs.mkdtempSync(path.join(os.tmpdir(),'raid-music-browser-')),port=9242;
 const file=path.resolve(__dirname,'../../../attached_assets/rite_of_the_fallen_king_1792257242298.mp3'),bytes=fs.readFileSync(file);
 const chrome=spawn('/repl/tools/bin/chromium',['--headless','--no-sandbox','--disable-dev-shm-usage',`--remote-debugging-port=${port}`,`--user-data-dir=${profile}`,'about:blank'],{stdio:'ignore'});
 let browser,track={name:'Rite of the Fallen King',path:'raid-default/supplied.mp3'},reads=0,signs=0,uploads=0,writes=0;
 const bossA='f2150000-0000-4000-8000-000000000001',bossB='f2150000-0000-4000-8000-000000000002',weekly='f2150000-0000-4000-8000-000000000003';
 const overrides=new Map();const bossSaves=[];let bossWrites=0;
 try{
  let ready=false;
  for(let n=0;n<60;n++){try{ready=(await fetch(`http://127.0.0.1:${port}/json/version`)).ok;}catch{}if(ready)break;await sleep(250);}
  assert(ready,'Chromium unavailable');
  const target=await(await fetch(`http://127.0.0.1:${port}/json/new?about:blank`,{method:'PUT'})).json();browser=await browserTab(target.id,port);
  browser.route(async req=>{
   let value=null,status=200,binary=false;
   const url=new URL(req.request.url),pathname=url.pathname;
   if(req.request.method!=='OPTIONS'){
    if(pathname.includes('/rest/v1/rpc/')){
     const name=pathname.split('/').pop(),body=JSON.parse(req.request.postData||'{}');
     if(name==='bf_home_music_get')value=null;
     else if(name==='bf_raid_music_get'){reads++;value=track;}
     else if(name==='bf_admin_raid_music'){writes++;track=body.p_path?{name:body.p_name,path:body.p_path}:null;}
     else if(name==='bf_raid_boss_music_get'){const custom=overrides.get(body.p_kind+':'+body.p_id);value=custom?{...custom,custom:true}:track?{...track,custom:false}:null;}
     else if(name==='bf_admin_raid_boss_music'){
      bossWrites++;bossSaves.push(body);
      if(bossWrites===1){status=400;value={code:'P0001',message:'QA boss retry'};}
      else{const key=body.p_kind+':'+body.p_id;if(body.p_path)overrides.set(key,{name:body.p_name,path:body.p_path});else overrides.delete(key);value=null;}
     }
     else{status=400;value={message:'Unexpected fixture RPC',code:'P0001'};}
    }else if(req.request.method==='GET'){binary=true;value=bytes;}
    else if(pathname.includes('/object/sign/')){
     signs++;value={signedURL:pathname.replace('/storage/v1','')+'?token=qa-'+signs};
    }else if(pathname.includes('/object/arena-music/')){
     uploads++;value={Key:'arena-music/'+pathname.split('/object/arena-music/')[1],Id:'fixture-object'};
    }else{status=400;value={message:'Unexpected storage request'};}
   }
   await browser.cmd('Fetch.fulfillRequest',{requestId:req.requestId,responseCode:status,responseHeaders:[
    {name:'Content-Type',value:binary?'audio/mpeg':'application/json'},{name:'Access-Control-Allow-Origin',value:'*'},
    {name:'Access-Control-Allow-Headers',value:'*'},{name:'Access-Control-Allow-Methods',value:'GET,POST,PUT,OPTIONS'}],
    body:(binary?value:Buffer.from(JSON.stringify(value))).toString('base64')});
  });
  await browser.cmd('Fetch.enable',{patterns:[{urlPattern:'*/rest/v1/rpc/*'},{urlPattern:'*/storage/v1/object/*'}]});
  await browser.navigate('/');await browser.wait("!!document.querySelector('input[type=email]')");
  await browser.evaluate(`(async()=>{
   const [rm,dm,w,sm,raid,nav,admin,db,bossAdmin,bossScope]=await Promise.all([
    import('/node_modules/.vite/deps/react.js'),import('/node_modules/.vite/deps/react-dom_client.js'),
    import('/node_modules/.vite/deps/wouter.js'),import('/src/components/site-music.tsx'),import('/src/components/raid-music.tsx'),
    import('/src/components/raid-navigation.tsx'),import('/src/components/admin-arena-music.tsx'),import('/src/lib/beast-db.ts'),
    import('/src/components/admin-raid-boss-music.tsx'),import('/src/lib/raid-music-state.ts')]);
   const R=rm.default||rm,D=dm.default||dm,clocks=new WeakMap(),playing=new WeakMap();
   window.raidQa={clocks,playing,plays:0,pauses:0};
   const p=HTMLMediaElement.prototype,src=Object.getOwnPropertyDescriptor(p,'src');
   Object.defineProperty(p,'currentTime',{configurable:true,get(){return clocks.get(this)||0},set(n){clocks.set(this,n)}});
   Object.defineProperty(p,'duration',{configurable:true,get(){return 178.49}});
   Object.defineProperty(p,'src',{configurable:true,get(){return src.get.call(this)},set(v){clocks.set(this,0);src.set.call(this,v);queueMicrotask(()=>this.dispatchEvent(new Event('loadedmetadata')))}});
   p.play=function(){playing.set(this,true);window.raidQa.plays++;this.dispatchEvent(new Event('play'));return Promise.resolve()};
   p.pause=function(){if(playing.get(this)){playing.set(this,false);window.raidQa.pauses++;this.dispatchEvent(new Event('pause'))}};
   db.requireDb().auth.getSession=async()=>({data:{session:{access_token:'qa-only-not-a-real-token',user:{id:'11111111-1111-4111-8111-111111111111'}}},error:null});
   document.getElementById('root').style.display='none';
   const host=document.createElement('main');host.className='page-wrap';document.body.appendChild(host);
   function Fixture(){
    const [page]=w.useLocation();
    const [boss,setBoss]=R.useState(null);window.raidQa.setBoss=setBoss;
    bossScope.useRaidBossMusic(boss?.kind||'room',page==='/raid'||page==='/raids'?boss?.id:undefined);
    return R.createElement(R.Fragment,null,R.createElement(sm.SiteMusic),R.createElement(raid.RaidMusic),
     page==='/raid'||page==='/raids'?R.createElement(nav.RaidNavigation):page==='/admin'?R.createElement(R.Fragment,null,
      R.createElement(admin.AdminArenaMusic,{target:'raid'}),
      R.createElement(bossAdmin.AdminRaidBossMusic,{kind:'room',id:${JSON.stringify(bossA)}}),
      R.createElement(bossAdmin.AdminRaidBossMusic,{kind:'weekly',id:${JSON.stringify(weekly)}})):R.createElement('p',null,'Browsing'));
   }
   D.createRoot(host).render(R.createElement(Fixture));
  })()`);
  await browser.wait("!!document.querySelector('[data-testid=raid-music-audio]')");
  assert.equal(reads,0,'Do not load raid settings/audio on unrelated pages');
  // Tap empty space, not the Music toggle at the top of this small fixture.
  await browser.cmd('Input.dispatchMouseEvent',{type:'mousePressed',x:380,y:800,button:'left',clickCount:1});
  await browser.cmd('Input.dispatchMouseEvent',{type:'mouseReleased',x:380,y:800,button:'left',clickCount:1});
  const go=async url=>{await browser.evaluate(`history.pushState({},'',${JSON.stringify(url)})`);await browser.wait(`location.pathname===${JSON.stringify(url.split('?')[0])}`);};
  await go('/raid');await browser.wait("document.querySelector('[data-testid=raid-music]').dataset.playing==='true'");
  await browser.evaluate("window.raidQa.audio=document.querySelector('[data-testid=raid-music-audio]');window.raidQa.audio.currentTime=37");
  const source=await browser.evaluate('window.raidQa.audio.src'),initialSigns=signs;
  assert.equal(await browser.evaluate("document.querySelector('[data-testid=site-music]').dataset.modeMusic"),'true','Browsing music must be paused');
  await browser.click('nav[aria-label="Raid modes"] a[href="/raids"]');await browser.wait("location.pathname==='/raids'");
  await browser.click('nav[aria-label="Raid modes"] a[href="/raid"]');await browser.wait("location.pathname==='/raid'");
  assert.deepEqual(await browser.evaluate("[document.querySelector('[data-testid=raid-music-audio]')===window.raidQa.audio,window.raidQa.audio.currentTime,window.raidQa.audio.src]"),[true,37,source]);
  assert.equal(signs,initialSigns,'Raid navigation must not sign/redownload the same track');
  await go('/');await browser.wait("document.querySelector('[data-testid=raid-music]').dataset.active==='false'");
  assert.equal(await browser.evaluate('window.raidQa.playing.get(window.raidQa.audio)'),false);
  await go('/raids');await browser.wait("document.querySelector('[data-testid=raid-music]').dataset.playing==='true'");
  assert.equal(await browser.evaluate('window.raidQa.audio.currentTime'),37,'Leaving/returning preserves position');
  await browser.click('.site-music-controls button.btn');
  await browser.wait("!window.raidQa.playing.get(window.raidQa.audio)");
  await browser.click('.site-music-controls button.btn');await browser.wait("window.raidQa.playing.get(window.raidQa.audio)");
  assert.equal(await browser.evaluate('window.raidQa.audio.currentTime'),37,'Mute must not reset playback');
  await browser.evaluate("document.querySelector('.site-music-controls input[type=range]').focus()");
  for(const key of ['Home','End']){
   await browser.cmd('Input.dispatchKeyEvent',{type:'keyDown',key,code:key});await browser.cmd('Input.dispatchKeyEvent',{type:'keyUp',key,code:key});
   await browser.wait(`window.raidQa.audio.volume===${key==='Home'?0:.2}`);
  }
  // Renew an expiring URL without losing the track's current playback position.
  await browser.evaluate("window.realNow=Date.now;Date.now=()=>window.realNow()+91*60000;window.dispatchEvent(new Event('bf:raid-music-changed'))");
  await browser.wait(`window.raidQa.audio.src!==${JSON.stringify(source)}`);
  assert.equal(await browser.evaluate('window.raidQa.audio.currentTime'),37);
  await browser.evaluate('Date.now=window.realNow');
  // Test the real Admin upload/save/remove form using a browser-local fake session.
  await go('/admin');await browser.wait("!!document.querySelector('[data-testid=admin-raid-music] input[type=file]')");
  const doc=await browser.cmd('DOM.getDocument');
  const input=await browser.cmd('DOM.querySelector',{nodeId:doc.root.nodeId,selector:'[data-testid=admin-raid-music] input[type=file]'});
  await browser.cmd('DOM.setFileInputFiles',{nodeId:input.nodeId,files:[file]});
  await browser.click('[data-testid=admin-raid-music] button.btn:not(.secondary)');
  await browser.wait("!!document.querySelector('[data-testid=admin-raid-music] .notice.success')");
  assert.equal(uploads,1);assert.equal(writes,1);assert(track.path.startsWith('11111111-1111-4111-8111-111111111111/'));
  await go('/raid');await browser.wait(`window.raidQa.audio.src.includes(${JSON.stringify(track.path)})`);
  assert.equal(await browser.evaluate('window.raidQa.audio.currentTime'),0,'A replacement is a new track');
  await go('/admin');await browser.wait("Array.from(document.querySelectorAll('[data-testid=admin-raid-music] button')).some(b=>b.textContent==='Remove raid soundtrack')");
  await browser.evaluate("Array.from(document.querySelectorAll('[data-testid=admin-raid-music] button')).find(b=>b.textContent==='Remove raid soundtrack').click()");
  await browser.wait("document.querySelector('[data-testid=admin-raid-music] .notice.success')?.textContent==='Raid soundtrack removed.'");
  assert.equal(writes,2);assert.equal(track,null);
  await go('/raids');await browser.wait("document.querySelector('[data-testid=raid-music]')?.textContent.includes('No raid soundtrack selected')");
  await browser.wait("!window.raidQa.playing.get(window.raidQa.audio)");
  track={name:'Shared fallback',path:'raid-default/fallback.mp3'};
  overrides.set('room:'+bossA,{name:'Boss A theme',path:'boss-a.mp3'});
  overrides.set('weekly:'+weekly,{name:'Weekly boss theme',path:'weekly.mp3'});
  const chooseBoss=async(kind,id)=>browser.evaluate(`window.raidQa.setBoss({kind:${JSON.stringify(kind)},id:${JSON.stringify(id)}})`);
  await chooseBoss('room',bossA);
  await browser.wait("window.raidQa.audio.src.includes('boss-a.mp3')");
  await browser.evaluate('window.raidQa.audio.currentTime=41');
  const signsBefore=signs;await chooseBoss('room',bossA);await sleep(150);
  assert.equal(await browser.evaluate('window.raidQa.audio.currentTime'),41);assert.equal(signs,signsBefore);
  await chooseBoss('room',bossB);await browser.wait("window.raidQa.audio.src.includes('fallback.mp3')");
  await chooseBoss('weekly',weekly);await browser.wait("window.raidQa.audio.src.includes('weekly.mp3')");
  assert.equal(await browser.evaluate("document.querySelectorAll('[data-testid=raid-music-audio]').length"),1);
  await go('/admin');
  await browser.click(`[data-testid=button-boss-music-${bossA}]`);
  await browser.wait(`document.querySelector('[data-testid=text-boss-music-${bossA}]')?.textContent.includes('Boss A theme')`);
  const documentNode=await browser.cmd('DOM.getDocument'),bossInput=await browser.cmd('DOM.querySelector',{nodeId:documentNode.root.nodeId,selector:`[data-testid=input-boss-music-${bossA}]`});
  await browser.cmd('DOM.setFileInputFiles',{nodeId:bossInput.nodeId,files:[file]});
  const uploadsBefore=uploads;
  await browser.click(`[data-testid=button-save-boss-music-${bossA}]`);
  await browser.wait(`document.querySelector('[data-testid=boss-music-room-${bossA}] [role=alert]')?.textContent.includes('QA boss retry')`);
  await browser.click(`[data-testid=button-save-boss-music-${bossA}]`);
  await browser.wait(`document.querySelector('[data-testid=boss-music-room-${bossA}] [role=status]')?.textContent==='Boss soundtrack saved.'`);
  assert.equal(bossWrites,2);assert.equal(uploads-uploadsBefore,1);assert.equal(bossSaves[0].p_path,bossSaves[1].p_path);
  assert.equal(bossSaves[1].p_kind,'room');assert.equal(bossSaves[1].p_id,bossA);
  await browser.click(`[data-testid=button-clear-boss-music-${bossA}]`);
  await browser.wait(`document.querySelector('[data-testid=text-boss-music-${bossA}]')?.textContent.includes('Shared soundtrack')`);
  assert(!overrides.has('room:'+bossA));assert(overrides.has('weekly:'+weekly));
  await go('/raids');await chooseBoss('room',bossA);
  await browser.wait("window.raidQa.audio.src.includes('fallback.mp3')");
  console.log('PASS: persistent shared music, scope-specific room/weekly tracks, same-boss position and signing reuse, shared fallback, browsing/mute/volume/URL renewal; actual admin upload, uncertain-save retry without duplicate upload, removal and boss isolation. Deterministic media clocks, not an audible-output claim.');
 }catch(error){
  if(browser)console.error('Fixture playback state:',await browser.evaluate(`JSON.stringify({
   path:location.pathname,raid:document.querySelector('[data-testid=raid-music]')?.outerHTML.replace(/src="[^"]*"/g,'src="[fixture track]"'),
   nav:!!document.querySelector('nav[aria-label="Raid modes"]'),plays:window.raidQa?.plays
  })`),{reads,signs,uploads,writes});
  throw error;
 }finally{
  browser?.close();const ended=new Promise(resolve=>chrome.once('exit',resolve));chrome.kill('SIGTERM');
  await Promise.race([ended,sleep(3000)]);if(chrome.exitCode===null)chrome.kill('SIGKILL');
  fs.rmSync(profile,{recursive:true,force:true,maxRetries:3,retryDelay:100});
 }
}
main().catch(error=>{console.error(error.message);process.exitCode=1});
