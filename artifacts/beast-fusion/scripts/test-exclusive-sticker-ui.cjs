// Actual sticker editor with intercepted APIs; never writes live account data.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict'),{spawn}=require('node:child_process');
const {browserTab,sleep}=require('./browser-test-tools.cjs');
async function main(){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'exclusive-sticker-')),port=9254,uid='f2160000-0000-4000-8000-000000000001',key='custom-sticker-f2160000-0000-4000-8000-000000000002';
 const chrome=spawn('/repl/tools/bin/chromium',['--headless','--no-sandbox','--disable-dev-shm-usage',`--remote-debugging-port=${port}`,`--user-data-dir=${dir}`,'about:blank'],{stdio:'ignore'});
 const rows=[{key,kind:'sticker',name:'Exclusive test sticker',symbol:'*',image_path:`admin/${uid}/f2160000-0000-4000-8000-000000000003.png`,exclusive:true}];const saves=[];let browser;
 try{
  for(let n=0;n<60;n++){try{if((await fetch(`http://127.0.0.1:${port}/json/version`)).ok)break;}catch{}await sleep(200);}
  const target=await(await fetch(`http://127.0.0.1:${port}/json/new?about:blank`,{method:'PUT'})).json();browser=await browserTab(target.id,port);
  browser.route(async req=>{
   const url=new URL(req.request.url);let value=null,status=200,binary=false;
   if(req.request.method!=='OPTIONS'){
    if(url.pathname.endsWith('/bf_cosmetic_catalog'))value=rows;
    else if(url.pathname.endsWith('/rpc/bf_admin_card_sticker_save')){
     const p=JSON.parse(req.request.postData).p_payload;saves.push(p);Object.assign(rows[0],{name:p.display_name,exclusive:p.exclusive});value=p;
    }else if(url.pathname.includes('/storage/v1/object/public/card-stickers/')){binary=true;value=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');}
    else{status=400;value={message:'Unexpected isolated fixture request'};}
   }
   await browser.cmd('Fetch.fulfillRequest',{requestId:req.requestId,responseCode:status,responseHeaders:[{name:'Content-Type',value:binary?'image/png':'application/json'},{name:'Access-Control-Allow-Origin',value:'*'},{name:'Access-Control-Allow-Headers',value:'*'},{name:'Access-Control-Allow-Methods',value:'GET,POST,OPTIONS'}],body:(binary?value:Buffer.from(JSON.stringify(value))).toString('base64')});
  });
  await browser.cmd('Fetch.enable',{patterns:[{urlPattern:'*/rest/v1/*'},{urlPattern:'*/storage/v1/*'},{urlPattern:'*/auth/v1/*'}]});
  await browser.navigate('/');await browser.wait("!!document.querySelector('input[type=email]')");
  await browser.evaluate(`(async()=>{
   const [r,d,c]=await Promise.all([import('/node_modules/.vite/deps/react.js'),import('/node_modules/.vite/deps/react-dom_client.js'),import('/src/components/admin-card-stickers.tsx')]);
   const R=r.default||r,D=d.default||d;document.getElementById('root').style.display='none';
   const host=document.createElement('main');document.body.appendChild(host);window.stickerQaRoot=D.createRoot(host);
   window.stickerQaRoot.render(R.createElement(c.AdminCardStickers,{userId:${JSON.stringify(uid)},notify:()=>{}}));
  })()`);
  const edit=`[data-testid=button-edit-card-sticker-${key}]`,checkbox='[data-testid=checkbox-admin-card-sticker-exclusive]';
  await browser.wait(`!!document.querySelector(${JSON.stringify(edit)})`);
  await browser.click(edit);assert.equal(await browser.evaluate(`document.querySelector('${checkbox}').checked`),true);
  await browser.click(checkbox);await browser.click('[data-testid=button-admin-save-card-sticker]');
  await browser.wait("!document.querySelector('[aria-label=\"Card sticker editor\"]')");
  assert.equal(saves[0].exclusive,false);assert.equal(saves[0].image_path,rows[0].image_path);
  await browser.click(edit);assert.equal(await browser.evaluate(`document.querySelector('${checkbox}').checked`),false);
  await browser.click(checkbox);await browser.click('[data-testid=button-admin-save-card-sticker]');
  await browser.wait("!document.querySelector('[aria-label=\"Card sticker editor\"]')");
  assert.equal(saves[1].exclusive,true);
  await browser.click('[data-testid=button-admin-new-card-sticker]');assert.equal(await browser.evaluate(`document.querySelector('${checkbox}').checked`),false);
  console.log('PASS: real editor loads exclusivity, toggles both directions, persists/reopens with existing art, and defaults new stickers to non-exclusive.');
 }finally{
  browser?.close();const stopped=new Promise(resolve=>chrome.once('exit',resolve));chrome.kill('SIGTERM');await Promise.race([stopped,sleep(1500)]);
  fs.rmSync(dir,{recursive:true,force:true,maxRetries:5,retryDelay:150});
 }
}
main().catch(error=>{console.error(error.message);process.exitCode=1});
