// Rollback-only fixtures; no real matches, inventories or users are modified.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../../..');
const {Client}=require(path.join(root,'node_modules/.pnpm',fs.readdirSync(root+'/node_modules/.pnpm').find(n=>n.startsWith('pg@')),'node_modules/pg'));
async function main(){
 const schema='arena_replay_test_'+crypto.randomBytes(5).toString('hex'),uid=crypto.randomUUID(),other=crypto.randomUUID();
 const match=crypto.randomUUID(),room=crypto.randomUUID(),deck=crypto.randomUUID();
 const ids=Array.from({length:12},()=>crypto.randomUUID()),original=[...ids.slice(0,11),ids[0]];
 const url=new URL(process.env.SUPABASE_DATABASE_URL);
 for(const key of ['sslmode','sslrootcert','sslcert','sslkey'])url.searchParams.delete(key);
 const db=new Client({connectionString:url.toString(),ssl:{rejectUnauthorized:true,ca:fs.readFileSync('/tmp/supabase-ca.crt','utf8')}});
 await db.connect();
 try{
  await db.query('begin');
  await db.query(`create schema ${schema}`);
  for(const table of ['matches','bf_rooms','bf_matches','bf_seats','decks'])await db.query(`create table ${schema}.${table} as table public.${table} with no data`);
  const sql=fs.readFileSync(path.join(__dirname,'../supabase/migrations/205_arena_play_again.sql'),'utf8')
    .replace(/^begin;|^commit;/gm,'').replace(/\bpublic\./g,schema+'.');
  await db.query(sql);
  await db.query(`select set_config('request.jwt.claim.sub',$1,true)`,[uid]);
  await db.query(`insert into ${schema}.decks(id,owner_id,card_ids) values($1,$2,$3),($4,$2,$5)`,[deck,uid,original,crypto.randomUUID(),ids]);
  await db.query(`insert into ${schema}.matches(id,owner_id,status,outcome,mode,difficulty,ranked,deck_snapshot)
    values($1,$2,'completed','win','2v2','hard',true,$3)`,[match,uid,JSON.stringify({participants:[{seat:0,deck:[...original].reverse().map(id=>({id}))}]})]);
  const call=async(mid=match,rid=null)=>(await db.query(`select ${schema}.bf_arena_replay_settings($1,$2) settings`,[mid,rid])).rows[0].settings;
  const fails=async(mid,rid,message)=>{
   await db.query('savepoint expected_failure');
   await assert.rejects(call(mid,rid),message);
   await db.query('rollback to savepoint expected_failure');await db.query('release savepoint expected_failure');
  };
  assert.deepEqual(await call(),{deck_id:deck,mode:'2v2',difficulty:'hard',ranked:true});
  await db.query(`update ${schema}.matches set mode='1v1',difficulty='normal',ranked=false where id=$1`,[match]);
  assert.deepEqual(await call(),{deck_id:deck,mode:'1v1',difficulty:'normal',ranked:false});
  await db.query(`insert into ${schema}.bf_rooms(id,mode,difficulty,ranked,kind,auto_fill,wait_seconds,turn_seconds,grace_seconds)
    values($1,'battle-royale','normal',true,'public',true,35,50,70)`,[room]);
  await db.query(`insert into ${schema}.bf_matches(room_id,state) values($1,'completed')`,[room]);
  await db.query(`insert into ${schema}.bf_seats(room_id,user_id,is_bot,deck) values($1,$2,false,$3)`,[room,uid,JSON.stringify(original.map(id=>({id})))]);
  for(const kind of ['public','private','quick']){
   await db.query(`update ${schema}.bf_rooms set kind=$2 where id=$1`,[room,kind]);
   assert.deepEqual(await call(null,room),{deck_id:deck,mode:'battle-royale',difficulty:'normal',ranked:true,kind,
     auto_fill:true,wait_seconds:35,turn_seconds:50,grace_seconds:70});
  }
  await fails(null,null,/Choose one/);await fails(match,room,/Choose one/);
  await db.query(`select set_config('request.jwt.claim.sub',$1,true)`,[other]);
  await fails(match,null,/not found for this account/);await fails(null,room,/not a player/);
  await db.query(`select set_config('request.jwt.claim.sub','',true)`);
  await fails(match,null,/Sign in/);
  await db.query(`select set_config('request.jwt.claim.sub',$1,true)`,[uid]);
  await db.query(`update ${schema}.matches set status='active',outcome=null where id=$1`,[match]);
  await fails(match,null,/Finish this battle/);
  await db.query(`update ${schema}.bf_matches set state='choosing' where room_id=$1`,[room]);
  await fails(null,room,/Finish this battle/);
  await db.query(`update ${schema}.bf_matches set state='completed' where room_id=$1`,[room]);
  await db.query(`delete from ${schema}.decks where id=$1`,[deck]);
  await fails(null,room,/original deck was changed or removed/);
  const permissions=(await db.query(`select has_function_privilege('anon',$1,'EXECUTE') anon,
    has_function_privilege('authenticated',$1,'EXECUTE') player`,[`${schema}.bf_arena_replay_settings(uuid,uuid)`])).rows[0];
  assert.deepEqual(permissions,{anon:false,player:true});
  console.log('PASS: solo Ranked/Casual and all online kinds preserve setup; shuffled/duplicate deck matching; changed decks fail explicitly; active, foreign and anonymous requests blocked; no opponent cards returned.');
 }finally{await db.query('rollback').catch(()=>{});await db.end();}
}
main().catch(e=>{console.error('Arena replay settings check failed:',e.code||'',e.message.replace(/postgres(?:ql)?:\/\/\S+/g,'[redacted]'));process.exitCode=1});
