// Rollback-only schema clone: never mutates live companions or release notes.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../../..'),packages=root+'/node_modules/.pnpm';
const {Client}=require(packages+'/'+fs.readdirSync(packages).find(n=>n.startsWith('pg@'))+'/node_modules/pg');
async function main(){
 const url=new URL(process.env.SUPABASE_DATABASE_URL);
 for(const k of ['sslmode','sslrootcert','sslcert','sslkey'])url.searchParams.delete(k);
 const db=new Client({connectionString:url.toString(),ssl:{rejectUnauthorized:true,ca:fs.readFileSync('/tmp/supabase-ca.crt','utf8')}});
 const s='care_hunger_qa_'+crypto.randomBytes(5).toString('hex'),uid=crypto.randomUUID(),other=crypto.randomUUID();
 await db.connect();
 try{
  await db.query('begin');
  const original=(await db.query("select pg_get_functiondef('public.bf_care_tick()'::regprocedure) definition")).rows[0].definition;
  const clone=original.replaceAll('public.',s+'.');
  await db.query(`create schema ${s};
   create table ${s}.bf_companions(user_id uuid,card_id uuid primary key,level int default 1,xp int default 0,
    last_tick timestamptz default clock_timestamp(),hunger smallint default 100,hunger_updated_at timestamptz default clock_timestamp(),
    injured_until timestamptz,injury_reason text);
   create table ${s}.bf_care_active(user_id uuid,card_id uuid);
   create table ${s}.bf_care_pet_slots(user_id uuid,card_id uuid,slot_number int);
   create table ${s}.bf_announcements(id uuid default gen_random_uuid(),update_number int,body text,version int,updated_at timestamptz);
   insert into ${s}.bf_announcements(update_number,body,version) values(4,'Existing administrator-edited release notes',2);
   create function ${s}.bf_care_tick_before_pet_slots() returns void language plpgsql as 'begin return;end';
   create function ${s}.bf_care_xp_needed(integer) returns integer language sql immutable as 'select 200+($1-1)*20';`);
  await db.query(clone);
  await db.query(`revoke all on function ${s}.bf_care_tick() from public,anon;grant usage on schema ${s} to authenticated;grant execute on function ${s}.bf_care_tick() to authenticated;`);
  const migration=fs.readFileSync(__dirname+'/../supabase/migrations/208_care_hunger_two_hour_rate.sql','utf8')
   .replace(/^begin;\s*/,'').replace(/commit;\s*$/,'').replaceAll('public.',s+'.');
  await db.query(migration);await db.query(migration);
  const after=(await db.query(`select pg_get_functiondef('${s}.bf_care_tick()'::regprocedure) definition`)).rows[0].definition;
  const expected=clone.replace('floor(extract(epoch from(clock_timestamp()-p.hunger_updated_at))/3600)',
   'floor(extract(epoch from(clock_timestamp()-p.hunger_updated_at))/7200)')
   .replace("else p.hunger_updated_at+(hours*interval '1 hour')","else p.hunger_updated_at+(hours*interval '2 hours')");
  assert.equal(after,expected,'Only hunger period and timestamp advancement may change');
  const notes=(await db.query(`select * from ${s}.bf_announcements`)).rows[0];
  assert(notes.body.startsWith('Existing administrator-edited release notes'));
  assert.equal(notes.body.split('CARE DEN — ACTIVE PET LABELS & SLOWER HUNGER').length-1,1);
  assert.equal(notes.version,3);assert.equal(notes.update_number,4);
  const cases=[0,60,119,120,179,239,240,600,1200],rows=[];
  for(let i=0;i<cases.length;i++){
   const card=crypto.randomUUID(),minutes=cases[i];rows.push({card,minutes});
   await db.query(`insert into ${s}.bf_companions(user_id,card_id,last_tick,hunger_updated_at)
    values($1,$2,clock_timestamp()-($3*interval '1 minute'),clock_timestamp()-($3*interval '1 minute'))`,[uid,card,minutes]);
   await db.query(`insert into ${s}.bf_care_pet_slots values($1,$2,$3)`,[uid,card,i+1]);
  }
  const banked=crypto.randomUUID(),outsider=crypto.randomUUID();
  await db.query(`insert into ${s}.bf_companions(user_id,card_id,xp,last_tick,hunger_updated_at)
   values($1,$2,750,clock_timestamp()-interval '4 hours',clock_timestamp()-interval '4 hours')`,[uid,banked]);
  await db.query(`insert into ${s}.bf_care_pet_slots values($1,$2,99)`,[uid,banked]);
  await db.query(`insert into ${s}.bf_companions(user_id,card_id,hunger_updated_at) values($1,$2,clock_timestamp()-interval '1 day')`,[other,outsider]);
  await db.query(`insert into ${s}.bf_care_pet_slots values($1,$2,1)`,[other,outsider]);
  await db.query("select set_config('request.jwt.claim.sub',$1,true)",[uid]);
  await db.query('set local role authenticated');
  await db.query(`select ${s}.bf_care_tick();select ${s}.bf_care_tick();`);
  await db.query('reset role');
  for(const {card,minutes} of rows){
   const row=(await db.query(`select hunger,xp,extract(epoch from(clock_timestamp()-hunger_updated_at))::float8 age from ${s}.bf_companions where card_id=$1`,[card])).rows[0];
   const loss=Math.min(100,Math.floor(minutes/120)*10);
   assert.equal(row.hunger,100-loss,`${minutes} minutes hunger`);
   assert.equal(row.xp,Math.min(200,Math.floor(minutes/60)*10),'Hourly passive XP unchanged');
   const remainder=loss===100?0:(minutes%120)*60;
   assert(Math.abs(row.age-remainder)<5,'Partial two-hour interval preserved, repeated reads do not drain again');
  }
  assert.equal((await db.query(`select xp from ${s}.bf_companions where card_id=$1`,[banked])).rows[0].xp,750);
  assert.equal((await db.query(`select hunger from ${s}.bf_companions where card_id=$1`,[outsider])).rows[0].hunger,100);
  assert.equal((await db.query(`select has_function_privilege('anon','${s}.bf_care_tick()','execute') allowed`)).rows[0].allowed,false);
  console.log('PASS: exact hunger-only patch; 0–20 hour boundaries; partial time preserved; repeat calls stable; hunger never negative; hourly XP and banked XP unchanged; other accounts untouched; release appended exactly once without losing edits or numbering.');
 }finally{await db.query('rollback').catch(()=>{});await db.end();}
}
main().catch(e=>{console.error(e.code||'',e.message.replace(/postgres(?:ql)?:\/\/\S+/g,'[redacted]'));process.exitCode=1});
