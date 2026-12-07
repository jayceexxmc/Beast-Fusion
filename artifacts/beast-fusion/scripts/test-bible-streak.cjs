const fs=require('fs'),path=require('path'),crypto=require('crypto'),assert=require('assert/strict');
const root=path.resolve(__dirname,'../../..');
const {Client}=require(path.resolve(root,'node_modules/.pnpm',fs.readdirSync(root+'/node_modules/.pnpm').find(n=>n.startsWith('pg@')),'node_modules/pg'));
async function main(){
 const db=new Client({connectionString:process.env.SUPABASE_DATABASE_URL,ssl:{ca:fs.readFileSync('/tmp/supabase-ca.crt','utf8'),rejectUnauthorized:true}});
 const q=(s,v)=>db.query(s,v),one=async(s,v)=>(await q(s,v)).rows[0];
 const create=async(previous,missed=false)=>{
  const uid=crypto.randomUUID();
  await q("insert into auth.users(id,aud,role,email,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) values($1,'authenticated','authenticated',$2,now(),'{}','{}')",[uid,'bible-streak-'+uid+'@example.test']);
  await q('select public.bf_bible_state($1,$2)',[uid,crypto.randomUUID()]);
  await q("update public.bf_bible_progress set daily_seconds=60,seconds=600,successful_claims=5,streak_day=$2,streak_last_claim=case when $2=0 then null else (clock_timestamp() at time zone 'UTC')::date-$3::integer end where user_id=$1",[uid,previous,missed?2:1]);
  return uid;
 };
 const claim=async(uid,req)=>(await one('select public.bf_bible_streak_claim($1,$2) r',[uid,req])).r;
 const rejected=async(fn,pattern)=>{await q('savepoint reject');await assert.rejects(fn,pattern);await q('rollback to savepoint reject');await q('release savepoint reject')};
 try{
  await db.connect();await q('begin');
  for(let day=1;day<=7;day++){
   const uid=await create(day-1),req=crypto.randomUUID(),r=await claim(uid,req);
   assert.equal(r.day,day);assert.equal(r.coins,day*100);assert.equal(r.variant_tokens,day===7?1:0);
   assert.deepEqual(await claim(uid,req),r);
   await rejected(()=>claim(uid,crypto.randomUUID()),/already claimed/);
   const p=await one('select seconds,successful_claims,sealed_crates,streak_day from public.bf_bible_progress where user_id=$1',[uid]);assert.equal(Number(p.seconds),600);assert.equal(p.successful_claims,5);assert.equal(p.sealed_crates,0);assert.equal(p.streak_day,day);
   assert.equal((await one("select sum(amount)::int n from public.bf_coin_events where user_id=$1 and kind='bible'",[uid])).n,day*100);
   assert.equal((await one('select coalesce((select variant_tokens from public.bf_ranked_inventory where user_id=$1),0) n',[uid])).n,day===7?1:0);
  }
  const missed=await create(4,true);assert.equal((await claim(missed,crypto.randomUUID())).day,1);
  const cycle=await create(7);assert.equal((await claim(cycle,crypto.randomUUID())).day,1);
  const uid=await create(0),sid=crypto.randomUUID();
  await q('update public.bf_bible_progress set daily_seconds=0,seconds=0 where user_id=$1',[uid]);
  await rejected(()=>claim(uid,crypto.randomUUID()),/one eligible minute/);
  await q("select public.bf_bible_loaded($1,$2,'GEN',1)",[uid,sid]);
  await q('select public.bf_bible_heartbeat($1,$2,true,true,true)',[uid,sid]);
  for(let i=0;i<4;i++){
   await q("update public.bf_bible_progress set last_heartbeat_at=clock_timestamp()-interval '15.05 seconds' where user_id=$1",[uid]);
   await q('select public.bf_bible_heartbeat($1,$2,true,true,true)',[uid,sid]);
  }
  let s=(await one('select public.bf_bible_state($1,$2) s',[uid,sid])).s;assert.equal(s.daily_streak.seconds,60);assert(s.daily_streak.eligible);
  const other=crypto.randomUUID();await q("select public.bf_bible_loaded($1,$2,'GEN',1)",[uid,other]);
  s=(await one('select public.bf_bible_heartbeat($1,$2,true,true,true) s',[uid,other])).s;assert(s.active_elsewhere);
  await q("update public.bf_bible_progress set daily_seconds=10,seconds=600,last_heartbeat_at=clock_timestamp()-interval '40 seconds',lease_until=clock_timestamp()+interval '40 seconds',was_active=true where user_id=$1",[uid]);
  s=(await one('select public.bf_bible_heartbeat($1,$2,true,true,true) s',[uid,sid])).s;assert.equal(s.daily_streak.seconds,10);assert.equal(s.seconds,600);
  await q("update public.bf_bible_progress set daily_seconds=59,last_heartbeat_at=clock_timestamp()-interval '2 seconds',was_active=true where user_id=$1",[uid]);
  s=(await one('select public.bf_bible_heartbeat($1,$2,true,true,true) s',[uid,sid])).s;assert.equal(s.daily_streak.seconds,60);assert.equal(s.seconds,600);
  await q("update public.bf_bible_progress set daily_date=daily_date-1,daily_seconds=60,last_heartbeat_at=clock_timestamp()-interval '1 second',was_active=true where user_id=$1",[uid]);
  s=(await one('select public.bf_bible_heartbeat($1,$2,true,true,true) s',[uid,sid])).s;assert(s.daily_streak.seconds<5);assert(!s.daily_streak.eligible);
  await rejected(()=>claim(uid,crypto.randomUUID()),/one eligible minute/);
  await q("update public.bf_bible_progress set daily_seconds=0,last_heartbeat_at=clock_timestamp()-interval '15 seconds',was_active=true where user_id=$1",[uid]);
  s=(await one('select public.bf_bible_heartbeat($1,$2,false,true,true) s',[uid,sid])).s;assert.equal(s.daily_streak.seconds,0);
  assert.equal(Number((await one("select least(15,extract(epoch from(t-(t::date::timestamp at time zone 'UTC')))) n from (select '2026-10-14 00:00:02+00'::timestamptz t) x")).n),2);
  const privileges=await one("select has_function_privilege('authenticated','public.bf_bible_streak_claim(uuid,uuid)','execute') f,has_table_privilege('authenticated','public.bf_bible_streak_claims','select') t,has_function_privilege('anon','public.bf_bible_streak_claim(uuid,uuid)','execute') a");assert(!privileges.f&&!privileges.t&&!privileges.a);
  console.log('PASS all seven exact coin amounts, day-7 token exactly once, retry protection, missed-day/cycle reset, true heartbeat eligibility, no offline/hidden/concurrent acceleration, UTC rollover, independent ten-minute cap and restrictive permissions.');
 }finally{await q('rollback').catch(()=>{});await db.end()}
}
main().catch(e=>{console.error(e.stack||e);process.exitCode=1});
