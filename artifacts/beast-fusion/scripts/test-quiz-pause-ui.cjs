// Real quiz screen with isolated presentation fixtures; no authentication bypass.
const assert=require('node:assert/strict'),fs=require('node:fs');
const {browserTab}=require('./browser-test-tools.cjs');
const port=Number(process.env.BROWSER_PORT||9235);
(async()=>{
 let b,target;
 try{
  target=await(await fetch(`http://127.0.0.1:${port}/json/new?about:blank`,{method:'PUT'})).json();
  b=await browserTab(target.id,port);
  await b.navigate('/login');
  // Wait for the app's own createRoot before replacing its DOM in this fixture.
  await b.wait("!!document.querySelector('#root input[type=password]')");
  await b.evaluate(`(async()=>{
   const React=(await import('/node_modules/.vite/deps/react.js')).default;
   const dom=await import('/node_modules/.vite/deps/react-dom_client.js'),{createRoot}=dom.default??dom;
   const {AnimalArtQuizScreen}=await import('/src/components/animal-art-quiz-screen.tsx');
   const host=document.createElement('main');document.body.replaceChildren(host);const root=createRoot(host);
   window.quizPauses=0;window.quizResumes=0;
   window.quizShow=(status,endReason=null)=>root.render(React.createElement(AnimalArtQuizScreen,{
    status,endReason,question:{id:'fixture',imageUrl:null,artSeed:3,element:'Air',species:'Tawny Owl',options:[1,2,3,4].map(i=>({id:String(i),name:'Animal '+i}))},
    feedback:window.quizFeedback||null,score:19,wrongAnswers:0,bestScore:19,secondsRemaining:7,
    leaderboard:[],ownPosition:null,leaderboardUpdatedAt:null,weekLabel:'This UTC week',
    loading:false,busy:false,error:'',
    onPause:()=>{window.quizPauses++;quizShow('paused')},
    onResume:()=>{window.quizResumes++;quizShow('playing')},
    onStart:()=>quizShow('playing'),onRestart:()=>quizShow('playing'),
    onExit:()=>{},onAnswer:id=>{
     window.quizLastAnswer=id;
     window.quizFeedback={selectedId:id,correctId:'1',isCorrect:id==='1',correctName:'Animal 1',accountXp:2,coins:2,milestoneBonus:false};
     quizShow('playing');
    },onRefreshLeaderboard:()=>{}
   }));
   window.quizShow('playing');
  })()`);
  const distribution=await b.evaluate(`(async()=>{
   const {quizDisplayOptions}=await import('/src/lib/quiz-options.ts');
   const original=[{id:'1'},{id:'2'},{id:'3'},{id:'4'}],counts=[0,0,0,0];
   for(let i=0;i<256;i++){
    const id=crypto.randomUUID(),first=quizDisplayOptions(id,original),again=quizDisplayOptions(id,original);
    if(JSON.stringify(first)!==JSON.stringify(again)||new Set(first.map(o=>o.id)).size!==4)throw Error('Invalid or unstable shuffle');
    counts[first.findIndex(o=>o.id==='1')]++;
   }
   if(original.map(o=>o.id).join('')!=='1234')throw Error('Input options mutated');
   return counts;
  })()`);
  assert(distribution.every(count=>count>0),'Existing first-correct offline questions display the answer in all four positions');
  await b.wait("document.querySelectorAll('.aaq-options button').length===4");
  const order=()=>b.evaluate("Array.from(document.querySelectorAll('.aaq-options button')).map(e=>({testid:e.dataset.testid,id:e.textContent.match(/Animal ([1-4])/)[1]}))");
  const before=await order(),firstId=before[0].id;
  await b.evaluate("window.dispatchEvent(new KeyboardEvent('keydown',{key:'1',bubbles:true}))");
  await b.wait("!!window.quizFeedback");
  assert.equal(await b.evaluate('quizLastAnswer'),firstId,'Keyboard 1 selects displayed choice 1');
  assert.deepEqual(await order(),before,'Feedback never changes choice positions');
  await b.evaluate("window.quizFeedback=null;quizShow('playing')");
  await b.wait("Array.from(document.querySelectorAll('.aaq-options button')).every(e=>!e.disabled)");
  await b.click('[data-testid='+before[2].testid+']');
  assert.equal(await b.evaluate('quizLastAnswer'),before[2].id,'Pointer selection retains the displayed answer ID');
  await b.evaluate("window.quizFeedback=null;quizShow('playing')");
  await b.wait("Array.from(document.querySelectorAll('.aaq-options button')).every(e=>!e.disabled)");
  fs.mkdirSync('generated-artifacts/quiz-pause',{recursive:true});
  await b.evaluate("document.querySelector('.aaq-options').scrollIntoView({block:'center'})");
  const choicesShot=await b.cmd('Page.captureScreenshot',{format:'jpeg',quality:85});
  fs.writeFileSync('generated-artifacts/quiz-pause/shuffled-choices-390.jpg',Buffer.from(choicesShot.data,'base64'));
  for(let i=0;i<8;i++){
   await b.click('[data-testid=button-animalquiz-pause]');
   await b.wait("!!document.querySelector('[data-testid=button-animalquiz-resume]')");
   await b.click('[data-testid=button-animalquiz-resume]');
  }
  assert.deepEqual(await b.evaluate('[quizPauses,quizResumes]'),[8,8]);
  fs.mkdirSync('generated-artifacts/quiz-pause',{recursive:true});
  for(const width of [390,1280]){
   await b.cmd('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:width<600});
   await b.evaluate("quizShow('ended','pause_flag')");
   await b.wait("!!document.querySelector('.aaq-ended')");
   const text=await b.evaluate("document.querySelector('.aaq-ended').innerText");
   assert.equal(await b.evaluate("!!document.querySelector('vite-error-overlay, replit-error-overlay')"),false);
   assert(!/integrity|pause pattern|manipulat/i.test(text));
   assert(text.includes('19')&&text.includes('earlier correct answers remain'));
   assert.equal(await b.evaluate('document.documentElement.scrollWidth>innerWidth+1'),false);
   const shot=await b.cmd('Page.captureScreenshot',{format:'jpeg',quality:85});
   fs.writeFileSync('generated-artifacts/quiz-pause/legacy-result-'+width+'.jpg',Buffer.from(shot.data,'base64'));
  }
  console.log('PASS actual quiz screen: all four shuffled answer positions for legacy packs, stable feedback/rerenders, keyboard and pointer answer IDs, repeated pause/resume, historical results, retained score, phone/desktop bounds.');
 }finally{b?.close();if(target)await fetch('http://127.0.0.1:'+port+'/json/close/'+target.id).catch(()=>{});}
})().catch(e=>{console.error(e.message);process.exitCode=1});
