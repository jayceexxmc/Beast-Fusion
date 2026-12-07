// New schema and every recipient/message/wallet change are rolled back.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../../..');
const {Client}=require(path.resolve(root,'node_modules/.pnpm',fs.readdirSync(root+'/node_modules/.pnpm').find(n=>n.startsWith('pg@')),'node_modules/pg'));
async function main(){
 const db=new Client({connectionString:process.env.SUPABASE_DATABASE_URL,ssl:{ca:fs.readFileSync('/tmp/supabase-ca.crt'),rejectUnauthorized:true},connectionTimeoutMillis:15000,query_timeout:30000});
 const q=(sql,args)=>db.query(sql,args),one=async(sql,args)=>(await q(sql,args)).rows[0];
 const send=async at=>(await one('select public.bf_sunday_gifts_send($1) v',[at])).v;
 const ids=[crypto.randomUUID(),crypto.randomUUID(),crypto.randomUUID()];
 try{
  await db.connect();await q('begin');
  const sql=fs.readFileSync(path.join(__dirname,'../supabase/migrations/188_sunday_family_inbox_gift.sql'),'utf8').replace(/^begin;\s*/i,'').replace(/commit;\s*$/i,'');
  await q(sql);
  await q("update public.bf_sunday_gift_config set first_sunday='2026-01-04'");
  // Historical fixtures exclude all current real players from these messages.
  for(let i=0;i<ids.length;i++){
   await q("insert into auth.users(id,email,raw_user_meta_data) values($1,$2,'{}')",[ids[i],`sunday-gift-${ids[i]}@example.test`]);
   await q('update public.profiles set created_at=$2 where id=$1',[ids[i],i===2?'2026-01-05T12:00:00Z':'2026-01-03T12:00:00Z']);
   await q('insert into public.bf_wallets(user_id,balance) values($1,0) on conflict(user_id) do update set balance=0',[ids[i]]);
  }
  assert.equal((await send('2026-01-04T04:59:59Z')).delivered,0,'Saturday in New York must not send');
  const first=await send('2026-01-04T05:00:00Z');
  assert.equal(first.delivered,1);assert.equal(first.sunday,'2026-01-04');
  const message=await one('select body,gifts,sender_name from public.bf_inbox_messages where id=$1',[first.message_id]);
  assert.equal(message.body,'We pray that you have a Blessed day today and forever always - The Crespo Family');
  assert.deepEqual(message.gifts,[{kind:'coins',quantity:2000,name:'Coins'}]);
  assert.equal(message.sender_name,'The Crespo Family');
  assert.deepEqual((await q('select user_id from public.bf_inbox_recipients where message_id=$1 and user_id=any($2) order by user_id',[first.message_id,ids])).rows.map(r=>r.user_id),ids.slice(0,2).sort());
  assert.equal((await send('2026-01-04T12:00:00Z')).delivered,0,'Same Sunday retries cannot send twice');
  assert.equal((await send('2026-01-05T12:00:00Z')).delivered,0,'Weekday retries cannot resend');
  const claim=async()=>{await q('set local role authenticated');await q("select set_config('request.jwt.claim.sub',$1,true)",[ids[0]]);try{return(await one('select public.bf_inbox_claim($1) v',[first.message_id])).v}finally{await q('reset role')}};
  assert.equal((await claim()).already_applied,false);assert.equal((await claim()).already_applied,true);
  assert.equal(Number((await one('select balance from public.bf_wallets where user_id=$1',[ids[0]])).balance),2000,'Claim retries must award exactly 2,000 coins');
  const second=await send('2026-01-11T05:00:00Z');assert.equal(second.delivered,1);
  assert.equal((await one('select count(*)::int n from public.bf_inbox_recipients where message_id=$1 and user_id=any($2)',[second.message_id,ids])).n,3,'New players are included the following Sunday');
  assert.equal((await send('2026-01-11T20:00:00Z')).delivered,0);
  const catchup=await send('2026-01-19T12:00:00Z');assert.equal(catchup.sunday,'2026-01-18','An outage can catch up the missed Sunday once');
  const roles=await one("select has_function_privilege('anon','public.bf_sunday_gifts_send(timestamptz)','execute') a,has_function_privilege('authenticated','public.bf_sunday_gifts_send(timestamptz)','execute') u,has_function_privilege('service_role','public.bf_sunday_gifts_send(timestamptz)','execute') s");
  assert.deepEqual(roles,{a:false,u:false,s:true});
  // Spring DST: New York Sunday starts at 04:00 UTC after the transition.
  await q("update public.bf_sunday_gift_config set first_sunday='2026-03-15'");
  assert.equal((await send('2026-03-15T03:59:59Z')).delivered,0);
  assert.equal((await send('2026-03-15T04:00:00Z')).sunday,'2026-03-15');
  console.log('PASS Sunday/New York and DST boundaries, exact message/gift, recipient snapshots/new players, one delivery per week, outage catch-up, exactly-once 2,000-coin claims, and service-only scheduling. All changes rolled back.');
 }finally{await q('rollback').catch(()=>{});await db.end()}
}
main().catch(e=>{console.error(e);process.exitCode=1});
