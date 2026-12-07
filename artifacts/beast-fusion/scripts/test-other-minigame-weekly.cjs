// Full transactional SQL regression. If migration 094 is not installed, test it
// inside this transaction first. Every fixture and schema change is rolled back.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../../..');
const {Client}=require(path.resolve(root,'node_modules/.pnpm',fs.readdirSync(root+'/node_modules/.pnpm').find(n=>n.startsWith('pg@')),'node_modules/pg'));
async function main(){
 const db=new Client({connectionString:process.env.SUPABASE_DATABASE_URL,ssl:{ca:fs.readFileSync('/tmp/supabase-ca.crt','utf8'),rejectUnauthorized:true},connectionTimeoutMillis:15000,query_timeout:90000});
 const q=(s,v)=>db.query(s,v),one=async(s,v)=>(await q(s,v)).rows[0];
 const asUser=async(uid,fn,args=[])=>{
  await q('set local role authenticated');await q("select set_config('request.jwt.claim.sub',$1,true)",[uid]);
  try{return (await one(`select to_jsonb(public.${fn}(${args.map((_,i)=>'$'+(i+1)).join(',')})) value`,args)).value}
  finally{await q('reset role').catch(()=>{})}
 };
 const denied=async(fn,re)=>{
  await q('savepoint denied_action');let error;
  try{await fn()}catch(e){error=e}finally{await q('rollback to savepoint denied_action')}
  assert(error,'Expected denied action');assert.match(error.message,re);
 };
 try{
  await db.connect();await q('begin');
  if(!(await one("select to_regclass('public.bf_minigame_weekly_entries') t")).t){
   const sql=fs.readFileSync(path.resolve(__dirname,'../supabase/migrations/094_other_minigame_weekly_leaderboards.sql'),'utf8').replace(/^begin;\s*/i,'').replace(/commit;\s*$/i,'');
   await q(sql);
   console.log('Migration 094 loaded inside rollback-only test transaction.');
  }
  const d=await one("select public.bf_ranked_week_start(clock_timestamp()) current_week,(least((select min(week_start) from public.bf_minigame_weeks),(select min(week_start) from public.bf_youknow_weeks),public.bf_ranked_week_start(clock_timestamp()))-7)::text fixture_week");
  const week=d.fixture_week,games=['blackjack','chess','checkers','beastdoku'],ids=[];
  await q('update public.bf_minigame_weekly_config set first_week=$1',[week]);
  await q('update public.bf_youknow_weekly_config set first_week=$1',[week]);
  // Settle any unrelated due periods within this rollback-only transaction first.
  await q('select public.bf_minigame_weekly_settle()');
  for(let i=0;i<101;i++){
   const id=crypto.randomUUID();ids.push(id);
   await q("insert into auth.users(id,email,raw_user_meta_data) values($1,$2,'{}')",[id,`minigame-weekly-${id}@example.test`]);
   await q('update public.profiles set username=$2 where id=$1',[id,'MiniWeekQA'+i+crypto.randomBytes(3).toString('hex')]);
   await q('insert into public.bf_wallets(user_id,balance) values($1,100) on conflict(user_id) do update set balance=100',[id]);
   for(const game of games)await q("insert into public.bf_minigame_records(user_id,game,mode,match_id,outcome,completed_at) values($1,$2,$3,$4,'win',$5::date+interval '12 hours'+$6*interval '1 second')",
    [id,game,game==='blackjack'?'dealer':game==='beastdoku'?(i%2?'normal':'easy'):['easy','normal','hard'][i%3],crypto.randomUUID(),week,i]);
  }
  const u=ids[0];
  for(const game of games)await q("insert into public.bf_minigame_records(user_id,game,mode,match_id,outcome,completed_at) values($1,$2,'normal',$3,'win',$4::date+interval '18 hours')",[u,game,crypto.randomUUID(),week]);
  // Large wallets and coin receipts cannot boost a win-count leaderboard.
  await q("insert into public.bf_coin_events(user_id,event_key,kind,amount,details) values($1,$2,'admin',999999,'{\"game\":\"chess\",\"outcome\":\"win\"}')",[ids[100],'qa-weekly-coins:'+crypto.randomUUID()]);
  for(const game of games){
   for(const outcome of ['loss','draw'])await q("insert into public.bf_minigame_records(user_id,game,mode,match_id,outcome,completed_at) values($1,$2,'normal',$3,$4,$5::date)",[u,game,crypto.randomUUID(),outcome,week]);
   const r=await one('select * from public.bf_minigame_records where user_id=$1 and game=$2 and outcome=$3 order by completed_at limit 1',[u,game,'win']);
   await q('insert into public.bf_minigame_records(user_id,game,mode,match_id,outcome,completed_at) values($1,$2,$3,$4,$5,$6) on conflict do nothing',[r.user_id,r.game,r.mode,r.match_id,r.outcome,r.completed_at]);
   assert.equal((await one('select wins from public.bf_minigame_weekly_entries where game=$1 and week_start=$2 and user_id=$3',[game,week,u])).wins,2);
  }
  await q("insert into public.bf_minigame_records(user_id,game,mode,match_id,outcome,completed_at) values($1,'blackjack','dealer',$2,'win',(($3::date+7)::timestamp at time zone 'UTC')-interval '1 second')",[u,crypto.randomUUID(),week]);
  await q("insert into public.bf_minigame_records(user_id,game,mode,match_id,outcome,completed_at) values($1,'blackjack','dealer',$2,'win',($3::date+7)::timestamp at time zone 'UTC')",[u,crypto.randomUUID(),week]);
  assert.equal((await one("select wins from public.bf_minigame_weekly_entries where game='blackjack' and week_start=$1 and user_id=$2",[week,u])).wins,3);
  assert.equal((await one("select wins from public.bf_minigame_weekly_entries where game='blackjack' and week_start=$1::date+7 and user_id=$2",[week,u])).wins,1);
  const settled=(await one('select public.bf_minigame_weekly_settle() n')).n;
  assert.equal(settled,400);assert.equal((await one('select public.bf_minigame_weekly_settle() n')).n,0);
  const prizes=(await q('select * from public.bf_minigame_weekly_prizes where week_start=$1 order by game,position',[week])).rows;
  assert.equal(prizes.length,400);
  for(const game of games){
   const a=prizes.filter(p=>p.game===game);assert.equal(a.length,100);
   assert.equal(a.reduce((s,p)=>s+p.coins,0),1055000);assert.equal(a.reduce((s,p)=>s+p.mythics,0),120);
   for(let i=0;i<100;i++){assert.equal(a[i].coins,i<10?20000-i*1000:10000);assert.equal(a[i].mythics,i<10?3:1);assert.equal(a[i].user_id,ids[i])}
   const s=await asUser(ids[100],'bf_minigame_weekly_state',[game,week]);
   assert.equal(s.game,game);assert.equal(s.leaderboard.length,100);assert.equal(s.own.position,101);assert.equal(s.own.prize,null);assert.equal(s.settled,true);
   const mine=await asUser(u,'bf_minigame_weekly_state',[game,week]);
   assert.equal(mine.own.position,1);assert.deepEqual(mine.own.reward,{coins:20000,mythics:3});assert.equal(mine.own.prize.claimed,false);
  }
  assert.equal((await one('select count(*)::integer n from public.bf_inbox_recipients where user_id=$1 and message_id=any($2::uuid[])',[u,prizes.map(p=>p.message_id)])).n,4);
  const pool=(await one('select count(*)::integer n from public.bf_youknow_mythic_pool($1)',[u])).n;
  assert(pool>0,'An eligible Mythic catalog animal is required for the claim regression');
  let balance=100;
  for(const p of prizes.filter(p=>p.user_id===u)){
   const c=await asUser(u,'bf_inbox_claim',[p.message_id]);
   assert.equal(c.mythic_cards.length,3);assert(c.mythic_cards.every(c=>c.rarity==='mythical'&&c.category==='Animal'));
   balance+=20000;assert.equal(Number((await one('select balance from public.bf_wallets where user_id=$1',[u])).balance),balance);
   for(const card of c.mythic_cards){const a=await one('select power,element from public.bf_animal_catalog where id=$1',[card.source_catalog_id]);assert.equal(card.power,a.power);assert.equal(card.element,a.element)}
   const repeated=await asUser(u,'bf_inbox_claim',[p.message_id]);assert.equal(repeated.already_applied,true);assert.deepEqual(repeated.mythic_cards,c.mythic_cards);
   assert.equal(Number((await one('select balance from public.bf_wallets where user_id=$1',[u])).balance),balance);
  }
  assert.equal(balance,80100,'A player can independently claim the first-place payout on all four boards');
  const unauthorized=prizes.find(p=>p.user_id===ids[1]);
  await denied(()=>asUser(u,'bf_inbox_claim',[unauthorized.message_id]),/Message not found/);
  await denied(()=>asUser(u,'bf_minigame_weekly_settle'),/permission denied/);
  await denied(()=>asUser(u,'bf_minigame_weekly_grant',[u,prizes[0].message_id]),/permission denied/);
  await denied(()=>asUser(u,'bf_minigame_weekly_state',['war',week]),/Invalid minigame leaderboard/);
  await denied(()=>asUser(u,'bf_minigame_weekly_state',['chess','2099-01-05']),/Invalid leaderboard week/);
  await denied(async()=>{await q('set local role authenticated');await q("select set_config('request.jwt.claim.sub',$1,true)",[u]);await q('update public.bf_minigame_weekly_entries set wins=999999 where user_id=$1',[u])},/permission denied/);
  await q('reset role');await q('set local role authenticated');await q("select set_config('request.jwt.claim.sub',$1,true)",[u]);
  assert.equal((await one('select count(*)::integer n from public.bf_minigame_weekly_prizes where week_start=$1',[week])).n,4);
  await q('reset role');
  // A missing pool leaves both coins and the protected entitlement untouched.
  const pending=prizes.find(p=>p.user_id===ids[2]),before=(await one('select balance from public.bf_wallets where user_id=$1',[pending.user_id])).balance;
  const poolDef=(await one("select pg_get_functiondef('public.bf_youknow_mythic_pool(uuid)'::regprocedure) d")).d;
  await q("create or replace function public.bf_youknow_mythic_pool(p_user uuid) returns setof public.bf_crate_animal_pool language sql stable security definer set search_path=public,pg_temp as $$select * from public.bf_crate_animal_pool where false$$");
  await denied(()=>asUser(pending.user_id,'bf_inbox_claim',[pending.message_id]),/No eligible Mythic/);
  assert.equal((await one('select balance from public.bf_wallets where user_id=$1',[pending.user_id])).balance,before);
  assert.equal((await one('select claimed_at from public.bf_inbox_recipients where message_id=$1',[pending.message_id])).claimed_at,null);
  await q(poolDef);
  // Preserve the original YouKnow prize/claim path.
  await q("insert into public.bf_coin_events(user_id,event_key,kind,amount,details,created_at) values($1,$2,'minigame',50,'{\"game\":\"youknow\",\"outcome\":\"win\"}',$3::date+interval '12 hours')",[u,'mini-result:'+crypto.randomUUID(),week]);
  await q('select public.bf_youknow_weekly_settle()');
  const yk=await one('select * from public.bf_youknow_weekly_prizes where week_start=$1 and user_id=$2',[week,u]);
  assert(yk);const ykClaim=await asUser(u,'bf_inbox_claim',[yk.message_id]);assert.equal(ykClaim.mythic_cards.length,3);
  assert.equal(Number((await one('select balance from public.bf_wallets where user_id=$1',[u])).balance),100100);
  // Exercise the real completion-table triggers, not only result-ledger inserts.
  const sourceUser=ids[100];
  for(const game of ['chess','checkers']){
   const table=game==='chess'?'bf_chess_games':'bf_checkers_games';
   const pos={outcome:'playing',board:Array(64).fill(null),fen:'8/8/8/8/8/8/5k2/7K w - - 0 1',moves:[],turn:game==='chess'?'w':'r'};
   let number=0;
   for(const outcome of ['win','loss','draw','resigned']){
    const id=crypto.randomUUID();
    await q(`insert into public.${table}(id,user_id,request_id,number,difficulty,color,position) values($1,$2,$3,$4,'normal',$5,$6)`,[id,sourceUser,crypto.randomUUID(),++number,game==='chess'?'w':'r',JSON.stringify(pos)]);
    await q(`update public.${table} set position=jsonb_set(position,'{outcome}',to_jsonb($2::text)),finished_at=clock_timestamp(),receipt='{"xp":0,"coins":0}' where id=$1`,[id,outcome]);
    await q(`update public.${table} set finished_at=finished_at where id=$1`,[id]);
   }
   assert.equal((await one('select wins from public.bf_minigame_weekly_entries where game=$1 and week_start=$2 and user_id=$3',[game,d.current_week,sourceUser])).wins,1);
   assert.equal((await one('select count(*)::integer n from public.bf_minigame_records where user_id=$1 and game=$2 and completed_at>=$3::date',[sourceUser,game,d.current_week])).n,3,'One win, one loss and one draw recorded; resignations and repeat completion excluded');
  }
  const solution=Array.from({length:81},(_,i)=>(Math.floor(i/9)*3+Math.floor(Math.floor(i/9)/3)+i%9)%9+1);
  for(let i=0;i<3;i++){
   const id=crypto.randomUUID();
   await q("insert into public.bf_beastdoku_puzzles(id,user_id,request_id,number,difficulty,givens,solution,board) values($1,$2,$3,$4,$5,$6,$7,$6)",[id,sourceUser,crypto.randomUUID(),i+1,i===0?'easy':'normal',Array(81).fill(0),solution]);
   if(i===1)await q('update public.bf_beastdoku_puzzles set abandoned_at=clock_timestamp() where id=$1',[id]);
   else{
    await q("update public.bf_beastdoku_puzzles set board=solution,completed_at=clock_timestamp(),receipt='{\"xp\":0,\"coins\":0}' where id=$1",[id]);
    await q('update public.bf_beastdoku_puzzles set completed_at=completed_at where id=$1',[id]);
   }
  }
  assert.equal((await one("select wins from public.bf_minigame_weekly_entries where game='beastdoku' and week_start=$1 and user_id=$2",[d.current_week,sourceUser])).wins,2);
  console.log('PASS: four separate 101-player boards; real Chess/Checkers/Beastdoku completion hooks; win-only tracking across difficulties; no wallet influence; duplicate result protection; UTC rollover and deterministic ties; all 400 protected top-100 payouts; multiple-board claims; exact-once settlement/claims; RLS/ownership; catalog Power preservation; atomic empty-pool retention; original YouKnow claim regression.');
 }finally{await q('rollback').catch(()=>{});await db.end()}
}
main().catch(e=>{console.error(e.stack||e);process.exitCode=1});
