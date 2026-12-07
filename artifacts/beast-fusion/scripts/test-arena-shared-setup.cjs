// Executes the actual setup handlers with isolated dependencies. No database writes.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../../..'),modules=path.join(root,'node_modules/.pnpm');
const ts=require(path.join(modules,fs.readdirSync(modules).find(n=>n.startsWith('typescript@')),'node_modules/typescript'));
const text=fs.readFileSync(path.join(__dirname,'../src/App.tsx'),'utf8');
const source=ts.createSourceFile('App.tsx',text,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
const page=source.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text==='PlayPage');
const variables=page.body.statements.filter(ts.isVariableStatement).flatMap(n=>n.declarationList.declarations);
const handler=name=>variables.find(n=>n.name.getText(source)===name).initializer.getText(source);
const compiled=ts.transpileModule(`const createMatch=${handler('createMatch')};const prepareOffline=${handler('prepareOffline')};`,{
 compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS},
}).outputText;
const dependencyNames=['ready','data','busy','startLocked','setBusy','setStartingType','syncOfflineArena','recoverSoloMatch',
 'setRecovery','requireDb','startMatch','mode','difficulty','deckId','storePreparedArena','offlineArenaHref','setLocation','notify','messageOf','refresh'];
const factory=new Function('deps',`const {${dependencyNames.join(',')}}=deps;${compiled};return {prepareOffline};`);
function fixture(options={}){
 const calls=[],notices=[],locations=[],types=[],busy=[];
 const deps={ready:true,data:{profile:{id:'fixture-player'}},busy:false,startLocked:{current:false},
  setBusy:v=>busy.push(v),setStartingType:v=>types.push(v),syncOfflineArena:async id=>calls.push(['sync',id]),
  recoverSoloMatch:async()=>({active:options.active?{id:'existing-match'}:null}),
  setRecovery:()=>{},mode:options.mode||'1v1',difficulty:'normal',deckId:'chosen-deck',
  requireDb:()=>({rpc:async(name,args)=>{
   calls.push([name,args]);
   if(name==='bf_ranked_start')return options.startError?{data:null,error:{message:'Start failed'}}:{data:{id:'fresh-match'},error:null};
   if(name==='bf_solo_offline_prepare')return options.prepareError?{error:new Error('Preparation failed')}:{data:{match:{id:'fresh-match'}},error:null};
   throw new Error('Unexpected RPC '+name);
  }}),
  startMatch:async(...args)=>{calls.push(['start_match',args]);if(options.startError)throw new Error('Start failed');return{id:'fresh-match'};},
  storePreparedArena:async(id,value)=>{calls.push(['store',id,value]);return{id:'session'};},
  offlineArenaHref:()=>'/battle?match=fresh-match&offline_session=session',
  setLocation:href=>locations.push(href),notify:(message,tone)=>notices.push({message,tone}),
  messageOf:error=>error.message,refresh:()=>calls.push(['refresh']),
 };
 Object.assign(deps,options.overrides);
 return {...factory(deps),deps,calls,notices,locations,types,busy};
}
async function main(){
  // Battle setup exposes only the Ranked start action.
 const markup=page.getText(source);
  assert(/prepareOffline\(\).*data-testid="button-start-ranked-solo"/.test(markup));
  assert(!markup.includes('Play Casual solo')&&!markup.includes('Casual tutorial'),'Casual play is absent from Battle setup');
  for(const mode of ['1v1','2v2','battle-royale']){
  const f=fixture({mode});
   await f.prepareOffline();
  const starts=f.calls.filter(c=>['start_match','bf_ranked_start'].includes(c[0]));
  assert.equal(starts.length,1);
   assert.deepEqual(starts[0],['bf_ranked_start',{p_mode:mode,p_difficulty:'normal',p_deck_id:'chosen-deck'}]);
  assert.deepEqual(f.locations,['/battle?match=fresh-match&offline_session=session']);
   assert.deepEqual(f.types,['ranked',null]);
  assert.deepEqual(f.busy,[true,false]);assert.equal(f.deps.startLocked.current,false);
  assert.equal(f.notices[0].tone,'success');
 }
 for(const overrides of [{ready:false},{busy:true},{data:{profile:null}},{startLocked:{current:true}}]){
   const f=fixture({overrides});await f.prepareOffline();assert.equal(f.calls.length,0);
 }
  const active=fixture({active:true});await active.prepareOffline();
  assert(!active.calls.some(c=>['start_match','bf_ranked_start'].includes(c[0])));assert.match(active.notices[0].message,/Resume your active match/);
  const failed=fixture({startError:true});await failed.prepareOffline();
  assert.equal(failed.locations.length,0);assert.equal(failed.notices[0].tone,'error');assert.equal(failed.deps.startLocked.current,false);
  const preparation=fixture({prepareError:true});await preparation.prepareOffline();
  assert.deepEqual(preparation.locations,['/battle?match=fresh-match&deck=chosen-deck&mode=1v1&difficulty=normal']);
  assert.equal(preparation.calls.filter(c=>['start_match','bf_ranked_start'].includes(c[0])).length,1);
  assert.equal(preparation.notices[0].tone,'error');
  console.log('PASS: Ranked-only setup starts each format with the chosen deck; invalid/busy states, active-match protection and saved-match fallback work.');
}
main().catch(error=>{console.error(error);process.exitCode=1});
