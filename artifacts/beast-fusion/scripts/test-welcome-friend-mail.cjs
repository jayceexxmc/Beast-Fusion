// Isolated schema only: no real players, messages, friendships or rewards changed.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'../../..');
const packages=root+'/node_modules/.pnpm';
const {Client}=require(packages+'/'+fs.readdirSync(packages).find(n=>n.startsWith('pg@'))+'/node_modules/pg');
async function main(){
 const sql=fs.readFileSync(__dirname+'/../supabase/migrations/207_welcome_and_friend_mail.sql','utf8');
 const copy=fs.readFileSync(__dirname+'/../src/lib/welcome-guide.ts','utf8');
 const sections=Function('return '+copy.match(/WELCOME_SECTIONS = ([\s\S]*?) as const;/)[1])();
 const signoff=Function('return '+copy.match(/WELCOME_SIGNOFF = (.*);/)[1])();
 const body=sections.map(s=>s.title+'\n'+s.body).join('\n\n')+'\n\n'+signoff;
 assert.equal(sql.match(/\$guide\$([\s\S]*?)\$guide\$/)[1],body,'Popup and Inbox copy must match');
 assert.ok(body.length<=4000);
 const url=new URL(process.env.SUPABASE_DATABASE_URL);
 for(const key of ['sslmode','sslrootcert','sslcert','sslkey'])url.searchParams.delete(key);
 const db=new Client({connectionString:url.toString(),ssl:{rejectUnauthorized:true,ca:fs.readFileSync('/tmp/supabase-ca.crt','utf8')}});
 const schema='welcome_qa_'+crypto.randomBytes(5).toString('hex');
 const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
 const owner=id(1),a=id(2),b=id(3),c=id(4),newPlayer=id(5);
 const migration=sql.replace(/^begin;\s*/,'').replace(/commit;\s*$/,'')
  .replaceAll('public.',schema+'.').replaceAll('references auth.users(id) on delete set null','');
 await db.connect();
 try{
  await db.query('begin');
  await db.query(`create schema ${schema};grant usage on schema ${schema} to authenticated;
   create table ${schema}.profiles(id uuid primary key,username text not null);
   create table ${schema}.bf_inbox_messages(like public.bf_inbox_messages including all);
   create table ${schema}.bf_inbox_recipients(like public.bf_inbox_recipients including all);
   create table ${schema}.bf_friendships(like public.bf_friendships including all);
   create function ${schema}.bf_is_admin() returns boolean language sql stable as
    'select auth.uid()=''${owner}''::uuid';
   insert into ${schema}.profiles values('${owner}','Joel Crespo'),('${a}','QA One'),('${b}','QA Two'),('${c}','QA Other');`);
  await db.query(migration);
  await db.query(migration);
  assert.equal((await db.query(`select count(*)::int n from ${schema}.bf_inbox_messages`)).rows[0].n,1);
  assert.equal((await db.query(`select count(*)::int n from ${schema}.bf_inbox_recipients`)).rows[0].n,4);
  assert.equal((await db.query(`select count(*)::int n from ${schema}.bf_friendships`)).rows[0].n,0,'Existing players not forcibly friended');
  await db.query(`insert into ${schema}.profiles values($1,'New QA Player')`,[newPlayer]);
  assert.equal((await db.query(`select count(*)::int n from ${schema}.bf_inbox_recipients where user_id=$1`,[newPlayer])).rows[0].n,1);
  assert.equal((await db.query(`select status from ${schema}.bf_friendships where requester_id=$1 and addressee_id=$2`,[owner,newPlayer])).rows[0].status,'accepted');
  await db.query(`delete from ${schema}.bf_friendships where addressee_id=$1`,[newPlayer]);
  await db.query(`insert into ${schema}.bf_friendships(requester_id,addressee_id,status) values('${a}','${b}','accepted'),('${a}','${c}','pending');`);
  const as=async uid=>{await db.query('reset role');await db.query("select set_config('request.jwt.claim.sub',$1,true)",[uid]);await db.query('set local role authenticated');};
  const rpc=async(name,args=[],placeholders='')=>(await db.query(`select ${schema}.${name}(${placeholders}) result`,args)).rows[0].result;
  const rejects=async(action,pattern)=>{
   await db.query('savepoint expected');
   try{await assert.rejects(action,pattern);}
   finally{await db.query('rollback to savepoint expected;release savepoint expected');}
  };
  await as(newPlayer);
  assert.deepEqual(await rpc('bf_welcome_state_get'),{dismissed:false});
  await rpc('bf_welcome_dismiss');await rpc('bf_welcome_dismiss');
  assert.deepEqual(await rpc('bf_welcome_state_get'),{dismissed:true});
  await rejects(()=>db.query(`select * from ${schema}.bf_player_welcome_state`),/permission denied/);
  await db.query('reset role');
  await db.query(migration);
  assert.equal((await db.query(`select count(*)::int n from ${schema}.bf_friendships where requester_id=$1 or addressee_id=$1`,[newPlayer])).rows[0].n,0,'Removed automatic friend never restored');
  await as(newPlayer);assert.deepEqual(await rpc('bf_welcome_state_get'),{dismissed:true});
  await as(a);
  const send=p=>rpc('bf_friend_inbox_send',[JSON.stringify(p)],'$1::jsonb');
  const payload={request_id:crypto.randomUUID(),target_id:b,title:'Hello',body:'A private, plain-text message.'};
  const sent=await send(payload);
  assert.equal(sent.already_applied,false);
  assert.deepEqual(await send(payload),{id:sent.id,already_applied:true});
  await rejects(()=>send({...payload,title:'Different'}),/different message/);
  await rejects(()=>send({...payload,request_id:crypto.randomUUID(),gifts:[{kind:'coins',quantity:1000}]}),/text message only/);
  await rejects(()=>send({...payload,request_id:crypto.randomUUID(),sender_id:owner}),/sender overrides/);
  await rejects(()=>send({...payload,request_id:crypto.randomUUID(),target_id:c}),/Only current friends/);
  await rejects(()=>send({...payload,request_id:crypto.randomUUID(),target_id:a}),/Choose another/);
  await rejects(()=>send({...payload,request_id:crypto.randomUUID(),body:' '}),/1–2,000/);
  await rejects(()=>send({...payload,request_id:crypto.randomUUID(),body:'\n\t\r'}),/1–2,000/);
  await rejects(()=>send({...payload,request_id:crypto.randomUUID(),body:'x'.repeat(2001)}),/1–2,000/);
  await as(b);
  const inbox=await rpc('bf_inbox_list');
  const message=inbox.messages.find(m=>m.id===sent.id);
  assert.equal(message.friend_sender_id,a);
  assert.equal(message.sender_name,'QA One');
  assert.equal(message.body,payload.body);
  assert.deepEqual(message.gifts,[]);
  await as(c);
  assert.equal((await rpc('bf_inbox_list')).messages.some(m=>m.id===sent.id),false,'Unrelated account cannot read message');
  await db.query('reset role');
  await db.query(`delete from ${schema}.bf_friendships where requester_id=$1 and addressee_id=$2`,[a,b]);
  await as(a);
  assert.equal((await send(payload)).already_applied,true,'Retry existing delivery remains safe after unfriend');
  await rejects(()=>send({...payload,request_id:crypto.randomUUID()}),/Only current friends/);
  await db.query('reset role');
  await db.query(`insert into ${schema}.bf_friendships(requester_id,addressee_id,status) values($1,$2,'accepted')`,[a,b]);
  await as(a);
  for(let i=0;i<9;i++)await send({...payload,request_id:crypto.randomUUID(),title:'Mail '+i});
  await rejects(()=>send({...payload,request_id:crypto.randomUUID()}),/10 friend messages per minute/);
  assert.equal((await send(payload)).already_applied,true);
  await as(owner);
  assert.equal((await rpc('bf_inbox_sent')).total,1,'Private mail excluded from admin broadcast report');
  await as('');
  await rejects(()=>rpc('bf_welcome_state_get'),/Sign in required/);
  await rejects(()=>send(payload),/Sign in required/);
  await db.query('reset role');
  for(const name of ['bf_welcome_state_get()','bf_welcome_dismiss()','bf_friend_inbox_send(jsonb)','bf_inbox_list(integer)','bf_inbox_sent(integer)']){
   const privileges=(await db.query(`select has_function_privilege('anon',$1,'execute') anon,has_function_privilege('authenticated',$1,'execute') player`,[schema+'.'+name])).rows[0];
   assert.deepEqual(privileges,{anon:false,player:true});
  }
  console.log('PASS: identical popup/Inbox copy; repeatable migration; existing/new welcome delivery; persistent per-account dismissal; one-time new-player friendship and removal; friend-only private text mail; no spoofing/gifts; retry idempotency; rate limits; cross-account privacy and admin report isolation.');
 }finally{await db.query('rollback').catch(()=>{});await db.end();}
}
main().catch(e=>{console.error(e.code||'',e.message.replace(/postgres(?:ql)?:\/\/\S+/g,'[redacted]'));process.exitCode=1;});
