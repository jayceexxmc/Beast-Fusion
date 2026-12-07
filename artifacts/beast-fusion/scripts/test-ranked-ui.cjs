// Real auth, live native Ranked RPCs, and transaction-isolated test rewards.
const fs=require('node:fs'),crypto=require('node:crypto');
const {browserTab,sleep}=require('./browser-test-tools.cjs');
const {createClient}=require('../node_modules/@supabase/supabase-js');
const root=require('node:path').resolve(__dirname,'../../..');
const dir=fs.readdirSync(root+'/node_modules/.pnpm').find(n=>n.startsWith('pg@'));
const {Client}=require(root+`/node_modules/.pnpm/${dir}/node_modules/pg`);
async function main(){
 const service=createClient(process.env.VITE_SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false}});
 let uid,db,b,tx=false,serial=Promise.resolve();
 const run=fn=>{const r=serial.then(fn);serial=r.catch(()=>{});return r;};
 try{
  const email=`rank-${crypto.randomBytes(5).toString('hex')}@example.test`,password=crypto.randomBytes(24).toString('base64url');
  const created=await service.auth.admin.createUser({email,password,email_confirm:true,user_metadata:{username:'RankQA'+crypto.randomBytes(3).toString('hex')}});
  if(created.error)throw created.error;uid=created.data.user.id;
  const u=new URL(process.env.SUPABASE_DATABASE_URL);for(const k of['sslmode','sslrootcert','sslcert','sslkey'])u.searchParams.delete(k);
  db=new Client({connectionString:u.toString(),ssl:{rejectUnauthorized:true,ca:fs.readFileSync('/tmp/supabase-ca.crt','utf8')}});await db.connect();
  await db.query("select set_config('request.jwt.claim.sub',$1,false)",[uid]);await db.query('select public.initialize_profile()');
  await db.query('begin');tx=true;
  await db.query("insert into public.bf_ranked_wins select $1,'solo',gen_random_uuid(),clock_timestamp() from generate_series(1,30)",[uid]);
  await db.query("select public.bf_ranked_state()");
  await db.query("update public.bf_ranked_inventory set unique_crates=1 where user_id=$1",[uid]);
  const ids=(await db.query('select id from public.cards where owner_id=$1 order by created_at limit 12',[uid])).rows.map(c=>c.id);
  await db.query('select public.save_deck($1,$2)', ['Ranked UI',ids]);
  const pages=await(await fetch('http://127.0.0.1:9230/json/list')).json();b=await browserTab(pages.find(p=>p.type==='page').id,9230);
  await b.cmd('Storage.clearDataForOrigin',{origin:'http://127.0.0.1',storageTypes:'all'});
  const allowed=new Set(['bf_ranked_state','bf_ranked_action','bf_ranked_start','bf_economy_state','bf_discovery_art_state','bf_cosmetics_state','bf_online_state','bf_public_lobbies']);
  b.route(p=>{
   if(p.request.method==='OPTIONS'){void b.cmd('Fetch.continueRequest',{requestId:p.requestId});return;}
   const fn=new URL(p.request.url).pathname.split('/').pop();
   if(!['cards','decks','matches'].includes(fn)&&!allowed.has(fn)){void b.cmd('Fetch.continueRequest',{requestId:p.requestId});return;}
   void run(async()=>{
    await db.query('savepoint ui');
    try{
     let data;
     if(['cards','decks','matches'].includes(fn))data=(await db.query(`select * from public.${fn} where owner_id=$1 order by ${fn==='decks'?'updated_at':'created_at'} desc`,[uid])).rows;
     else{const args=Object.entries(JSON.parse(p.request.postData||'{}'));if(args.some(([k])=>!/^p_[a-z_]+$/.test(k)))throw Error('Invalid argument');data=(await db.query(`select to_jsonb(public."${fn}"(${args.map(([k],i)=>`"${k}"=>$${i+1}`).join(',')})) r`,args.map(([,v])=>v))).rows[0].r;}
     await db.query('release savepoint ui');
     await b.cmd('Fetch.fulfillRequest',{requestId:p.requestId,responseCode:200,responseHeaders:[{name:'Content-Type',value:'application/json'},{name:'Access-Control-Allow-Origin',value:'*'}],body:Buffer.from(JSON.stringify(data)).toString('base64')});
    }catch(e){console.error('Native UI request:',fn,e.message);await db.query('rollback to savepoint ui');await b.cmd('Fetch.fulfillRequest',{requestId:p.requestId,responseCode:400,responseHeaders:[{name:'Content-Type',value:'application/json'},{name:'Access-Control-Allow-Origin',value:'*'}],body:Buffer.from(JSON.stringify({message:e.message})).toString('base64')});}
   });
  });
  await b.cmd('Fetch.enable',{patterns:[{urlPattern:'*/rest/v1/*',requestStage:'Request'}]});
  await b.navigate('/ranked');await b.wait("!!document.querySelector('input[type=email]')");
  await b.fill('input[type=email]',email);await b.fill('input[type=password]',password);await b.click('[data-testid=button-auth-submit]');
  await b.wait("document.querySelector('[data-testid=text-league]')?.textContent==='Novice'");
  if(!await b.evaluate("document.body.innerText.includes('Weekly payouts')&&document.body.innerText.includes('Monday–Sunday')&&document.body.innerText.includes('No username effect.')"))throw Error('Weekly rules missing from mobile UI');
  if(await b.evaluate('document.documentElement.scrollWidth>innerWidth'))throw Error('Ranked mobile overflow');
  fs.writeFileSync('/tmp/beast-ranked-mobile.png',Buffer.from((await b.cmd('Page.captureScreenshot',{format:'png'})).data,'base64'));
  await b.click('[data-testid=button-open-unique]');
  await b.wait("document.querySelector('[data-testid=text-inv-unique]')?.textContent==='0'");
  const card=(await run(()=>db.query("select * from public.cards where owner_id=$1 and discovery_identity like 'ranked-unique:%'",[uid]))).rows[0];
  if(!card||card.rarity!=='mythical'||!card.tertiary_element)throw Error('Unique reward failed to persist');
  if((await run(()=>db.query('select count(*)::int n from public.bf_ranked_effect_ownership where user_id=$1',[uid]))).rows[0].n!==0)throw Error('Unique crate granted a username effect');
  fs.writeFileSync('/tmp/beast-ranked-rewards.png',Buffer.from((await b.cmd('Page.captureScreenshot',{format:'png'})).data,'base64'));
  await b.navigate('/play?ranked=1');await b.wait("document.body?.innerText?.includes('Choose your Ranked match')");
  await b.click('button[style*="width: 100%"]');
  await b.wait("document.querySelector('[data-testid=text-objective]')?.innerText.includes('Mythic +1')");
  if(await b.evaluate('document.documentElement.scrollWidth>innerWidth'))throw Error('Ranked battle mobile overflow');
  fs.writeFileSync('/tmp/beast-ranked-battle.png',Buffer.from((await b.cmd('Page.captureScreenshot',{format:'png'})).data,'base64'));
  console.log('PASS: real sign-in, mobile weekly payout/Sunday rules, Novice/30-win permanent progress, Unique opening persisted triple Mythic with no effect, saved-deck Ranked start, full turn modifiers and no horizontal overflow.');
 }catch(e){
  if(b)console.error('Synthetic UI check:',await b.evaluate("document.querySelector('.page-wrap')?.innerText?.slice(0,1600)").catch(()=>null));
  throw e;
 }finally{
  await Promise.race([serial,sleep(1500)]);b?.close();
  if(db){if(tx)await db.query('rollback').catch(()=>{});await db.end();}
  if(uid){let error;for(let i=0;i<4;i++){const d=await service.auth.admin.deleteUser(uid);error=d.error;if(!error)break;await sleep(500)}if(error)throw error;}
  console.log('Synthetic account removed; all test wins, loot and public discovery changes rolled back.');
 }
}
main().catch(e=>{console.error(e.message);process.exitCode=1});
