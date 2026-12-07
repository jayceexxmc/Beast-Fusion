const fs=require('fs'),path=require('path'),crypto=require('crypto'),assert=require('assert/strict');
const root=path.resolve(__dirname,'../../..');
const {Client}=require(path.resolve(root,'node_modules/.pnpm',fs.readdirSync(root+'/node_modules/.pnpm').find(n=>n.startsWith('pg@')),'node_modules/pg'));
async function main(){
 const db=new Client({connectionString:process.env.SUPABASE_DATABASE_URL,ssl:{ca:fs.readFileSync('/tmp/supabase-ca.crt','utf8'),rejectUnauthorized:true}});
 const q=(s,v)=>db.query(s,v),one=async(s,v)=>(await q(s,v)).rows[0];
 const asUser=async(uid,fn,args=[])=>{
  await q('set local role authenticated');await q("select set_config('request.jwt.claim.sub',$1,true)",[uid]);
  try{return (await one(`select to_jsonb(public.${fn}(${args.map((_,i)=>'$'+(i+1)).join(',')})) value`,args)).value}finally{await q('reset role').catch(()=>{})}
 };
 const denied=async(fn,re)=>{
  await q('savepoint denied_action');let error;
  try{await fn()}catch(e){error=e}finally{await q('rollback to savepoint denied_action')}
  assert(error,'Expected denied action');assert.match(error.message,re);
 };
 try{
  await db.connect();await q('begin');
  const dates=await one("select public.bf_ranked_week_start(clock_timestamp()) w,(public.bf_ranked_week_start(clock_timestamp())-7)::text prior");
  const week=dates.prior,ids=[];
  await q('update public.bf_youknow_weekly_config set first_week=$1',[week]);
  for(let i=0;i<101;i++){
   const id=crypto.randomUUID();ids.push(id);
   await q("insert into auth.users(id,email,raw_user_meta_data) values($1,$2,'{}')",[id,`youknow-weekly-${id}@example.test`]);
   await q('update public.profiles set username=$2 where id=$1',[id,'YKWeekQA'+i+crypto.randomBytes(3).toString('hex')]);
   await q('insert into public.bf_wallets(user_id,balance) values($1,100) on conflict(user_id) do update set balance=100',[id]);
   await q("insert into public.bf_coin_events(user_id,event_key,kind,amount,details,created_at) values($1,$2,'minigame',$3,$4,$5::date+interval '12 hours'+$6*interval '1 second')",
    [id,'mini-result:'+crypto.randomUUID(),100000-i*100,JSON.stringify({game:'youknow',outcome:'win',coin_multiplier:8}),week,i]);
  }
  const u=ids[0],before=await one('select * from public.bf_youknow_weekly_entries where user_id=$1 and week_start=$2',[u,week]);
  const ignore=[['minigame',9999,{game:'blackjack',outcome:'win'}],['admin',8888,{game:'youknow',outcome:'win'}],['minigame',20,{game:'youknow',outcome:'draw'}],['minigame',5,{game:'youknow',outcome:'loss'}],['minigame',-200,{game:'youknow',outcome:'loss'}]];
  for(const [kind,amount,details] of ignore)await q('insert into public.bf_coin_events(user_id,event_key,kind,amount,details,created_at) values($1,$2,$3,$4,$5,$6::date)',[u,'mini-result:'+crypto.randomUUID(),kind,amount,JSON.stringify(details),week]);
  assert.deepEqual(await one('select * from public.bf_youknow_weekly_entries where user_id=$1 and week_start=$2',[u,week]),before);
  const key=(await one("select event_key from public.bf_coin_events where user_id=$1 and amount=100000",[u])).event_key;
  await q("insert into public.bf_coin_events(user_id,event_key,kind,amount,details,created_at) values($1,$2,'minigame',100000,'{\"game\":\"youknow\",\"outcome\":\"win\"}',$3::date) on conflict do nothing",[u,key,week]);
  assert.equal((await one('select wins from public.bf_youknow_weekly_entries where user_id=$1 and week_start=$2',[u,week])).wins,1);
  await q("insert into public.bf_coin_events(user_id,event_key,kind,amount,details,created_at) values($1,$2,'minigame',1,'{\"game\":\"youknow\",\"outcome\":\"win\"}',(($3::date+7)::timestamp at time zone 'UTC')-interval '1 second')",[u,'mini-result:'+crypto.randomUUID(),week]);
  await q("insert into public.bf_coin_events(user_id,event_key,kind,amount,details,created_at) values($1,$2,'minigame',777,'{\"game\":\"youknow\",\"outcome\":\"win\"}',($3::date+7)::timestamp at time zone 'UTC')",[u,'mini-result:'+crypto.randomUUID(),week]);
  assert.equal(Number((await one('select won_coins from public.bf_youknow_weekly_entries where user_id=$1 and week_start=$2',[u,week])).won_coins),100001);
  assert.equal(Number((await one('select won_coins from public.bf_youknow_weekly_entries where user_id=$1 and week_start=$2::date+7',[u,week])).won_coins),777);
  // Equal totals resolve by earliest last winning receipt, never randomly.
  await q('update public.bf_youknow_weekly_entries set won_coins=95000 where user_id=$1 and week_start=$2',[ids[51],week]);
  assert.equal((await one('select public.bf_youknow_weekly_settle() n')).n,100);
  assert.equal((await one('select public.bf_youknow_weekly_settle() n')).n,0);
  const prizes=(await q('select * from public.bf_youknow_weekly_prizes where week_start=$1 order by position',[week])).rows;
  assert.equal(prizes.length,100);assert.equal(prizes.reduce((n,p)=>n+p.coins,0),1055000);assert.equal(prizes.reduce((n,p)=>n+p.mythics,0),120);
  for(let i=0;i<100;i++){assert.equal(prizes[i].coins,i<10?20000-i*1000:10000);assert.equal(prizes[i].mythics,i<10?3:1)}
  assert.equal(prizes[50].user_id,ids[50]);assert.equal(prizes[51].user_id,ids[51]);
  assert.equal((await one('select count(*)::integer n from public.bf_inbox_recipients where message_id=any($1::uuid[])',[prizes.map(p=>p.message_id)])).n,100);
  const state=await asUser(ids[100],'bf_youknow_weekly_state',[week]);
  assert.equal(state.leaderboard.length,100);assert.equal(state.own.position,101);assert.equal(state.own.prize,null);assert.equal(state.own.reward,null);assert.equal(state.settled,true);
  const first=await asUser(u,'bf_youknow_weekly_state',[week]);assert.equal(first.own.prize.message_id,prizes[0].message_id);assert.equal(first.own.prize.claimed,false);assert.deepEqual(first.own.reward,{coins:20000,mythics:3});
  for(const i of [0,9,10,99]){
   const p=prizes[i],wallet=Number((await one('select balance from public.bf_wallets where user_id=$1',[p.user_id])).balance);
   const claim=await asUser(p.user_id,'bf_inbox_claim',[p.message_id]);
   assert.equal(claim.mythic_cards.length,p.mythics);assert(claim.mythic_cards.every(c=>c.rarity==='mythical'&&c.category==='Animal'));
   assert.equal(Number((await one('select balance from public.bf_wallets where user_id=$1',[p.user_id])).balance),wallet+p.coins);
   const copies=(await one("select sum(copies)::integer n from public.cards where owner_id=$1 and rarity='mythical'",[p.user_id])).n;assert.equal(copies,p.mythics);
   const repeated=await asUser(p.user_id,'bf_inbox_claim',[p.message_id]);assert.equal(repeated.already_applied,true);assert.deepEqual(repeated.mythic_cards,claim.mythic_cards);
   assert.equal(Number((await one('select balance from public.bf_wallets where user_id=$1',[p.user_id])).balance),wallet+p.coins);
   const match=(await one('select public.bf_youknow_weekly_state($1) s',[week])).s; // No authenticated caller remains in claims? current JWT belongs to last user.
   assert(match.own.prize.claimed);
   for(const c of claim.mythic_cards){const a=await one('select power,element from public.bf_animal_catalog where id=$1',[c.source_catalog_id]);assert.equal(c.power,a.power);assert.equal(c.element,a.element)}
  }
  const lower=prizes[1],mythics=(await q("select * from public.bf_crate_animal_pool where rarity='mythical' order by id")).rows;
  if(mythics.length){
   for(let i=0;i<mythics.length;i++){const a=mythics[i];await q("insert into public.cards(owner_id,name,element,power,category,rarity,copies,source_catalog_id,species,art_seed,image_path) values($1,$2,$3,$4,'Animal','common',$5,$6,$7,$8,$9)",[lower.user_id,a.name,a.element,a.power,i===0?95:99,a.id,a.species,a.art_seed,lower.user_id+'/keep-private.png'])}
   const gifted=await asUser(lower.user_id,'bf_inbox_claim',[lower.message_id]);assert.equal(gifted.mythic_cards.length,3);
   const copy=await one('select copies,rarity,power,image_path from public.cards where owner_id=$1 and source_catalog_id=$2',[lower.user_id,mythics[0].id]);
   assert.equal(copy.copies,98);assert.equal(copy.rarity,'mythical');assert.equal(copy.power,mythics[0].power);assert.equal(copy.image_path,lower.user_id+'/keep-private.png');
  }
  await denied(()=>asUser(ids[0],'bf_inbox_claim',[prizes[1].message_id]),/Message not found/);
  await denied(()=>asUser(ids[0],'bf_youknow_weekly_settle'),/permission denied/);
  await denied(()=>asUser(ids[0],'bf_youknow_weekly_grant',[ids[0],prizes[0].message_id]),/permission denied/);
  await denied(async()=>{await q('set local role authenticated');await q("select set_config('request.jwt.claim.sub',$1,true)",[u]);await q('update public.bf_youknow_weekly_entries set won_coins=999999999 where user_id=$1',[u])},/permission denied/);
  await q('reset role');
  await q('set local role authenticated');await q("select set_config('request.jwt.claim.sub',$1,true)",[u]);
  assert.equal((await one('select count(*)::integer n from public.bf_youknow_weekly_prizes')).n,1);
  await q('reset role');
  await denied(()=>asUser(u,'bf_youknow_weekly_state',['2099-01-05']),/Invalid leaderboard week/);
  // Empty pool must retain the complete entitlement with no partial coin credit.
  const p=prizes[2],balance=(await one('select balance from public.bf_wallets where user_id=$1',[p.user_id])).balance;
  const poolDef=(await one("select pg_get_functiondef('public.bf_youknow_mythic_pool(uuid)'::regprocedure) d")).d;
  await q("create or replace function public.bf_youknow_mythic_pool(p_user uuid) returns setof public.bf_crate_animal_pool language sql stable security definer set search_path=public,pg_temp as $$select * from public.bf_crate_animal_pool where false$$");
  await denied(()=>asUser(p.user_id,'bf_inbox_claim',[p.message_id]),/No eligible Mythic/);
  assert.equal((await one('select balance from public.bf_wallets where user_id=$1',[p.user_id])).balance,balance);
  assert.equal((await one('select claimed_at from public.bf_inbox_recipients where message_id=$1',[p.message_id])).claimed_at,null);
  await q(poolDef);
  console.log('PASS 101-player top100, full prize ladder/120 Mythics, winner-only/multiplier receipt tracking, UTC rollover, tie order, current/past state, inbox ownership, RLS, exact-once settlement/claims, catalog Power preservation and empty-pool atomic retention.');
 }finally{await q('rollback').catch(()=>{});await db.end()}
}
main().catch(e=>{console.error(e.stack||e);process.exitCode=1});
