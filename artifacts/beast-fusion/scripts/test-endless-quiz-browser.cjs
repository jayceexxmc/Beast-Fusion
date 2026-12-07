const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const fs=require('node:fs');
const {browserTab}=require('./browser-test-tools.cjs');
(async()=>{
 let browser,target;
 const uid=randomUUID();
 const setup=`(async()=>{
  const React=(await import('/node_modules/.vite/deps/react.js')).default;
  const dom=await import('/node_modules/.vite/deps/react-dom_client.js');
  const {createRoot}=dom.default??dom;
  const {requireDb}=await import('/src/lib/beast-db.ts');
  const {AnimalArtQuizPage}=await import('/src/pages/animal-art-quiz.tsx');
  const store=await import('/src/lib/offline-minigame-store.ts');
  const helpers=await import('/src/lib/offline-quiz-progress.ts');
  const db=requireDb(),uid=${JSON.stringify(uid)},now=new Date().toISOString();
  window.qa={errors:[],calls:[],notices:[],store,helpers,uid};
  addEventListener('error',e=>qa.errors.push(e.message));
  addEventListener('unhandledrejection',e=>qa.errors.push(String(e.reason)));
  const questions=Array.from({length:20},(_,i)=>{
   const options=Array.from({length:4},(_,j)=>({id:crypto.randomUUID(),name:j===0?'Right '+i:'Wrong '+i+'-'+j}));
   return{id:crypto.randomUUID(),options,correct_id:options[0].id,correct_name:options[0].name,art_path:null,art_seed:i,element:'Air',species:'fixture',deadline_at:null};
  });
  const ready={run:null,status:'ready',score:0,wrong_answers:0,best_score:0,end_reason:null,question:null,feedback:null,server_time:now};
  const run={id:crypto.randomUUID(),week_start:'2026-10-12',started_at:now,status:'playing',score:0,wrong_answers:0,pause_total:0,end_reason:null,manipulation_flag:false};
  qa.pack={offline_session_id:crypto.randomUUID(),run_id:run.id,expires_at:new Date(Date.now()+86400000).toISOString(),questions,state:{...ready,run,status:'playing'}};
  db.auth.getSession=async()=>({data:{session:{user:{id:uid},access_token:'fixture-only'}},error:null});
  db.rpc=async(name)=>name==='bf_minigame_weekly'?{data:{week_start:'2026-10-12',leaderboard:[],own:{position:null,wins:0,score:0}},error:null}:{data:null,error:{message:'Unexpected fixture RPC '+name}};
  const originalFetch=window.fetch.bind(window);
  window.fetch=async(input,init)=>{
   const url=String(input?.url??input);
   if(!url.includes('/api/beast/animal-quiz/'))return originalFetch(input,init);
   const action=url.split('/').at(-1);qa.calls.push(action);
   if(action==='state')return Response.json(ready);
   if(action==='offline_prepare')return Response.json(qa.pack);
   throw new Error('Unexpected quiz request '+action);
  };
  document.querySelector('#root').remove();
  const node=document.createElement('div');node.id='quiz-fixture';document.body.append(node);
  createRoot(node).render(React.createElement(AnimalArtQuizPage,{refresh:()=>{},notify:(text)=>qa.notices.push(text)}));
  qa.saved=async()=>(await store.listOfflineSessions(uid,'animal-quiz')).find(s=>s.status!=='synced');
 })()`;
 try{
  target=await(await fetch('http://127.0.0.1:9235/json/new?about:blank',{method:'PUT'})).json();
  browser=await browserTab(target.id,9235);
  await browser.cmd('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  const mount=async()=>{
   await browser.navigate('/login');
   await browser.wait("!!document.querySelector('#root input[type=password]')");
   await browser.evaluate(setup);
  };
  await mount();
  await browser.wait("!!document.querySelector('[data-testid=button-animalquiz-start]:not(:disabled)')");
  await browser.click('[data-testid=button-animalquiz-start]');
  for(let i=0;i<22;i++){
   await browser.wait("!!document.querySelector('[data-testid=button-animalquiz-answer-1]:not(:disabled)')");
   const testId=await browser.evaluate(`(async()=>{
    const saved=await qa.saved(),q=qa.helpers.offlineQuizQuestion(saved.payload);
    const button=[...document.querySelectorAll('button[data-testid^=button-animalquiz-answer-]')].find(b=>b.textContent.includes(q.correct_name));
    return button?.dataset.testid;
   })()`);
   assert(testId,`Correct option missing on turn ${i+1}`);
   await browser.click(`[data-testid="${testId}"]`);
   await browser.wait(`document.querySelector('[data-testid=text-animalquiz-score]')?.textContent==='${i+1}'`);
  }
  await browser.wait("!!document.querySelector('[data-testid=button-animalquiz-answer-1]:not(:disabled)')");
  let saved=await browser.evaluate('(async()=>{const s=await qa.saved();return{status:s.state.status,score:s.state.score,index:s.payload.index,result:qa.helpers.offlineQuizResult(s.payload),calls:qa.calls,errors:qa.errors}})()');
  assert.equal(saved.status,'playing');assert.equal(saved.score,22);assert.equal(saved.index,22);
  assert.equal(saved.result.answered_count,22);assert.deepEqual(saved.result.wrong_answers,[]);
  assert(!saved.calls.includes('offline_complete'),'The pool boundary must not submit or end the run');
  assert.deepEqual(saved.errors,[]);
  await mount(); // A new document must restore IndexedDB, not surviving old DOM.
  await browser.wait("document.querySelector('[data-testid=text-animalquiz-score]')?.textContent==='22'");
  saved=await browser.evaluate('(async()=>{const s=await qa.saved();return{index:s.payload.index,summary:s.payload.answerSummary,calls:qa.calls}})()');
  assert.equal(saved.index,22);assert.equal(saved.summary.answered_count,22);
  assert(!saved.calls.includes('offline_prepare'),'Resume must not create another rewarded session');
  const bulk=await browser.evaluate(`(async()=>{
   const {recordOfflineQuizAnswer,offlineQuizQuestion,offlineQuizResult}=qa.helpers;
   const saved=await qa.saved();let p={questions:saved.payload.questions,answers:[],index:0};
   for(let i=0;i<100000;i++){p=recordOfflineQuizAnswer(p,offlineQuizQuestion(p).correct_id);p={...p,index:p.index+1};}
   const bytes=JSON.stringify(offlineQuizResult(p)).length;
   const legacy={questions:p.questions,answers:p.questions.map(q=>({question_id:q.id,choice_id:q.correct_id})),index:20};
   const migrated=recordOfflineQuizAnswer(legacy,offlineQuizQuestion(legacy).correct_id);
   return{count:p.answerSummary.answered_count,bytes,migrated:migrated.answerSummary.answered_count};
  })()`);
  assert.equal(bulk.count,100000);assert(bulk.bytes<100);assert.equal(bulk.migrated,21);
  fs.mkdirSync('generated-artifacts/endless-quiz',{recursive:true});
  const capture=await browser.cmd('Page.captureScreenshot',{format:'jpeg',quality:75});
  fs.writeFileSync('generated-artifacts/endless-quiz/mobile.jpg',Buffer.from(capture.data,'base64'));
  console.log('PASS actual quiz: 22 correct answers continue past the pack boundary, no completion request; new-document restore resumes turn 23. PASS 100,000-answer bounded summary and legacy active-run conversion.');
 }catch(e){if(browser)console.error(await browser.evaluate('({body:document.body.innerText.slice(-1800),errors:window.qa?.errors,calls:window.qa?.calls})').catch(()=>null));throw e;}
 finally{if(browser)await browser.close();if(target)await fetch('http://127.0.0.1:9235/json/close/'+target.id).catch(()=>{});}
})().catch(e=>{console.error(e);process.exitCode=1;});
