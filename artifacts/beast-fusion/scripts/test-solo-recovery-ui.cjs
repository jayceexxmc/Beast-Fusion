const fs=require('node:fs'),crypto=require('node:crypto'),path=require('node:path');
const {createClient}=require('../node_modules/@supabase/supabase-js');
const {browserTab,sleep}=require('./browser-test-tools.cjs');
const root=path.resolve(__dirname,'../../..'),pgDir=fs.readdirSync(root+'/node_modules/.pnpm').find(n=>n.startsWith('pg@'));
const {Client}=require(root+`/node_modules/.pnpm/${pgDir}/node_modules/pg`);
const assert=(ok,msg)=>{if(!ok)throw Error(msg)};
async function main(){
 const service=createClient(process.env.VITE_SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false}});
 let uid,db,b;
 try{
  const email='recovery-'+crypto.randomBytes(5).toString('hex')+'@example.test',password=crypto.randomBytes(24).toString('base64url');
  const made=await service.auth.admin.createUser({email,password,email_confirm:true,user_metadata:{username:'Recovery'+crypto.randomBytes(3).toString('hex')}});if(made.error)throw made.error;uid=made.data.user.id;
  const client=createClient(process.env.VITE_SUPABASE_URL,process.env.VITE_SUPABASE_ANON_KEY,{auth:{persistSession:false}});
  const login=await client.auth.signInWithPassword({email,password});if(login.error)throw login.error;
  const rpc=async(name,args)=>{const r=await client.rpc(name,args);if(r.error)throw r.error;return r.data};
  await rpc('initialize_profile');
  const cards=await client.from('cards').select('id,copies').eq('owner_id',uid);if(cards.error)throw cards.error;
  const ids=cards.data.flatMap(c=>Array(Math.min(c.copies||1,12)).fill(c.id)).slice(0,12);assert(ids.length===12,'No valid starter deck');
  const deck=await rpc('save_deck',{p_name:'Recovery Browser QA',p_card_ids:ids,p_deck_id:null});
  const first=await rpc('start_match',{p_mode:'1v1',p_difficulty:'normal',p_deck_id:deck.id});
  const pages=await(await fetch('http://127.0.0.1:9230/json/list')).json();b=await browserTab(pages.find(p=>p.type==='page').id,9230);
  await b.navigate('/play');await b.wait("!!document.querySelector('input[type=email]')");
  await b.fill('input[type=email]',email);await b.fill('input[type=password]',password);await b.click('[data-testid=button-auth-submit]');
  await b.wait("!!document.querySelector('[data-testid=panel-active-solo]')",40000);
  await b.click('[data-testid=button-resume-solo]');await b.wait("document.querySelectorAll('[data-testid^=button-hand-]').length===5");
  await b.click('[data-testid=button-hand-0]');await b.click('[data-testid=button-lock-in]');
  await b.wait("!!document.querySelector('[data-testid=reveal-seat-0]')");
  await b.click('[data-testid=link-leave-match]');await b.wait("!!document.querySelector('[data-testid=link-last-solo-result]')&&!document.querySelector('[data-testid=panel-active-solo]')",30000);
  const row=async(id)=>(await client.from('matches').select('*').eq('id',id).single()).data;
  const finished=await row(first.id);assert(finished.status==='completed'&&finished.turn_log.length===6&&finished.outcome,'Leaving during reveal did not finish');
   await b.click('[data-testid=button-start-ranked-solo]');await b.wait("!!document.querySelector('[data-testid=solo-arena]')");
  const second=await b.evaluate("new URLSearchParams(location.search).get('match')");
  await b.evaluate('history.back()');await b.wait("!!document.querySelector('[data-testid=panel-active-solo]')");
  // Unmount recovery UI first: only the background server worker can finish this.
  await b.navigate('/profile');await b.wait("!document.querySelector('[data-testid=panel-active-solo]')");
  const url=new URL(process.env.SUPABASE_DATABASE_URL);for(const k of['sslmode','sslrootcert','sslcert','sslkey'])url.searchParams.delete(k);
  db=new Client({connectionString:url.toString(),ssl:{rejectUnauthorized:true,ca:fs.readFileSync('/tmp/supabase-ca.crt','utf8')}});await db.connect();
  await db.query("update public.matches set last_action_at=clock_timestamp()-interval '91 seconds' where id=$1 and owner_id=$2",[second,uid]);
  let recovered;
  for(let i=0;i<30;i++){recovered=await row(second);if(recovered?.outcome)break;await sleep(500)}
  assert(recovered?.status==='completed'&&recovered.outcome&&recovered.xp_awarded>0,'Background worker did not finish browser-back match');
  const stats=(await client.from('profiles').select('total_xp,matches_played').eq('id',uid).single()).data;
  await rpc('finish_match',{p_match_id:second});await rpc('bf_solo_recover',{p_match_id:second,p_complete:true});
  const again=(await client.from('profiles').select('total_xp,matches_played').eq('id',uid).single()).data;
  assert(stats.total_xp===again.total_xp&&stats.matches_played===again.matches_played,'Recovery duplicated XP/statistics');
  await b.navigate('/play');await b.wait("!!document.querySelector('[data-testid=link-last-solo-result]')&&!document.querySelector('[data-testid=panel-active-solo]')");
   await b.click('[data-testid=button-start-ranked-solo]');await b.wait("document.querySelectorAll('[data-testid^=button-hand-]').length===5");
  await b.click('[data-testid=button-hand-0]');await b.click('[data-testid=button-lock-in]');
  await b.wait("document.querySelector('[data-testid=text-turn]')?.textContent.includes('Turn 2')",30000);
  await b.cmd('Page.reload',{ignoreCache:true});await b.wait("document.querySelector('[data-testid=text-turn]')?.textContent.includes('Turn 2')&&document.querySelectorAll('[data-testid^=button-hand-]').length===5",40000);
  await b.click('[data-testid=link-leave-match]');await b.wait("!!document.querySelector('[data-testid=link-last-solo-result]')");
  if(await b.evaluate('document.documentElement.scrollWidth>innerWidth+1'))throw Error('Recovery menu overflows mobile');
  fs.writeFileSync('/tmp/beast-solo-recovery.png',Buffer.from((await b.cmd('Page.captureScreenshot',{format:'png'})).data,'base64'));
  console.log('PASS: real sign-in; resume; five-card hand; leave during reveal; browser Back; server worker inactivity completion; results; new match start; refresh restores Turn 2; duplicate XP/statistics prevention; mobile recovery menu.');
 }finally{b?.close();if(db)await db.end();if(uid){const deleted=await service.auth.admin.deleteUser(uid);if(deleted.error)throw deleted.error;}console.log('Synthetic account and its matches removed.')}
}
main().catch(e=>{console.error(e.message);process.exitCode=1});
