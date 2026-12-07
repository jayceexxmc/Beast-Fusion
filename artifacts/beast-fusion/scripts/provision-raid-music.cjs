// Operator-only provisioning. Audio stays in the existing private Supabase bucket,
// not the app bundle. Reruns never overwrite an admin's subsequent track choice.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),{spawnSync}=require('node:child_process');
const root=path.resolve(__dirname,'../../..');
async function main(){
 const bytes=fs.readFileSync(path.join(root,'attached_assets/rite_of_the_fallen_king_1792257242298.mp3'));
 if(!bytes.length||bytes.length>20*1024*1024)throw new Error('The supplied MP3 must be between 1 byte and 20 MB.');
 if(bytes.subarray(0,3).toString()!=='ID3'&&!(bytes[0]===255&&(bytes[1]&224)===224))throw new Error('Invalid MP3 header.');
 const checksum=crypto.createHash('sha256').update(bytes).digest('hex');
 const objectPath=`raid-default/rite-of-the-fallen-king-${checksum.slice(0,16)}.mp3`;
 const {createClient}=require(path.resolve(__dirname,'../node_modules/@supabase/supabase-js'));
 if(!process.env.VITE_SUPABASE_URL||!process.env.SUPABASE_SERVICE_ROLE_KEY)throw new Error('Supabase provisioning credentials are not configured.');
 const client=createClient(process.env.VITE_SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
 const bucket=client.storage.from('arena-music');
 const {error}=await bucket.upload(objectPath,bytes,{contentType:'audio/mpeg',cacheControl:'86400',upsert:false});
 if(error){
  // A previously uploaded immutable object is safe only after a byte-level check.
  const {data:existing,error:downloadError}=await bucket.download(objectPath);
  if(downloadError||!existing)throw new Error(`Raid MP3 upload could not be confirmed (storage status ${error.statusCode||'unknown'}). No settings were changed.`);
  const actual=crypto.createHash('sha256').update(Buffer.from(await existing.arrayBuffer())).digest('hex');
  if(actual!==checksum)throw new Error('Existing raid audio differs from the supplied MP3. No settings were changed.');
 }
 console.log(JSON.stringify({uploaded:true,path:objectPath,bytes:bytes.length,sha256:checksum}));
 if(process.argv.includes('--upload-only'))return;
 const sql=`begin;insert into public.bf_raid_music_config(singleton,name,path) values(true,'Rite of the Fallen King','${objectPath}') on conflict(singleton) do nothing;
 select name,path,path='${objectPath}' as supplied_track_active from public.bf_raid_music_config where singleton;commit;`;
 const result=spawnSync(process.execPath,[path.join(root,'scripts/whop-db.cjs')],{cwd:root,input:sql,encoding:'utf8'});
 if(result.status!==0)throw new Error('Audio is stored, but activation could not be confirmed. Apply the raid music migration and rerun this script.');
 console.log(result.stdout.trim());
}
main().catch(error=>{console.error(error.message);process.exitCode=1});
