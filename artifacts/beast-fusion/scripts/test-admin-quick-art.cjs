const fs=require('fs'),path=require('path'),crypto=require('crypto'),zlib=require('zlib'),assert=require('assert/strict');
const {createClient}=require('../node_modules/@supabase/supabase-js'),{browserTab}=require('./browser-test-tools.cjs');
const root=path.resolve(__dirname,'../../..'),dir=root+'/generated-artifacts/admin-quick-art';
const {Client}=require(path.resolve(root,'node_modules/.pnpm',fs.readdirSync(root+'/node_modules/.pnpm').find(n=>n.startsWith('pg@')),'node_modules/pg'));
const crc=b=>{let c=-1;for(const x of b){c^=x;for(let n=0;n<8;n++)c=(c>>>1)^((c&1)?0xedb88320:0)}return(c^-1)>>>0};
const chunk=(t,b)=>{const type=Buffer.from(t),size=Buffer.alloc(4),sum=Buffer.alloc(4);size.writeUInt32BE(b.length);sum.writeUInt32BE(crc(Buffer.concat([type,b])));return Buffer.concat([size,type,b,sum])};
function png(){const w=800,h=400,head=Buffer.alloc(13);head.writeUInt32BE(w,0);head.writeUInt32BE(h,4);head[8]=8;head[9]=2;const pixels=Buffer.alloc((w*3+1)*h);for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=y*(w*3+1)+1+x*3,color=x<w/3?[240,35,40]:x<2*w/3?[30,210,80]:[35,80,245];for(let k=0;k<3;k++)pixels[i+k]=color[k]}return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',head),chunk('IDAT',zlib.deflateSync(pixels)),chunk('IEND',Buffer.alloc(0))])}
async function main(){
 fs.mkdirSync(dir,{recursive:true});fs.writeFileSync(dir+'/wide.png',png());fs.writeFileSync(dir+'/invalid.txt','not an image');fs.writeFileSync(dir+'/broken.png','not a decoded PNG');
 const admin=createClient(process.env.VITE_SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false}});
 const viewer=createClient(process.env.VITE_SUPABASE_URL,process.env.VITE_SUPABASE_ANON_KEY,{auth:{persistSession:false}});
 const db=new Client({connectionString:process.env.SUPABASE_DATABASE_URL,ssl:{ca:fs.readFileSync('/tmp/supabase-ca.crt','utf8'),rejectUnauthorized:true}});
 const q=(s,v)=>db.query(s,v),one=async(s,v)=>(await q(s,v)).rows[0];
 const users=[],entries=[],uploads=[];let b,context,socket,cmd;
 const prefix='QuickArtQA'+crypto.randomBytes(5).toString('hex');
 try{
  await db.connect();
  for(let i=0;i<2;i++){
   const email=`quick-art-${crypto.randomBytes(7).toString('hex')}@example.test`,password=crypto.randomBytes(24).toString('base64url');
   const r=await admin.auth.admin.createUser({email,password,email_confirm:true,user_metadata:{username:'ArtQA'+crypto.randomBytes(4).toString('hex')}});if(r.error)throw r.error;users.push({id:r.data.user.id,email,password});
  }
  await q('insert into public.bf_admin_users(user_id) values($1)',[users[0].id]);
  const pageSize=Number(fs.readFileSync(root+'/artifacts/beast-fusion/src/lib/admin-db.ts','utf8').match(/ADMIN_PAGE_SIZE\s*=\s*(\d+)/)[1]);
  await q('begin');await q('set local role authenticated');await q("select set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claim.role','authenticated',true)",[users[0].id]);
  for(let i=0;i<=pageSize;i++){
   const r=(await one("select public.bf_admin_action('create_animal',$1) a",[JSON.stringify({name:prefix+' '+String(i).padStart(3,'0'),element:'Earth',power:3,rarity:'legendary'})])).a;
   entries.push(r.identity);await q('select public.bf_admin_retire_card($1,true)',[r.identity]);
  }
  await q('commit');
  await q('begin');await q('set local role authenticated');await q("select set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claim.role','authenticated',true)",[users[0].id]);
  const targetEntry=(await one("select public.bf_admin_removed_catalog('animal',$1,1) d",[prefix])).d.entries[0],identity=targetEntry.identity,id=identity.slice('animal:'.length);
  await q('commit');
  const name=targetEntry.name;
  await q("insert into public.cards(owner_id,name,element,power,category,rarity,source_catalog_id,discovery_identity,image_path) values($1,$2,'Earth',3,'Animal','legendary',$3,$4,null),($6,$2,'Earth',3,'Animal','legendary',$3,$4,$5)",[users[1].id,name,id,identity,users[0].id+'/personal.png',users[0].id]);
  await q('begin');await q('set local role authenticated');await q("select set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claim.role','authenticated',true)",[users[0].id]);
  await q("select public.bf_admin_update_card($1,'Earth',3,'epic')",[identity]);await q("select public.bf_admin_update_card($1,'Earth',3,'legendary')",[identity]);await q('commit');
  const signed=await viewer.auth.signInWithPassword({email:users[1].email,password:users[1].password});if(signed.error)throw signed.error;
  const denied=await viewer.rpc('bf_admin_action',{p_action:'set_art',p_payload:{identity,image_path:null}});assert(denied.error,'Non-admin must not edit global art');
  const version=await(await fetch('http://127.0.0.1:9230/json/version')).json();socket=new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((resolve,reject)=>{socket.onopen=resolve;socket.onerror=reject});let seq=0;const pending=new Map();
  cmd=(method,params={})=>new Promise((resolve,reject)=>{const n=++seq;pending.set(n,{resolve,reject,method});socket.send(JSON.stringify({id:n,method,params}))});
  socket.onmessage=e=>{const r=JSON.parse(e.data);if(r.id){const p=pending.get(r.id);if(p){pending.delete(r.id);r.error?p.reject(new Error(p.method+': '+r.error.message)):p.resolve(r.result)}}};
  context=(await cmd('Target.createBrowserContext')).browserContextId;const target=(await cmd('Target.createTarget',{url:'about:blank',browserContextId:context})).targetId;b=await browserTab(target,9230);
  await b.cmd('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  const click=async(selector)=>{
   const pos=await b.evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});if(!e)throw Error('Missing control');e.scrollIntoView({block:'center',behavior:'instant'});const r=e.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;if(!e.contains(document.elementFromPoint(x,y)))throw Error('Obscured control');return{x,y}})()`);
   await b.cmd('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',clickCount:1,...pos});await b.cmd('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',clickCount:1,...pos});
  };
  const shot=async(n)=>fs.writeFileSync(dir+'/'+n+'.png',Buffer.from((await b.cmd('Page.captureScreenshot',{format:'png'})).data,'base64'));
  await b.navigate('/login');await b.wait("!!document.querySelector('[data-testid=input-email]')");await b.fill('[data-testid=input-email]',users[0].email);await b.fill('[data-testid=input-password]',users[0].password);await click('[data-testid=button-auth-submit]');await b.wait("!document.querySelector('[data-testid=input-email]')");
  await b.navigate('/admin');await b.wait("!!document.querySelector('[data-testid=toggle-admin-removed]')");await click('[data-testid=toggle-admin-removed]');
  await b.fill('[data-testid=input-admin-search]',prefix);await b.wait("document.querySelector('[data-testid=text-admin-total]')?.textContent==="+JSON.stringify(String(pageSize+1)+' entries'));
  await click('[data-testid=button-admin-next]');await b.wait("document.querySelector('[data-testid=text-admin-page]')?.textContent.includes('Page 2')");
  const button=`[data-testid="button-admin-quick-art-${identity}"]`;
  await b.wait(`!!document.querySelector(${JSON.stringify(button)})`);
  const tapSize=await b.evaluate(`(()=>{const r=document.querySelector(${JSON.stringify(button)}).getBoundingClientRect();return{w:r.width,h:r.height}})()`);assert(tapSize.w>=44&&tapSize.h>=44);
  await b.wait("!!document.querySelector('[aria-label=\"Legendary rarity (golden star)\"]')");
  await shot('legendary-admin-mobile-light');
  await b.evaluate("window.__pickerClicks=0;const old=HTMLInputElement.prototype.click;HTMLInputElement.prototype.click=function(){if(this.dataset.testid==='input-admin-quick-art-file')window.__pickerClicks++;return old.call(this)};void 0");
  await b.cmd('Page.setInterceptFileChooserDialog',{enabled:true});
  const pick=async(file)=>{
   await click(button);const doc=await b.cmd('DOM.getDocument');const node=await b.cmd('DOM.querySelector',{nodeId:doc.root.nodeId,selector:'[data-testid=input-admin-quick-art-file]'});
   await b.cmd('DOM.setFileInputFiles',{nodeId:node.nodeId,files:[dir+'/'+file]});
  };
  await pick('invalid.txt');await b.wait("document.body.innerText.includes('Use a PNG, JPEG, or WebP image.')");assert.equal(await b.evaluate("!!document.querySelector('[data-testid=dialog-quick-art]')"),false);
  await pick('broken.png');await b.wait("!!document.querySelector('[data-testid=error-quick-art-decode]')");assert(await b.evaluate("document.querySelector('[data-testid=button-quick-art-save]').disabled"));await click('[data-testid=button-quick-art-cancel]');
  await pick('wide.png');await b.wait("document.querySelector('[data-testid=img-quick-art-preview]')?.naturalWidth===800");
  await b.wait("document.querySelector('[data-testid=preview-quick-art]')?.getBoundingClientRect().width>100");
  const bounds=await b.evaluate("(()=>{const r=document.querySelector('[data-testid=dialog-quick-art]').getBoundingClientRect();return{x:r.x,y:r.y,right:r.right,bottom:r.bottom,w:innerWidth,h:innerHeight}})()");assert(bounds.x>=0&&bounds.y>=0&&bounds.right<=bounds.w+1&&bounds.bottom<=bounds.h+1);
  await click('[data-testid=button-quick-art-fit]');assert.equal(await b.evaluate("Number(document.querySelector('[data-testid=input-quick-art-zoom]').value)"),0.5);
  await click('[data-testid=button-quick-art-reset]');await click('[data-testid=button-quick-art-zoom-in]');
  const oldLeft=await b.evaluate("document.querySelector('[data-testid=img-quick-art-preview]').style.left");
  const p=await b.evaluate("(()=>{const r=document.querySelector('[data-testid=preview-quick-art]').getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2}})()");
  await b.cmd('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[p]});await b.cmd('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:p.x+60,y:p.y+8}]});await b.cmd('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await b.wait(`document.querySelector('[data-testid=img-quick-art-preview]').style.left!==${JSON.stringify(oldLeft)}`);
  await shot('crop-mobile-light');
  await b.evaluate("document.documentElement.dataset.theme='dark';document.documentElement.classList.add('dark');void 0");
  await b.wait("getComputedStyle(document.querySelector('[data-testid=button-quick-art-fit]')).backgroundColor==='rgb(41, 61, 50)'");
  const contrast=await b.evaluate("(()=>{const s=getComputedStyle(document.querySelector('[data-testid=button-quick-art-fit]')),lum=c=>c.match(/[\\d.]+/g).slice(0,3).map(x=>Number(x)/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4).reduce((a,x,i)=>a+x*[.2126,.7152,.0722][i],0),a=lum(s.color),d=lum(s.backgroundColor);return(Math.max(a,d)+.05)/(Math.min(a,d)+.05)})()");assert(contrast>=4.5,'Dark crop controls must be readable');
  await shot('crop-mobile-dark');
  const expected=await b.evaluate("(()=>{const im=document.querySelector('[data-testid=img-quick-art-preview]'),factor=1024/document.querySelector('[data-testid=preview-quick-art]').clientWidth,c=document.createElement('canvas');c.width=c.height=1024;const ctx=c.getContext('2d');ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';ctx.drawImage(im,parseFloat(im.style.left)*factor,parseFloat(im.style.top)*factor,parseFloat(im.style.width)*factor,parseFloat(im.style.height)*factor);let h=2166136261;for(const x of ctx.getImageData(0,0,1024,1024).data)h=Math.imul(h^x,16777619);return h>>>0})()");
  await click('[data-testid=button-quick-art-save]');await b.wait("!document.querySelector('[data-testid=dialog-quick-art]')");
  await b.wait("document.querySelector('[data-testid=text-admin-page]')?.textContent.includes('Page 2')");
  const saved=(await one('select image_path from public.bf_shared_defaults where identity=$1',[identity])).image_path;assert(saved);uploads.push(saved);
  const download=await admin.storage.from('catalog-art').download(saved);if(download.error)throw download.error;const bytes=Buffer.from(await download.data.arrayBuffer());assert.equal(bytes.readUInt32BE(16),1024);assert.equal(bytes.readUInt32BE(20),1024);
  const actual=await b.evaluate(`(async()=>{const bytes=Uint8Array.from(atob(${JSON.stringify(bytes.toString('base64'))}),c=>c.charCodeAt(0)),im=await createImageBitmap(new Blob([bytes],{type:'image/png'})),c=document.createElement('canvas');c.width=c.height=1024;const ctx=c.getContext('2d');ctx.drawImage(im,0,0);let h=2166136261;for(const x of ctx.getImageData(0,0,1024,1024).data)h=Math.imul(h^x,16777619);im.close();return h>>>0})()`);assert.equal(actual,expected,'Saved pixels must match dragged/zoomed preview');
  assert.equal(await b.evaluate("document.querySelector('[data-testid=input-admin-search]').value"),prefix);
  const owned=(await q('select image_path,power,rarity from public.cards where owner_id=any($1::uuid[]) and source_catalog_id=$2 order by image_path nulls first',[users.map(u=>u.id),id])).rows;assert.equal(owned[0].image_path,null);assert.equal(owned[1].image_path,users[0].id+'/personal.png');assert(owned.every(c=>c.power===3&&c.rarity==='legendary'));
  await pick('wide.png');await b.wait("!!document.querySelector('[data-testid=dialog-quick-art]')");await click('[data-testid=button-quick-art-cancel]');assert.equal((await one('select image_path from public.bf_shared_defaults where identity=$1',[identity])).image_path,saved);
  await pick('wide.png');await b.wait("!!document.querySelector('[data-testid=img-quick-art-preview]')");await click('[data-testid=button-quick-art-fit]');await click('[data-testid=button-quick-art-save]');await b.wait("!document.querySelector('[data-testid=dialog-quick-art]')");
  const replacement=(await one('select image_path from public.bf_shared_defaults where identity=$1',[identity])).image_path;assert.notEqual(replacement,saved);uploads.push(replacement);assert(!(await admin.storage.from('catalog-art').download(saved)).error,'Previous image must remain for history');
  assert(await b.evaluate('window.__pickerClicks>=5'));assert(await b.evaluate('document.documentElement.scrollWidth<=innerWidth+1'));
  await b.cmd('Emulation.setDeviceMetricsOverride',{width:1280,height:800,deviceScaleFactor:1,mobile:false});await pick('wide.png');await b.wait("!!document.querySelector('[data-testid=img-quick-art-preview]')");await shot('crop-desktop-dark');await click('[data-testid=button-quick-art-cancel]');
  console.log('PASS native immediate picker, invalid type/decode, mobile touch drag, fit/fill/zoom, exact saved PNG pixels, admin-only global save, private art/stat preservation, same-file reselection/cancel, old image retention, page2/search persistence and mobile/desktop dark/light layouts.');
 }finally{
  await q('rollback').catch(()=>{});
  b?.close();if(context)await cmd('Target.disposeBrowserContext',{browserContextId:context}).catch(()=>{});socket?.close();
  for(const u of users)await admin.auth.admin.deleteUser(u.id);
  if(entries.length){await q('begin');await q('delete from public.bf_shared_defaults where identity=any($1::text[])',[entries]);await q('delete from public.bf_animal_catalog where id=any($1::uuid[])',[entries.map(i=>i.slice('animal:'.length))]);await q('commit')}
  if(uploads.length)await admin.storage.from('catalog-art').remove(uploads);
  await db.end();
 }
}
main().catch(e=>{console.error(e.stack||e);process.exitCode=1});
