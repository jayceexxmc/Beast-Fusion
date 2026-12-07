// Uses current definitions in a rollback-only schema clone. Public catalog
// generators are read-only; no real accounts, matches or inventories change.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../../..');
const {Client}=require(path.join(root,'node_modules/.pnpm',fs.readdirSync(root+'/node_modules/.pnpm').find(n=>n.startsWith('pg@')),'node_modules/pg'));
const schema='arena_bot_test_'+crypto.randomBytes(5).toString('hex');
const leagues=['Rookie','Novice','Pro','Master','Eternal'];
const challenge={ranked:true,biomes:['Water'],rank:'Range',powers:[1,2,3]};
const cards=Array.from({length:12},(_,slot)=>({id:crypto.randomUUID(),slot,name:'Fixture '+slot,
  category:'Animal',rarity:'common',power:5,element:slot%2?'Water':'Earth'}));
const hand=cards.slice(0,2);
async function main(){
 const url=new URL(process.env.SUPABASE_DATABASE_URL);
 for(const key of ['sslmode','sslrootcert','sslcert','sslkey'])url.searchParams.delete(key);
 const db=new Client({connectionString:url.toString(),ssl:{rejectUnauthorized:true,ca:fs.readFileSync('/tmp/supabase-ca.crt','utf8')},statement_timeout:90000});
 await db.connect();
 try{
  await db.query('begin isolation level repeatable read');
  await db.query(`create schema ${schema}`);
  const names=['bf_bot_slot','play_match_turn','bf_offline_arena_bot_plan','bf_online_bot_offline_prepare',
    'bf_arena_bot_league','bf_dealt_count','bf_solo_hand','bf_choose_hand','bf_rank_card_merit','bf_card_matches'];
  const definitions=(await db.query(`select proname,pg_get_functiondef(oid) definition from pg_proc
    where pronamespace='public'::regnamespace and proname=any($1::text[])`,[names])).rows;
  const references=new Set(['matches','bf_matches','bf_rooms','bf_seats','bf_ranked_wins','bf_submissions','bf_turns','bf_solo_offline_sessions']);
  for(const {definition}of definitions)for(const match of definition.matchAll(/\bpublic\.([a-zA-Z0-9_]+)/g))references.add(match[1]);
  const tables=(await db.query(`select relname from pg_class where relnamespace='public'::regnamespace
    and relkind in ('r','p') and relname=any($1::text[])`,[[...references]])).rows;
  for(const {relname}of tables)await db.query(`create table ${schema}."${relname}" as table public."${relname}" with no data`);
  const clone=sql=>sql.replace(/\bpublic\./g,schema+'.').replace(/search_path (?:TO|=) '?public'?,\s*'?pg_temp'?/gi,`search_path TO '${schema}', 'pg_temp'`);
  for(const {definition}of definitions)await db.query(clone(definition));
  const migration=fs.readFileSync(path.join(__dirname,'../supabase/migrations/204_ranked_bot_decisions.sql'),'utf8')
    .replace(/^begin;|^commit;/gm,'');
  await db.query(clone(migration));
  // Applying again must neither double-wrap dispatchers nor reroll snapshots.
  await db.query(clone(migration));
  console.log('PASS migration applies twice against current dispatchers');

  const wins=[0,30,60,90,120],online=[],solo=[];
  for(let i=0;i<leagues.length;i++){
   const uid=crypto.randomUUID(),room=crypto.randomUUID(),mid=crypto.randomUUID(),sid=crypto.randomUUID();
   if(wins[i])await db.query(`insert into ${schema}.bf_ranked_wins(user_id,match_id)
     select $1,gen_random_uuid() from generate_series(1,$2::integer)`,[uid,wins[i]]);
   await db.query(`insert into ${schema}.bf_rooms(id,ranked,mode,difficulty,schedule) values($1,true,'1v1','normal',$2)`,[room,JSON.stringify([challenge])]);
   await db.query(`insert into ${schema}.bf_seats(room_id,seat,user_id,is_bot,deck) values($1,0,$2,false,$3),($1,1,null,true,$3)`,[room,uid,JSON.stringify(hand)]);
   await db.query(`insert into ${schema}.bf_matches(id,room_id,turn,starting_hand_size,scores) values($1,$2,1,5,'{0,0}')`,[mid,room]);
   await db.query(`insert into ${schema}.matches(id,owner_id,ranked,deck_snapshot) values($1,$2,false,'{}')`,[sid,uid]);
   await db.query(`update ${schema}.matches set ranked=true where id=$1`,[sid]);
   assert.equal((await db.query(`select bot_league from ${schema}.bf_matches where id=$1`,[mid])).rows[0].bot_league,leagues[i]);
   assert.equal((await db.query(`select bot_league from ${schema}.matches where id=$1`,[sid])).rows[0].bot_league,leagues[i]);
   online.push(mid);solo.push({mid:sid,uid});
  }
  // Promotion during a match must not change its already-frozen bot policy.
  await db.query(`insert into ${schema}.bf_ranked_wins(user_id,match_id) select $1,gen_random_uuid() from generate_series(1,120)`,[solo[0].uid]);
  await db.query(`update ${schema}.matches set ranked=true where id=$1`,[solo[0].mid]);
  assert.equal((await db.query(`select bot_league from ${schema}.matches where id=$1`,[solo[0].mid])).rows[0].bot_league,'Rookie');
  // Room league follows the highest human, not the host or a bot.
  const mixedRoom=crypto.randomUUID();
  await db.query(`insert into ${schema}.bf_rooms(id,ranked) values($1,true)`,[mixedRoom]);
  await db.query(`insert into ${schema}.bf_seats(room_id,seat,user_id,is_bot) values($1,0,$2,false),($1,1,$3,false)`,[mixedRoom,solo[1].uid,solo[4].uid]);
  assert.equal((await db.query(`insert into ${schema}.bf_matches(id,room_id) values($1,$2) returning bot_league`,[crypto.randomUUID(),mixedRoom])).rows[0].bot_league,'Eternal');
  const casualRoom=crypto.randomUUID();
  await db.query(`insert into ${schema}.bf_rooms(id,ranked) values($1,false)`,[casualRoom]);
  assert.equal((await db.query(`insert into ${schema}.bf_matches(id,room_id) values($1,$2) returning bot_league`,[crypto.randomUUID(),casualRoom])).rows[0].bot_league,null);
  console.log('PASS all league thresholds, highest-human room policy, stable match snapshots and casual exclusion');

  await db.query('select setseed(0.37)');
  const distribution=(await db.query(`select league,count(*) filter(where ${schema}.bf_choose_league_hand($1::jsonb,league,$2::jsonb,5)=1)::integer as best
    from unnest($3::text[]) l(league) cross join generate_series(1,2000) n group by league`,[JSON.stringify(hand),JSON.stringify(challenge),leagues])).rows;
  const expected=[.5,.625,.75,.875,.975];let previous=0;
  for(let i=0;i<leagues.length;i++){
   const rate=distribution.find(x=>x.league===leagues[i]).best/2000;
   assert(Math.abs(rate-expected[i])<.045,`${leagues[i]} best-card rate ${rate}`);
   assert(rate>previous,`${leagues[i]} must improve on previous league`);previous=rate;
  }
  // Rookie choices do not inspect objectives at all; with the same RNG they
  // remain identical even if the challenge is missing or completely changed.
  for(const changed of [{},{...challenge,biomes:['Earth'],powers:[5]}]){
   await db.query('select setseed(.19)');
   const a=(await db.query(`select ${schema}.bf_choose_league_hand($1,'Rookie',$2,5) slot from generate_series(1,80)`,[JSON.stringify(hand),JSON.stringify(challenge)])).rows;
   await db.query('select setseed(.19)');
   const b=(await db.query(`select ${schema}.bf_choose_league_hand($1,'Rookie',$2,5) slot from generate_series(1,80)`,[JSON.stringify(hand),JSON.stringify(changed)])).rows;
   assert.deepEqual(a,b);
  }
  for(const mid of online)assert([0,1].includes((await db.query(`select ${schema}.bf_bot_slot($1,1) slot`,[mid])).rows[0].slot));
  console.log('PASS 10,000 decisions: progressively smarter leagues; Rookie ignores objectives; online dispatcher returns legal dealt slots');

  const {mid,uid}=solo[1],schedule=Array.from({length:6},()=>challenge);
  const snapshot={participants:[{seat:0,is_human:true,deck:cards},{seat:1,is_human:false,deck:cards}]};
  await db.query(`update ${schema}.matches set current_turn=0,turn_log='[]',scores='{0,0}',starting_hand_size=5,mode='1v1',difficulty='normal',schedule=$2,deck_snapshot=$3 where id=$1`,[mid,JSON.stringify(schedule),JSON.stringify(snapshot)]);
  await db.query(`insert into ${schema}.bf_solo_offline_sessions(session_id,match_id,user_id,status) values($1,$2,$3,'active')`,[crypto.randomUUID(),mid,uid]);
  await db.query(`select set_config('request.jwt.claim.sub',$1,true)`,[uid]);
  const plan=(await db.query(`select ${schema}.bf_offline_arena_bot_plan($1) plan`,[mid])).rows[0].plan;
  assert.equal(plan.length,6);assert.equal(new Set(plan.map(turn=>turn[0].card_id)).size,6);
  await db.query('select setseed(-.8)');
  assert.deepEqual((await db.query(`select ${schema}.bf_offline_arena_bot_plan($1) plan`,[mid])).rows[0].plan,plan);
  assert.deepEqual((await db.query(`select deck_snapshot from ${schema}.matches where id=$1`,[mid])).rows[0].deck_snapshot,snapshot);
  for(const name of ['bf_bot_slot','play_match_turn','bf_offline_arena_bot_plan']){
   const defs=(await db.query(`select prosrc from pg_proc where pronamespace=$1::regnamespace and proname=$2`,[schema,name])).rows;
   assert(defs.some(x=>x.prosrc.includes('bf_choose_league_hand')&&x.prosrc.includes('bot_league')),name+' dispatch wiring');
  }
  const handoff=(await db.query(`select prosrc from pg_proc where pronamespace=$1::regnamespace and proname='bf_online_bot_offline_prepare'`,[schema])).rows[0].prosrc;
  assert(handoff.includes('bot_league=om.bot_league'),'handoff retains original online league');
  console.log('PASS six-turn offline legal choices, no repeat cards, immutable decks, cached replay and all dispatcher/handoff wiring');

  // Objective-independence contract: generators may accept only a league (or
  // no arguments), and their dependency chain must not consult match state,
  // objective scorers, schedules or submissions.
  const generators=(await db.query(`select oid,proname,pg_get_function_identity_arguments(oid) args,prosrc
    from pg_proc where pronamespace='public'::regnamespace and proname=any($1::text[])`,
    [['bf_random_arena_bot_deck','bf_arena_bot_card_pool','bf_arena_pool_card']])).rows;
  assert(generators.filter(x=>x.proname==='bf_random_arena_bot_deck').length>=2);
  const seen=new Set(generators.map(fn=>fn.oid));
  for(const fn of generators){
   const body=fn.prosrc.replace(/--[^\n]*/g,'').replace(/\/\*[\s\S]*?\*\//g,'');
   assert(!/\b(schedule|objectives?|bf_choose_hand|bf_rank_card_merit|bf_submissions|bf_turns|bf_matches|matches|bf_rooms)\b/i.test(body),fn.proname+' must not access objective or match state');
   if(fn.proname==='bf_random_arena_bot_deck'||fn.proname==='bf_arena_bot_card_pool')assert(['','p_league text'].includes(fn.args),fn.proname+' objective-free signature');
   // Follow public helper calls too, so moving tailoring into another helper
   // cannot evade the generator guard.
   const calls=[...new Set([...body.matchAll(/\b([a-z_][a-z_0-9]*)\s*\(/gi)].map(m=>m[1]))];
   const dependencies=(await db.query(`select oid,proname,pg_get_function_identity_arguments(oid) args,prosrc
     from pg_proc where pronamespace='public'::regnamespace and proname=any($1::text[])`,[calls])).rows;
   for(const dependency of dependencies)if(!seen.has(dependency.oid)){seen.add(dependency.oid);generators.push(dependency);}
  }
  const factories=(await db.query(`select proname,prosrc from pg_proc where pronamespace='public'::regnamespace
    and proname=any($1::text[])`,[['bf_start','bf_fill','start_match']])).rows;
  for(const fn of factories)assert(!/\bbf_(?:rank_card_merit|choose_hand|choose_league_hand|score\w*)\s*\(/i.test(fn.prosrc.replace(/--[^\n]*/g,'')),fn.proname+' must not score/reroll candidate decks');
  const normalize=deck=>deck.map(c=>Object.fromEntries(['slot','name','power','category','element','secondary_element','tertiary_element','image_path','shared_image_path'].map(k=>[k,c[k]??null])));
  for(const league of [null,...leagues]){
   const query=league?'select public.bf_random_arena_bot_deck($1) deck':'select public.bf_random_arena_bot_deck() deck',params=league?[league]:[];
   await db.query('select setseed(.42)');const a=(await db.query(query,params)).rows[0].deck;
   // Different objective-bearing cloned match state cannot change a random
   // deal. The source/dependency guard above also catches reads of real state.
   await db.query(`update ${schema}.bf_rooms set schedule=$1`,[JSON.stringify([{...challenge,biomes:['Earth'],powers:[5]}])]);
   await db.query('select setseed(.42)');const b=(await db.query(query,params)).rows[0].deck;
   assert.deepEqual(normalize(a),normalize(b),(league||'solo')+' objective-independent seeded deal');
   for(const deck of [a,b]){
    assert.equal(deck.length,12);assert.equal(new Set(deck.map(c=>c.slot)).size,12);
    const powers={};for(const c of deck)powers[c.power]=(powers[c.power]||0)+1;
    assert(Object.values(powers).every(n=>n<=2),'two per Power');
    assert(deck.filter(c=>c.tertiary_element).length<=2,'two triple-element cards');
   }
  }
  console.log('PASS objective-free generator dependency guards and reproducible legal solo/all-league deals');
 }finally{await db.query('rollback').catch(()=>{});await db.end();}
}
main().catch(e=>{console.error('Arena bot policy check failed:',e.code||'',e.message.replace(/postgres(?:ql)?:\/\/\S+/g,'[redacted]'));process.exitCode=1});
