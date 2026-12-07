const fs=require('fs'),path=require('path'),crypto=require('crypto'),assert=require('assert/strict');
const {createClient}=require('../node_modules/@supabase/supabase-js');
const root=path.resolve(__dirname,'../../..');
const {Client}=require(path.resolve(root,'node_modules/.pnpm',fs.readdirSync(root+'/node_modules/.pnpm').find(n=>n.startsWith('pg@')),'node_modules/pg'));
async function main(){
 const admin=createClient(process.env.VITE_SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false}});
 const db=new Client({connectionString:process.env.SUPABASE_DATABASE_URL,ssl:{ca:fs.readFileSync('/tmp/supabase-ca.crt','utf8'),rejectUnauthorized:true}});let uid;
 const q=(s,v)=>db.query(s,v),one=async(s,v)=>(await q(s,v)).rows[0];
 const legalBot=deck=>{
  assert.equal(deck.length,12);assert.equal(new Set(deck.map(c=>c.id)).size,12);
  const powers={};for(const c of deck){powers[c.power]=(powers[c.power]||0)+1;assert(powers[c.power]<=2);assert.equal(c.owner_id,null);assert(!c.tertiary_element);assert(!c.image_path||c.image_path.startsWith('shared:'));assert.deepEqual(c.cosmetics,{})}
 };
 const asUser=async(fn,args=[])=>{
  await q('set local role authenticated');await q("select set_config('request.jwt.claim.sub',$1,true)",[uid]);
  try{return (await one(`select to_jsonb(public.${fn}(${args.map((_,i)=>'$'+(i+1)).join(',')})) value`,args)).value}finally{await q('reset role').catch(()=>{})}
 };
 try{
  await db.connect();await q('begin');
  const cards=[{seat:0,power:0,element:'Earth',secondary_element:'Water',tertiary_element:'Air',category:'Fusion',rarity:'mythical'},{seat:1,power:0,element:'Air',category:'Animal',rarity:'rare'}];
  const goldRule={ranked:true,biome:'Earth',rank:'Highest',category:'Animal'},goldScores=[];
  for(const rarity of ['epic','legendary','mythical'])goldScores.push((await one('select public.bf_score($1,$2) s',[JSON.stringify([{seat:0,power:0,element:'Earth',category:'Animal',rarity}]),JSON.stringify(goldRule)])).s);
  assert.deepEqual(goldScores[1],goldScores[0]);assert.equal(goldScores[2][0],goldScores[1][0]+1);
  console.log('PASS Legendary leaves Power/scoring unchanged and does not receive the Mythic ranked bonus.');
  const rules=[{biome:'Earth',rank:'Highest'},{biome:'Water',rank:'Lowest'},{ranked:true,biome:'Earth',biomes:['Earth','Water'],rank:'Range',powers:[0,4,5],category:'Fusion'},{ranked:true,biome:'Air',biomes:['Air'],rank:'Highest',category:'Animal'}];
  for(const rule of rules){
   const base=(await one('select public.bf_score($1,$2) p',[JSON.stringify(cards),JSON.stringify(rule)])).p;
   for(let turn=1;turn<=6;turn++){
    const p=(await one('select public.bf_score_turn($1,$2,$3) p',[JSON.stringify(cards),JSON.stringify({...rule,point_multiplier:999}),turn])).p;
    assert.deepEqual(p,base.map(n=>n*(turn===6?2:1)));
   }
  }
  assert.deepEqual((await one('select public.bf_score_turn($1,$2,6) p',[JSON.stringify(cards),JSON.stringify(rules[2])])).p,[10,2]);
  console.log('PASS turns 1–5 unchanged; turn 6 doubles every objective, dual elements, range/Highest/Lowest and ties, Mythic/category points; injected multiplier ignored.');
  const variety=new Set();
  for(let n=0;n<10;n++){const deck=(await one('select public.bf_random_arena_bot_deck() d')).d;legalBot(deck);for(const c of deck)variety.add(c.id)}
  assert(variety.size>12);console.log('PASS independent legal catalog bot deck variety, unique cards, no private art/cosmetics, two-per-Power caps.');
  const email=`final-turn-${crypto.randomBytes(7).toString('hex')}@example.test`;
  const user=await admin.auth.admin.createUser({email,password:crypto.randomBytes(24).toString('base64url'),email_confirm:true,user_metadata:{username:'FinalTurnQA'+crypto.randomBytes(3).toString('hex')}});if(user.error)throw user.error;uid=user.data.user.id;
  await asUser('initialize_profile');
  await q("with numbered as(select id,row_number() over(order by id)-1 n from public.cards where owner_id=$1) update public.cards c set power=(n.n%6)::integer from numbered n where c.id=n.id",[uid]);
  const ids=(await q('select id from public.cards where owner_id=$1 order by id limit 12',[uid])).rows.map(r=>r.id);
  const deck=await asUser('save_deck',['Final-turn QA',ids]);
  for(const ranked of [false,true])for(const mode of ['1v1','2v2','battle-royale']){
   const m=await asUser(ranked?'bf_ranked_start':'start_match',[mode,'normal',deck.id]);
   const participants=m.deck_snapshot.participants,log=[];
   for(const p of participants.filter(p=>!p.is_human)){legalBot(p.deck);assert(p.deck.some(c=>!ids.includes(c.id)))}
   for(let t=0;t<5;t++)log.push({turn:t+1,point_multiplier:1,choices:participants.map(p=>({seat:p.seat,card_id:p.deck[t].id})),points:participants.map(()=>0),scores:participants.map(()=>0)});
   await q("update public.matches set current_turn=5,turn_log=$2 where id=$1",[m.id,JSON.stringify(log)]);
   await q("insert into public.bf_completion_card_drops(user_id,source,source_id,roll,status) values($1,'solo',$2,99,'miss')",[uid,m.id]);
   const id=participants[0].deck[5].id;
   const r=await asUser('play_match_turn',[m.id,id,null,6]);
   const played=r.choices.map(c=>({...participants[c.seat].deck.find(x=>x.id===c.card_id),seat:c.seat}));
   const expected=(await one('select public.bf_score($1,$2) p',[JSON.stringify(played),JSON.stringify(m.schedule[5])])).p.map(n=>n*2);
   assert.deepEqual(r.points,expected);assert.deepEqual(r.scores,expected);assert.equal(r.point_multiplier,2);
   assert.deepEqual(await asUser('play_match_turn',[m.id,id,null,6]),r);
   await asUser('finish_match',[m.id]);
   const wallet=(await one('select balance from public.bf_wallets where user_id=$1',[uid])).balance;
   await asUser('finish_match',[m.id]);assert.equal((await one('select balance from public.bf_wallets where user_id=$1',[uid])).balance,wallet);
   console.log(`PASS ${ranked?'ranked':'casual'} solo ${mode}: real sixth-turn scoring, score totals, repeat-turn and reward idempotence.`);
  }
  for(const ranked of [false,true])for(const mode of ['1v1','2v2','battle-royale']){
   const schedule=(await one(`select public.${ranked?'bf_ranked_schedule':'bf_random_schedule'}() s`)).s;
   const room=await one("insert into public.bf_rooms(kind,mode,host_id,difficulty,wait_seconds,turn_seconds,grace_seconds,schedule,fill_at,ranked) values('private',$1,$2,'normal',180,120,180,$3,clock_timestamp()+interval '1 hour',$4) returning id",[mode,uid,JSON.stringify(schedule),ranked]);
   const snapshot=(await one('select public.bf_deck($1,$2) d',[uid,deck.id])).d;
   await q("insert into public.bf_seats(room_id,seat,user_id,username,is_bot,team,deck_id,deck) values($1,0,$2,'Final turn QA',false,0,$3,$4)",[room.id,uid,deck.id,JSON.stringify(snapshot)]);
   await q('select public.bf_fill($1)',[room.id]);await q('select public.bf_start($1)',[room.id]);
   const m=await one('select id from public.bf_matches where room_id=$1',[room.id]);
   await q("insert into public.bf_completion_card_drops(user_id,source,source_id,roll,status) values($1,'online',$2,99,'miss')",[uid,m.id]);
   await q('update public.bf_matches set turn=6 where id=$1',[m.id]);
   const seats=(await q('select seat,deck from public.bf_seats where room_id=$1 order by seat',[room.id])).rows;
   for(const s of seats.filter(s=>s.seat!==0)){legalBot(s.deck);assert(s.deck.some(c=>!ids.includes(c.id)))}
   for(const s of seats)for(let turn=1;turn<=6;turn++)await q('insert into public.bf_submissions(match_id,turn,seat,slot,automatic) values($1,$2,$3,$4,$5)',[m.id,turn,s.seat,turn-1,s.seat!==0]);
   await q('select public.bf_resolve($1)',[m.id]);
   const state=await one('select last_reveal,scores from public.bf_matches where id=$1',[m.id]);
   const r=state.last_reveal,base=(await one('select public.bf_score($1,$2) p',[JSON.stringify(r.cards),JSON.stringify(r.challenge)])).p;
   assert.deepEqual(r.points,base.map(n=>n*2));assert.deepEqual(state.scores,r.points);assert.equal(r.point_multiplier,2);
   await q('select public.bf_resolve($1)',[m.id]);assert.equal((await one('select count(*)::integer n from public.bf_turns where match_id=$1',[m.id])).n,1);
   assert.equal((await one('select count(*)::integer n from public.bf_rewards where match_id=$1',[m.id])).n,1);
   console.log(`PASS ${ranked?'ranked':'casual'} online ${mode}: authoritative final reveal and totals doubled once; bots and single human reward preserved.`);
  }
 }finally{
  await q('rollback').catch(()=>{});
  if(uid)await admin.auth.admin.deleteUser(uid);
  await db.end();
 }
}
main().catch(e=>{console.error(e.stack||e);process.exitCode=1});
