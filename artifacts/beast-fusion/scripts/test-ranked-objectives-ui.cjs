const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {createClient}=require('../node_modules/@supabase/supabase-js');
const {browserTab}=require('./browser-test-tools.cjs');
const root=path.resolve(__dirname,'../../..'),pgDir=fs.readdirSync(root+'/node_modules/.pnpm').find(n=>n.startsWith('pg@'));
const {Client}=require(root+`/node_modules/.pnpm/${pgDir}/node_modules/pg`);
const assert=(v,m)=>{if(!v)throw Error(m)};
async function main(){
 const service=createClient(process.env.VITE_SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false}});
 let uid,db,b;
 const cleanRooms=async()=>{
  await db.query('begin');
  try{
   await db.query('select id from public.bf_rooms where host_id=$1 for update',[uid]);
   for(const t of ['bf_rewards','bf_submissions','bf_turns'])
    await db.query(`delete from public.${t} where match_id in(select m.id from public.bf_matches m join public.bf_rooms r on r.id=m.room_id where r.host_id=$1)`,[uid]);
   await db.query('delete from public.bf_matches where room_id in(select id from public.bf_rooms where host_id=$1)',[uid]);
   await db.query('delete from public.bf_events where room_id in(select id from public.bf_rooms where host_id=$1)',[uid]);
   await db.query('delete from public.bf_rooms where host_id=$1',[uid]);await db.query('commit');
  }catch(e){await db.query('rollback');throw e;}
 };
 try{
  const email=`rankobjectives-${crypto.randomBytes(5).toString('hex')}@example.test`,password=crypto.randomBytes(24).toString('base64url');
  const made=await service.auth.admin.createUser({email,password,email_confirm:true,user_metadata:{username:'RankQA'+crypto.randomBytes(3).toString('hex')}});if(made.error)throw made.error;uid=made.data.user.id;
  const client=createClient(process.env.VITE_SUPABASE_URL,process.env.VITE_SUPABASE_ANON_KEY,{auth:{persistSession:false}});
  const signed=await client.auth.signInWithPassword({email,password});if(signed.error)throw signed.error;
  const url=new URL(process.env.SUPABASE_DATABASE_URL);for(const k of['sslmode','sslrootcert','sslcert','sslkey'])url.searchParams.delete(k);
  db=new Client({connectionString:url.toString(),ssl:{rejectUnauthorized:true,ca:fs.readFileSync('/tmp/supabase-ca.crt','utf8')}});await db.connect();
  const rpc=async(n,args)=>{const r=await client.rpc(n,args);if(r.error)throw r.error;return r.data};
  await rpc('initialize_profile');
  const cards=(await client.from('cards').select('id,copies').eq('owner_id',uid)).data;
  const ids=cards.flatMap(c=>Array(Math.min(c.copies||1,12)).fill(c.id)).slice(0,12);
  assert(ids.length===12,'Missing valid starter deck');await rpc('save_deck',{p_name:'Objective QA',p_card_ids:ids,p_deck_id:null});
  const pages=await(await fetch('http://127.0.0.1:9230/json/list')).json();b=await browserTab(pages.find(p=>p.type==='page').id,9230);
  await b.navigate('/play');await b.evaluate('localStorage.clear();sessionStorage.clear()');await b.cmd('Page.reload',{ignoreCache:true});await b.wait("!!document.querySelector('input[type=email]')");
  await b.fill('input[type=email]',email);await b.fill('input[type=password]',password);await b.click('[data-testid=button-auth-submit]');
  await b.wait("!!document.querySelector('[data-testid=button-start-ranked-solo]')",40000);
  assert(await b.evaluate("document.body.innerText.includes('Play Ranked solo')"),'Ranked solo start is not visible');
  assert(!await b.evaluate("document.body.innerText.includes('Play Casual solo')"),'Casual solo should not be available');
  await b.click('[data-testid=link-online-play]');await b.wait("location.search==='?ranked=1'&&document.body.innerText.includes('Ranked online play')");
  assert(!await b.evaluate("!!document.querySelector('[data-testid^=button-difficulty-]')"),'Online selector not removed');
  await b.click('[data-testid=tab-private]');await b.click('[data-testid=button-submit-private]');
  await b.wait("!!document.querySelector('[data-testid=button-start-with-bots]')",30000);
  assert(await b.evaluate("/ranked/i.test(document.body.innerText)"),'Lobby is not visibly Ranked');
  await b.click('[data-testid=button-start-with-bots]');await b.wait("document.querySelector('[data-testid=text-objective]')?.innerText.includes('Mythic +1')",30000);
  const state=await rpc('bf_online_state');
  assert(state.room.ranked&&state.room.difficulty==='normal'&&state.seats.some(s=>s.is_bot),'Wrong Ranked online/bot state');
  assert(state.room.schedule.some(s=>s.rank==='Range')&&state.room.schedule.some(s=>s.biomes?.length===2),'Online variety missing');
  // Remove only this private synthetic room; no real players can join our unshared code.
  await b.navigate('/profile');await cleanRooms();
  await b.navigate('/play?ranked=1');await b.wait("!!document.querySelector('[data-testid=button-start-ranked-solo]')&&!document.querySelector('[data-testid=button-start-ranked-solo]').disabled",40000);
  await b.click('[data-testid=button-start-ranked-solo]');await b.wait("document.querySelectorAll('[data-testid^=button-hand-]').length===5");
  const matchId=await b.evaluate("new URLSearchParams(location.search).get('match')");
  let numbers=false,dual=false;
  for(let turn=1;turn<=6;turn++){
   await b.wait(`document.querySelector('[data-testid=text-turn]')?.innerText.includes('Turn ${turn}')&&!document.querySelector('[data-testid=reveal-seat-0]')`,30000);
   const label=await b.evaluate("document.querySelector('[data-testid=text-objective]').innerText");
   assert(label.includes('Mythic +1'),'Mythic bonus missing from round');
   numbers||=/Power \d+, \d+, \d+/.test(label);dual||=/Air \+|Water \+|Earth \+/.test(label);
   if(/Power \d+, \d+, \d+/.test(label))fs.writeFileSync('/tmp/beast-ranked-objectives.png',Buffer.from((await b.cmd('Page.captureScreenshot',{format:'png'})).data,'base64'));
   assert(!await b.evaluate('document.documentElement.scrollWidth>innerWidth+1'),'Mobile battle overflow');
   await b.click('[data-testid^=button-hand-]:not(:disabled)');await b.click('[data-testid=button-lock-in]');
  }
  await b.wait("location.pathname==='/results'",40000);
  assert(numbers&&dual,'Six UI turns did not show guaranteed variation');
  const match=(await client.from('matches').select('ranked,difficulty,current_turn,outcome').eq('id',matchId).single()).data;
  assert(match.ranked&&match.difficulty==='normal'&&match.current_turn===6&&match.outcome,'Ranked match did not complete');
  console.log('PASS: real sign-in; explicit Ranked selection; Ranked retained by online link; no difficulty selectors; private Ranked lobby/real server bots; all six solo UI turns display Mythic bonus; three-number and dual-element objectives visible; completed result; mobile width.');
 }catch(e){console.error('UI test failure:',e.message);throw e;}finally{
  if(b){await b.cmd('Page.navigate',{url:'about:blank'}).catch(()=>{});b.close();}
  if(db){if(uid)await cleanRooms();await db.end();}
  if(uid){const d=await service.auth.admin.deleteUser(uid);if(d.error)throw d.error;}
  console.log('Synthetic account and private rooms removed.');
 }
}
main().catch(e=>{console.error(e.message);process.exitCode=1});
