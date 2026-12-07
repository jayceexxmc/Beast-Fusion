// Rollback-only schema clone: no production settings, stored objects or users change.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../../..'),packages=path.join(root,'node_modules/.pnpm');
const {Client}=require(path.join(packages,fs.readdirSync(packages).find(n=>n.startsWith('pg@')),'node_modules/pg'));
async function main(){
 const schema='raid_music_test_'+crypto.randomBytes(5).toString('hex'),uid=crypto.randomUUID(),own=uid+'/new.mp3';
 const url=new URL(process.env.SUPABASE_DATABASE_URL);
 for(const key of ['sslmode','sslrootcert','sslcert','sslkey'])url.searchParams.delete(key);
 const db=new Client({connectionString:url.toString(),ssl:{rejectUnauthorized:true,ca:fs.readFileSync('/tmp/supabase-ca.crt','utf8')}});
 await db.connect();
 try{
  await db.query(`begin;create schema ${schema};grant usage on schema ${schema} to authenticated;
   create table ${schema}.objects as table storage.objects with no data;
   alter table ${schema}.objects enable row level security;
   grant select on ${schema}.objects to authenticated;
   create function ${schema}.bf_is_admin() returns boolean language sql stable as $$select coalesce(current_setting('test.raid_admin',true),'')='yes'$$;
   create policy existing_home_arena_reads on ${schema}.objects for select to authenticated
     using(name in ('home.mp3','arena.mp3') or ${schema}.bf_is_admin());`);
  const sql=fs.readFileSync(path.join(__dirname,'../supabase/migrations/206_raid_music.sql'),'utf8')
   .replace(/^begin;|^commit;/gm,'').replace(/\bpublic\./g,schema+'.').replace(/\bstorage\.objects\b/g,schema+'.objects').replace(/ references auth\.users\(id\)/g,'');
  await db.query(sql);await db.query(sql);
  await db.query(`select set_config('request.jwt.claim.sub',$1,true)`,[uid]);
  await db.query(`insert into ${schema}.objects(bucket_id,name,metadata) values
   ('arena-music','home.mp3','{"mimetype":"audio/mpeg"}'),('arena-music','arena.mp3','{"mimetype":"audio/mpeg"}'),
   ('arena-music','raid-default/seed.mp3','{"mimetype":"audio/mpeg"}'),('arena-music',$1,'{"mimetype":"audio/mpeg"}'),
   ('arena-music',$2,'{"mimetype":"image/png"}')`,[own,uid+'/not-audio.mp3']);
  const call=(p=own,n='Replacement')=>db.query(`select ${schema}.bf_admin_raid_music($1,$2)`,[p,n]);
  const rejects=async(p,n,regex)=>{
   await db.query('savepoint failure');await assert.rejects(call(p,n),regex);await db.query('rollback to savepoint failure;release savepoint failure');
  };
  await rejects(null,null,/Admin access/);
  await db.query(`select set_config('test.raid_admin','yes',true)`);
  await rejects('another-user/new.mp3','Track',/valid MP3/);
  await rejects(own,' ',/valid MP3/);await rejects(uid+'/missing.mp3','Track',/Upload the MP3/);
  await rejects(uid+'/not-audio.mp3','Track',/Upload the MP3/);
  // Initial operator-provisioned track requires no impersonated admin identity.
  await db.query(`insert into ${schema}.bf_raid_music_config(singleton,name,path) values(true,'Supplied theme','raid-default/seed.mp3')`);
  await db.query(`select set_config('test.raid_admin','no',true);set local role authenticated`);
  const visible=async()=>(await db.query(`select name from ${schema}.objects order by name`)).rows.map(r=>r.name);
  assert.deepEqual(await visible(),['arena.mp3','home.mp3','raid-default/seed.mp3']);
  assert.deepEqual((await db.query(`select ${schema}.bf_raid_music_get() track`)).rows[0].track,{name:'Supplied theme',path:'raid-default/seed.mp3'});
  await rejects(null,null,/Admin access/);
  await db.query(`reset role;select set_config('test.raid_admin','yes',true)`);
  await call();
  await db.query(`select set_config('test.raid_admin','no',true);set local role authenticated`);
  assert.deepEqual(await visible(),[own,'arena.mp3','home.mp3'].sort());
  assert.deepEqual((await db.query(`select ${schema}.bf_raid_music_get() track`)).rows[0].track,{name:'Replacement',path:own});
  await db.query(`reset role;select set_config('test.raid_admin','yes',true)`);await call(null,null);
  await db.query(`select set_config('test.raid_admin','no',true);set local role authenticated`);
  assert.deepEqual(await visible(),['arena.mp3','home.mp3']);
  assert.equal((await db.query(`select ${schema}.bf_raid_music_get() track`)).rows[0].track,null);
  await db.query('reset role');
  const privileges=(await db.query(`select has_function_privilege('anon',$1,'execute') anon,
   has_function_privilege('authenticated',$1,'execute') player,
   has_table_privilege('authenticated',$2,'select') direct_read`,[`${schema}.bf_raid_music_get()`,`${schema}.bf_raid_music_config`])).rows[0];
  assert.deepEqual(privileges,{anon:false,player:true,direct_read:false});
  console.log('PASS: migration is repeatable; admin-only change/removal; owner-prefix, MIME and upload checks; initial/default and replacement tracks readable only while active; Home/Arena access preserved; no direct settings access.');
 }finally{await db.query('rollback').catch(()=>{});await db.end();}
}
main().catch(error=>{console.error(error.code||'',error.message.replace(/postgres(?:ql)?:\/\/\S+/g,'[redacted]'));process.exitCode=1});
