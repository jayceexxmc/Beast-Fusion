// Actual authenticated UI and Storage uploads. Catalog RPCs run against live
// functions in a rollback-only transaction: no fake public card/drop is exposed.
const fs=require('node:fs'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {browserTab,sleep}=require('./browser-test-tools.cjs');
const {createClient}=require('../node_modules/@supabase/supabase-js');
const root=require('node:path').resolve(__dirname,'../../..');
const pgDir=fs.readdirSync(root+'/node_modules/.pnpm').find(n=>n.startsWith('pg@'));
const {Client}=require(root+`/node_modules/.pnpm/${pgDir}/node_modules/pg`);
async function main(){
 const service=createClient(process.env.VITE_SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false}});
 const player=createClient(process.env.VITE_SUPABASE_URL,process.env.VITE_SUPABASE_ANON_KEY,{auth:{persistSession:false}});
 let uid,db,b,socket,context,cmd,transaction=false,queue=Promise.resolve();const uploaded=new Set();
 const id=crypto.randomUUID(),identity=`animal:${id}`,name=`Catalog QA ${crypto.randomBytes(4).toString('hex')}`;
 try{
  const email=`catalog-art-${crypto.randomBytes(6).toString('hex')}@example.test`,password=crypto.randomBytes(24).toString('base64url');
  const created=await service.auth.admin.createUser({email,password,email_confirm:true,user_metadata:{username:`ArtAdminQA${crypto.randomBytes(3).toString('hex')}`}});
  if(created.error)throw created.error;uid=created.data.user.id;
  const login=await player.auth.signInWithPassword({email,password});if(login.error)throw login.error;
  const init=await player.rpc('initialize_profile');if(init.error)throw init.error;
  db=new Client({connectionString:process.env.SUPABASE_DATABASE_URL,ssl:{ca:fs.readFileSync('/tmp/supabase-ca.crt','utf8'),rejectUnauthorized:true}});await db.connect();
  await db.query('insert into public.bf_admin_users(user_id) values($1)',[uid]);
  await db.query('begin');transaction=true;await db.query("select set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claim.role','authenticated',true)",[uid]);
  await db.query("insert into public.bf_animal_catalog(id,name,element,power,rarity,species,art_seed) values($1,$2,'Earth',6,'common','cat',1)",[id,name]);
  const owned=(await db.query("insert into public.cards(owner_id,name,element,power,category,source_catalog_id,copies) values($1,$2,'Earth',6,'Animal',$3,2) returning id",[uid,name,id])).rows[0].id;
  fs.writeFileSync('/tmp/beast-admin-variant-qa.png',Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l9sAAAAASUVORK5CYII=','base64'));
  const meta=await(await fetch('http://127.0.0.1:9230/json/version')).json();socket=new WebSocket(meta.webSocketDebuggerUrl);let seq=0;const waiters=new Map();
  await new Promise((resolve,reject)=>{socket.onopen=resolve;socket.onerror=reject});
  socket.onmessage=e=>{const m=JSON.parse(e.data);if(m.id){const p=waiters.get(m.id);if(p){waiters.delete(m.id);m.error?p.reject(Error(m.error.message)):p.resolve(m.result)}}};
  cmd=(method,params={})=>new Promise((resolve,reject)=>{const id=++seq;waiters.set(id,{resolve,reject});socket.send(JSON.stringify({id,method,params}))});
  context=(await cmd('Target.createBrowserContext')).browserContextId;
  b=await browserTab((await cmd('Target.createTarget',{url:'about:blank',browserContextId:context})).targetId,9230);
  const functions=new Set(['bf_admin_catalog','bf_admin_removed_catalog','bf_admin_retire_card','bf_admin_variant','bf_variant_catalog']);
  b.route(p=>{queue=queue.then(async()=>{
   const fn=new URL(p.request.url).pathname.split('/').pop();
   if(p.request.method!=='POST'){await b.cmd('Fetch.continueRequest',{requestId:p.requestId});return}
   const headers=[{name:'Content-Type',value:'application/json'},{name:'Access-Control-Allow-Origin',value:'*'}];
   try{
    assert.ok(functions.has(fn));
    const bearer=Object.entries(p.request.headers).find(([k])=>k.toLowerCase()==='authorization')?.[1]?.replace(/^Bearer /,'');
    const auth=await service.auth.getUser(bearer);assert.equal(auth.data.user?.id,uid,'Use real test-account authentication');
    const body=JSON.parse(p.request.postData||'{}'),entries=Object.entries(body);
    assert.ok(entries.every(([k])=>/^p_[a-z_]+$/.test(k)));
    if(body.p_payload?.image_path)uploaded.add(body.p_payload.image_path);
    await db.query('savepoint isolated_ui_rpc');let data;
    try{
     data=(await db.query(`select public.${fn}(${entries.map(([k],i)=>`${k}=>$${i+1}`).join(',')}) data`,entries.map(([,v])=>v&&typeof v==='object'?JSON.stringify(v):v))).rows[0].data;
     await db.query('release savepoint isolated_ui_rpc');
    }catch(e){await db.query('rollback to savepoint isolated_ui_rpc');throw e}
    await b.cmd('Fetch.fulfillRequest',{requestId:p.requestId,responseCode:200,responseHeaders:headers,body:Buffer.from(JSON.stringify(data)).toString('base64')});
   }catch(e){await b.cmd('Fetch.fulfillRequest',{requestId:p.requestId,responseCode:400,responseHeaders:headers,body:Buffer.from(JSON.stringify({message:e.message})).toString('base64')})}
  }).catch(e=>console.error('Isolated RPC bridge:',e.message))});
  await b.cmd('Fetch.enable',{patterns:[...functions].map(fn=>({urlPattern:`*/rest/v1/rpc/${fn}`,requestStage:'Request'}))});
  await b.navigate('/admin');await b.wait("!!document.querySelector('[data-testid=input-email]')");
  await b.fill('[data-testid=input-email]',email);await b.fill('[data-testid=input-password]',password);await b.click('[data-testid=button-auth-submit]');
  await b.wait("!!document.querySelector('[data-testid=input-admin-search]')");await b.fill('[data-testid=input-admin-search]',name);
  const del=`[data-testid="button-admin-delete-${identity}"]`,edit=`[data-testid="button-admin-edit-${identity}"]`;
  await b.wait(`!!document.querySelector(${JSON.stringify(del)})`);
  assert.ok(await b.evaluate(`document.querySelector(${JSON.stringify(edit)}).nextElementSibling===document.querySelector(${JSON.stringify(del)})`));
  await b.click(del);await b.wait("!!document.querySelector('[data-testid=button-confirm-catalog-delete]')");
  await b.click('[data-testid=button-cancel-catalog-delete]');
  assert.equal((await db.query('select public.bf_catalog_retired($1) retired',[identity])).rows[0].retired,false);
  await b.click(`[data-testid="button-admin-variants-${identity}"]`);await b.wait("!!document.querySelector('[data-testid=dialog-admin-variants]')");
  await b.fill('[data-testid=input-new-variant-label]','Moonlit QA');await b.click('[data-testid=button-create-variant]');
  await b.wait("!!document.querySelector('[data-testid^=\"row-admin-variant-\"]')");
  const variant=(await db.query('select id from public.bf_card_variants where parent_identity=$1',[identity])).rows[0].id;
  async function upload(){
   const doc=await b.cmd('DOM.getDocument');const node=await b.cmd('DOM.querySelector',{nodeId:doc.root.nodeId,selector:`[data-testid="input-variant-art-${variant}"]`});
   await b.cmd('DOM.setFileInputFiles',{nodeId:node.nodeId,files:['/tmp/beast-admin-variant-qa.png']});
    await b.wait("!!document.querySelector('[data-testid=dialog-quick-art]')&&!!document.querySelector('[data-testid=img-quick-art-preview]')");
    await b.click('[data-testid=button-quick-art-zoom-in]');
    await b.wait("document.querySelector('[data-testid=text-quick-art-zoom]')?.textContent==='115%'");
    await b.click('[data-testid=button-quick-art-save]');
    await b.wait("!document.querySelector('[data-testid=dialog-quick-art]')");
   await b.wait("document.querySelector('[data-testid^=\"row-admin-variant-\"]')?.innerText.includes('Published admin art')");
  }
  await upload();
  const first=(await db.query('select image_path from public.bf_card_variants where id=$1',[variant])).rows[0].image_path;assert.ok(first.startsWith('catalog/'));uploaded.add(first);
  await b.wait("!!document.querySelector('[data-testid^=\"row-admin-variant-\"] img')");
  assert.ok(await b.evaluate("(()=>{const r=document.querySelector('[data-testid=dialog-admin-variants]').getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight})()"));
  fs.writeFileSync('/tmp/beast-admin-variant-upload-mobile.png',Buffer.from((await b.cmd('Page.captureScreenshot',{format:'png'})).data,'base64'));
  await b.click(`[data-testid="button-remove-variant-art-${variant}"]`);await b.wait(`!document.querySelector('[data-testid="button-remove-variant-art-${variant}"]')`);
  assert.equal((await db.query('select image_path from public.bf_card_variants where id=$1',[variant])).rows[0].image_path,null);
  await upload();const replacement=(await db.query('select image_path from public.bf_card_variants where id=$1',[variant])).rows[0].image_path;uploaded.add(replacement);assert.notEqual(replacement,first);
  await b.click('[data-testid=button-close-variants]');await b.click(del);
  assert.ok(await b.evaluate("(()=>{const r=document.querySelector('[role=dialog][aria-label^=\"Delete Catalog QA\"]').getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight})()"));
  await b.click('[data-testid=button-confirm-catalog-delete]');await b.wait(`!document.querySelector(${JSON.stringify(del)})`);
  assert.equal((await db.query('select public.bf_catalog_retired($1) retired',[identity])).rows[0].retired,true);
  assert.equal((await db.query('select copies from public.cards where id=$1',[owned])).rows[0].copies,2);
  assert.equal((await db.query('select count(*)::int n from public.bf_active_animal_catalog where id=$1',[id])).rows[0].n,0);
  assert.equal((await db.query('select count(*)::int n from public.bf_crate_variant_pool where id=$1',[variant])).rows[0].n,0);
  await b.click('[data-testid=toggle-admin-removed]');await b.wait(`!!document.querySelector(${JSON.stringify(edit)})`);await b.click(edit);
  await b.click('[data-testid=button-admin-restore]');await b.wait("!document.querySelector('[data-testid=button-admin-restore]')");
  assert.equal((await db.query('select public.bf_catalog_retired($1) retired',[identity])).rows[0].retired,false);
  await db.query('rollback');transaction=false;
  await db.query('delete from public.bf_admin_users where user_id=$1',[uid]);
  assert.ok((await player.rpc('bf_admin_variant',{p_action:'update',p_payload:{id:variant,image_path:first}})).error);
  assert.ok((await player.rpc('bf_admin_retire_card',{p_identity:identity,p_retired:true})).error);
  const blocked=await player.storage.from('catalog-art').upload(`catalog/${crypto.randomUUID()}.png`,fs.readFileSync('/tmp/beast-admin-variant-qa.png'),{contentType:'image/png'});assert.ok(blocked.error);
   console.log('PASS: adjacent Delete button, cancel/confirm/restore, owned-copy preservation, public/crate/variant removal, actual authenticated admin PNG crop/zoom upload/display/removal/replacement without review, mobile dialog bounds and non-admin storage/action rejection. Catalog changes rolled back.');
 }finally{
  if(b){await b.cmd('Fetch.disable').catch(()=>{});await queue;b.close()}
  if(context)await cmd('Target.disposeBrowserContext',{browserContextId:context});socket?.close();
  if(db){if(transaction)await db.query('rollback');await db.query('delete from public.bf_admin_users where user_id=$1',[uid]);await db.end()}
  if(uploaded.size){const r=await service.storage.from('catalog-art').remove([...uploaded]);if(r.error)throw r.error}
  await player.auth.signOut();if(uid){const r=await service.auth.admin.deleteUser(uid);if(r.error)throw r.error}
 }
}
main().catch(e=>{console.error(e.stack||e.message);process.exitCode=1});
