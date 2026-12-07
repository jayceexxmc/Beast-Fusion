// Compose fixture/setup, candidate migration and assertions inside the existing
// disposable local schema clone. Never backpay production from a test.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{spawnSync}=require('node:child_process');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'account-coins-qa-'));
try{
 const migration=fs.readFileSync(path.join(__dirname,'../supabase/migrations/213_progressive_account_level_coins.sql'),'utf8');
 const sql=fs.readFileSync(path.join(__dirname,'test-account-level-coins.sql'),'utf8').replaceAll('-- @APPLY_MIGRATION',()=>migration);
 const target=path.join(dir,'test.sql');fs.writeFileSync(target,sql);
 const env={...process.env,FUSION_SQL_TEST:target};delete env.CRATE_MIGRATION;
 const result=spawnSync(process.execPath,[path.join(__dirname,'test-saved-crate-opening-db.cjs')],{env,stdio:'inherit'});
 if(result.error)throw result.error;process.exitCode=result.status??1;
}finally{fs.rmSync(dir,{recursive:true,force:true});}
