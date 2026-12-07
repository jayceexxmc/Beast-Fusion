// Actual Auth, actual uploaded personal art and live SQL/RLS functions.
// Profile/card/cosmetic/reward fixtures stay in a rolled-back transaction.
const fs=require('node:fs'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {browserTab,sleep}=require('./browser-test-tools.cjs');
const {createClient}=require('../node_modules/@supabase/supabase-js');
const root=require('node:path').resolve(__dirname,'../../..');
const pgDir=fs.readdirSync(root+'/node_modules/.pnpm').find(n=>n.startsWith('pg@'));
const {Client}=require(root+`/node_modules/.pnpm/${pgDir}/node_modules/pg`);
async function main(){
 const service=createClient(process.env.VITE_SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false}});
 const player=createClient(process.env.VITE_SUPABASE_URL,process.env.VITE_SUPABASE_ANON_KEY,{auth:{persistSession:false}});
 let uid,db,b,tx=false,path,serial=Promise.resolve();
 const run=fn=>{const p=serial.then(fn);serial=p.catch(()=>{});return p};
 try{
  const email=`favorite-${crypto.randomBytes(6).toString('hex')}@example.test`,password=crypto.randomBytes(24).toString('base64url');
  const created=await service.auth.admin.createUser({email,password,email_confirm:true,user_metadata:{username:'FavoriteQA'+crypto.randomBytes(3).toString('hex')}});
  if(created.error)throw created.error;uid=created.data.user.id;
  const login=await player.auth.signInWithPassword({email,password});if(login.error)throw login.error;
  const init=await player.rpc('initialize_profile');if(init.error)throw init.error;
  const u=new URL(process.env.SUPABASE_DATABASE_URL);for(const k of ['sslmode','sslrootcert','sslcert','sslkey'])u.searchParams.delete(k);
  db=new Client({connectionString:u.toString(),ssl:{rejectUnauthorized:true,ca:fs.readFileSync('/tmp/supabase-ca.crt','utf8')}});await db.connect();
  await db.query("select set_config('request.jwt.claim.sub',$1,false)",[uid]);
  const ids=(await db.query('select id from public.cards where owner_id=$1 order by created_at limit 5',[uid])).rows.map(x=>x.id);
  path=`${uid}/${ids[0]}/${crypto.randomUUID()}.png`;
  const upload=await player.storage.from('card-art').upload(path,Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=','base64'),{contentType:'image/png'});if(upload.error)throw upload.error;
  await db.query('begin');tx=true;
  await db.query("update public.cards set name='Favorite QA Low Power',power=0,image_path=$2,crop_x=27,crop_y=73 where id=$1",[ids[0],path]);
  await db.query('insert into public.bf_admin_users(user_id) values($1)',[uid]);
  await db.query("select public.bf_admin_player_adjust('grant_cosmetic',$1::jsonb)",[JSON.stringify({target_id:uid,request_id:crypto.randomUUID(),reason:'Private favorite artwork QA fixture',quantity:1,cosmetic_key:'galaxy'})]);
  const item=(await db.query('select public.bf_cosmetics_state() s')).rows[0].s.items.find(x=>x.key==='galaxy');
  await db.query('select public.bf_cosmetic_move($1,$2)',[item.id,ids[0]]);
  await db.query("select public.bf_credit_coins($1,'favorite-ui-credit','care',30,'{}')",[uid]);
  const expected=(await db.query('select public.bf_profile_notes_state() s')).rows[0].s;
  const pages=await(await fetch('http://127.0.0.1:9230/json/list')).json();b=await browserTab(pages.find(p=>p.type==='page').id,9230);
  await b.cmd('Storage.clearDataForOrigin',{origin:'http://127.0.0.1',storageTypes:'all'});
  const allowed=new Set(['bf_profile_notes_state','bf_profile_favorite','bf_cosmetics_state','bf_discovery_art_state']);
  b.route(p=>{
   const fn=new URL(p.request.url).pathname.split('/').pop();
   if(p.request.method==='OPTIONS'||(!['cards'].includes(fn)&&!allowed.has(fn))){void b.cmd('Fetch.continueRequest',{requestId:p.requestId});return}
   void run(async()=>{
    await db.query('savepoint ui');
    try{
     const header=Object.entries(p.request.headers).find(([k])=>k.toLowerCase()==='authorization')?.[1];
     const auth=await service.auth.getUser(String(header||'').replace(/^Bearer /i,''));if(auth.error||auth.data.user?.id!==uid)throw Error('Unauthorized fixture request');
     let data;if(fn==='cards')data=(await db.query('select * from public.cards where owner_id=$1 order by created_at desc',[uid])).rows;
     else {const args=Object.entries(JSON.parse(p.request.postData||'{}'));data=(await db.query(`select public.${fn}(${args.map(([k],i)=>`${k}=>$${i+1}`).join(',')}) r`,args.map(([,v])=>v))).rows[0].r}
     await db.query('release savepoint ui');
     await b.cmd('Fetch.fulfillRequest',{requestId:p.requestId,responseCode:200,responseHeaders:[{name:'Content-Type',value:'application/json'},{name:'Access-Control-Allow-Origin',value:'*'}],body:Buffer.from(JSON.stringify(data)).toString('base64')});
    }catch(e){await db.query('rollback to savepoint ui');await b.cmd('Fetch.fulfillRequest',{requestId:p.requestId,responseCode:400,responseHeaders:[{name:'Content-Type',value:'application/json'},{name:'Access-Control-Allow-Origin',value:'*'}],body:Buffer.from(JSON.stringify({message:e.message})).toString('base64')});throw e}
   }).catch(e=>console.error('Fixture request failed:',fn,e.message));
  });
  await b.cmd('Fetch.enable',{patterns:[{urlPattern:'*/rest/v1/*',requestStage:'Request'}]});
  await b.navigate('/collection');await b.wait("!!document.querySelector('[data-testid=input-email]')");
  await b.fill('[data-testid=input-email]',email);await b.fill('[data-testid=input-password]',password);await b.click('[data-testid=button-auth-submit]');
  await b.wait(`!!document.querySelector('[data-testid="favorite-${ids[0]}"]')&&!document.querySelector('[data-testid="favorite-${ids[0]}"]').disabled`);
  await b.click(`[data-testid="favorite-${ids[0]}"]`);await b.wait(`document.querySelector('[data-testid="favorite-${ids[0]}"]')?.getAttribute('aria-pressed')==='true'`);
  await b.navigate('/profile');await b.wait("document.querySelector('[data-testid=grid-profile-favorites]')?.innerText.includes('Favorite QA Low Power')");
  assert.equal(await b.evaluate(`document.querySelector('[data-testid=stats-profile-notes]').innerText.includes('${expected.coins_earned.toLocaleString()}')`),true);
  assert.equal(await b.evaluate("Array.from(document.querySelector('[data-testid=grid-profile-favorites]').querySelectorAll('button')).some(e=>e.className.includes('galaxy'))"),true);
  await b.wait("!!document.querySelector('[data-testid=grid-profile-favorites] img')&&document.querySelector('[data-testid=grid-profile-favorites] img').naturalWidth>0");
  assert.equal(await b.evaluate("document.querySelector('[data-testid=grid-profile-favorites] img').style.objectPosition"),'27% 73%');
  await b.click('[data-testid=button-edit-favorites]');await b.click(`[data-testid=grid-favorite-picker] [data-testid="favorite-${ids[1]}"]`);
  await b.wait("document.querySelectorAll('[data-testid=grid-profile-favorites] > div').length===2");
  await b.navigate('/profile');await b.wait("document.querySelectorAll('[data-testid=grid-profile-favorites] > div').length===2");
  await b.evaluate("document.querySelector('[data-testid=grid-profile-favorites]').scrollIntoView({block:'center'})");
  assert.equal(await b.evaluate('document.documentElement.scrollWidth<=innerWidth'),true);
  fs.writeFileSync('/tmp/beast-profile-favorites-mobile.png',Buffer.from((await b.cmd('Page.captureScreenshot',{format:'png'})).data,'base64'));
  await b.navigate('/collection');await b.wait(`document.querySelector('[data-testid="favorite-${ids[1]}"]')?.getAttribute('aria-pressed')==='true'`);
  await b.click(`[data-testid="favorite-${ids[1]}"]`);await b.wait(`document.querySelector('[data-testid="favorite-${ids[1]}"]')?.getAttribute('aria-pressed')==='false'`);
  await b.navigate('/profile');await b.wait("document.querySelectorAll('[data-testid=grid-profile-favorites] > div').length===1");
  assert.deepEqual((await run(()=>db.query('select public.bf_profile_notes_state() s'))).rows[0].s.favorite_ids,[ids[0]]);
  console.log('PASS: real mobile login, Collection/Profile add/remove and refresh persistence, favorite low-Power card with actual uploaded art/crop and equipped galaxy border, recorded coin total and no horizontal overflow.');
 }finally{
  await Promise.race([serial,sleep(1500)]);b?.close();
  if(db){if(tx)await db.query('rollback');await db.end()}
  if(path)await player.storage.from('card-art').remove([path]);
  if(uid){let error;for(let i=0;i<4;i++){const r=await service.auth.admin.deleteUser(uid);error=r.error;if(!error)break;await sleep(500)}if(error)throw error}
 }
}
main().catch(e=>{console.error(e.stack||e.message);process.exitCode=1});
