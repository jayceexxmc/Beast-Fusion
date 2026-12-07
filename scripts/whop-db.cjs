// Admin SQL uses the saved direct/session connection, never the runtime transaction pooler.
// Verified TLS is required. Never print connection credentials.
const fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..');
const pkg=fs.readdirSync(root+'/node_modules/.pnpm').find(n=>n.startsWith('pg@'));
const {Client}=require(root+`/node_modules/.pnpm/${pkg}/node_modules/pg`);
async function main(){
 if(!process.env.DIRECT_DATABASE_URL)throw new Error('DIRECT_DATABASE_URL is required for admin SQL.');
 const u=new URL(process.env.DIRECT_DATABASE_URL);
 if(u.port==='6543')throw new Error('Admin SQL requires a direct or session-mode connection, not transaction mode.');
 for(const k of['sslmode','sslrootcert','sslcert','sslkey'])u.searchParams.delete(k);
 const db=new Client({connectionString:u.toString(),connectionTimeoutMillis:10000,ssl:{rejectUnauthorized:true,ca:fs.readFileSync('/tmp/supabase-ca.crt','utf8')}});
 await db.connect();
 try{const r=await db.query(fs.readFileSync(process.argv[2]||0,'utf8'));console.log(JSON.stringify(Array.isArray(r)?r.map(x=>x.rows):r.rows));}
 finally{await db.end();}
}
main().catch(e=>{console.error('Supabase SQL operation failed.',e.code||'',/^(P000[14]|42|23|42501)/.test(e.code||'')?e.message:'Connection details suppressed.',/^P000[14]$/.test(e.code||'')?e.where?.slice(0,300)||'':'');process.exitCode=1});
