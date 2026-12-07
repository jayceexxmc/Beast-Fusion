// Uses the real hooks and Web Audio in an isolated, unauthenticated browser tab.
// No accounts, gameplay RPCs, rewards or shared settings are changed.
const assert = require('node:assert/strict');
const { browserTab } = require('./browser-test-tools.cjs');
const port = Number(process.env.AUDIO_QA_PORT || 9235);
let target, browser;
async function update(value) {
  await browser.evaluate(`window.audioQa.update(${JSON.stringify(value)})`);
  await browser.sleep(120);
}
const count = () => browser.evaluate('window.audioQa.nodes');
async function main() {
  target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json();
  browser = await browserTab(target.id, port);
  await browser.cmd('Storage.clearDataForOrigin', { origin: 'http://127.0.0.1', storageTypes: 'all' });
  await browser.navigate('/login');
  await browser.wait('document.readyState==="complete"');
  await browser.evaluate(`(async()=>{
    const reactModule=await import('/node_modules/.vite/deps/react.js'),React=reactModule.default??reactModule;
    const domModule=await import('/node_modules/.vite/deps/react-dom_client.js'),{createRoot}=domModule.default??domModule;
    const hooks=await import('/src/components/game-audio.tsx');
    const events=await import('/src/lib/game-sound-events.ts');
    const audio=await import('/src/lib/game-audio.ts');
    if(!audio.gameSoundsEnabled())throw Error('Fresh devices must default to sounds on');
    audio.setGameSoundsEnabled(false);
    const qa=window.audioQa={nodes:0,stops:0,mediaPlays:0,key:'audio-test-'+crypto.randomUUID(),active:true,won:false,lost:false,
      kind:'card',snapshot:{step:1,game:'youknow',players:[],self_hand:[],deck_count:80},audio};
    const playMedia=HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play=function(...args){const result=playMedia.apply(this,args);result.then(()=>qa.mediaPlays++).catch(()=>{});return result};
    for(const method of ['createOscillator','createBufferSource']){
      const original=AudioContext.prototype[method];
      AudioContext.prototype[method]=function(...args){
        const source=original.apply(this,args),start=source.start.bind(source),stop=source.stop.bind(source);
        source.start=(...a)=>{qa.nodes++;return start(...a)};
        source.stop=(...a)=>{if(a.length===0)qa.stops++;return stop(...a)};
        return source;
      };
    }
    const host=document.createElement('div');host.id='audio-qa-root';
    host.style.cssText='position:fixed;top:0;left:0;z-index:999999;background:white;padding:16px';
    document.body.append(host);const root=createRoot(host);
    function Harness(){
      hooks.useSoundEvents(qa.key,qa.snapshot,qa.kind==='chess'?events.chessSoundEvents:qa.kind==='checkers'?events.checkersSoundEvents:qa.kind==='quiz'?events.quizSoundEvents:events.cardSoundEvents);
      hooks.useGameVictory(qa.key,qa.won,qa.active);
      hooks.useGameDefeat(qa.key,qa.lost,qa.active);
      return React.createElement(hooks.GameSoundToggle);
    }
    qa.update=value=>{Object.assign(qa,value);root.render(React.createElement(Harness))};
    qa.showMusic=async key=>{const {ArenaAudioControls}=await import('/src/components/arena-audio.tsx');root.render(React.createElement(ArenaAudioControls,{key}))};
    qa.update({});
  })()`);
  await browser.wait('!!document.querySelector("#audio-qa-root button")');
  await update({ snapshot: { game:'youknow', step: 2, players: [], self_hand: [], deck_count: 79 } });
  assert.equal(await count(), 0, 'Muted events remain silent');
  const point = await browser.evaluate(`(()=>{const r=document.querySelector('#audio-qa-root button').getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2}})()`);
  await browser.cmd('Input.dispatchMouseEvent', { type: 'mousePressed', button: 'left', clickCount: 1, ...point });
  await browser.cmd('Input.dispatchMouseEvent', { type: 'mouseReleased', button: 'left', clickCount: 1, ...point });
  await browser.wait('!!window.audioQa.audio.activeGameAudioContext()');
  assert.equal(await count(), 0, 'Enabling does not replay old events');
  await update({ snapshot: { game:'youknow', step: 3, players: [], self_hand: [], deck_count: 78 } });
  assert((await count()) >= 2, 'Real card brush and tap sources started');
  const cards = await count();
  await update({ snapshot: { game:'youknow', step: 2, players: [], self_hand: [], deck_count: 79 } });
  await update({ snapshot: { game:'youknow', step: 3, players: [], self_hand: [], deck_count: 78 } });
  assert.equal(await count(), cards, 'Stale and duplicate snapshots stay silent');
  await update({ key: 'chess-'+Date.now(), kind: 'chess', snapshot: [] });
  await update({ snapshot: ['e4','dxe4'] });
  assert((await count()) > cards + 5, 'Chess slide, placement and soft capture');
  const chess = await count();
  await update({ key: 'checkers-'+Date.now(), kind: 'checkers', snapshot: [] });
  await update({ snapshot: [{ path: [9,18,27], captures: [14,23] }] });
  assert((await count()) >= chess + 6, 'Every double-jump hop and landing sounds');
  await update({ key: 'quiz-'+Date.now(), kind: 'quiz', snapshot: { score:0,wrong_answers:0,question:{id:'one'},feedback:null } });
  const quiz = await count();
  await update({ snapshot: { score:1,wrong_answers:0,question:{id:'one'},feedback:{is_correct:true} } });
  assert.equal(await count(), quiz+3, 'Correct answer ding');
  await update({ snapshot: { score:1,wrong_answers:0,question:{id:'two'},feedback:null } });
  await update({ snapshot: { score:1,wrong_answers:1,question:{id:'two'},feedback:{is_correct:false} } });
  assert.equal(await count(), quiz+5, 'Incorrect answer buzzer');
  const beforeWin = await count();
  await update({ won:true,active:false });
  const won = await count();
  assert(won >= beforeWin+13, 'Brass victory fanfare');
  await update({ won:true });
  assert.equal(await count(),won,'Repeated results do not replay fanfare');
  await update({ key:'historical-'+Date.now(),won:true,active:false });
  assert.equal(await count(),won,'Historical result is silent');
  await update({ key:'loss-'+Date.now(),won:false,lost:false,active:true });
  const beforeLoss=await count();
  await update({ lost:true,active:false });
  const lost=await count();
  assert.equal(lost,beforeLoss+11,'Descending defeat theme plays for a newly lost game');
  await update({ lost:true });
  assert.equal(await count(),lost,'Repeated losses do not replay the theme');
  await update({ key:'historical-loss-'+Date.now(),lost:true,active:false });
  assert.equal(await count(),lost,'Historical losses are silent');
  await update({ key:'draw-'+Date.now(),lost:false,active:true });
  await update({ active:false });
  assert.equal(await count(),lost,'Draws do not trigger a losing theme');
  await update({ key:'muted-loss-'+Date.now(),active:true });
  await browser.evaluate(`audioQa.audio.setGameSoundsEnabled(false)`);
  assert((await browser.evaluate('audioQa.stops'))>0,'Mute immediately stops active and scheduled sources');
  await update({ lost:true,active:false });
  assert.equal(await count(),lost,'Muted losses remain silent');
  await browser.evaluate(`audioQa.audio.setGameSoundsEnabled(true); audioQa.audio.unlockGameAudio()`);
  await browser.wait('!!audioQa.audio.activeGameAudioContext()');
  const rms = await browser.evaluate(`(async()=>{
    const ctx=audioQa.audio.activeGameAudioContext(),analyser=ctx.createAnalyser();
    const silent=ctx.createGain();silent.gain.value=0;
    audioQa.audio.gameAudioDestination(ctx).connect(analyser);analyser.connect(silent).connect(ctx.destination);
    audioQa.audio.playGameSound('defeat');
    let peak=0;const started=ctx.currentTime;
    for(let i=0;i<8;i++){
      await new Promise(r=>setTimeout(r,50));
      const samples=new Float32Array(analyser.fftSize);analyser.getFloatTimeDomainData(samples);
      peak=Math.max(peak,Math.sqrt(samples.reduce((sum,n)=>sum+n*n,0)/samples.length));
    }
    analyser.disconnect();silent.disconnect();
    return {peak,elapsed:ctx.currentTime-started,state:ctx.state};
  })()`);
  assert(rms.peak>0.00001,'Audio output contains a non-silent waveform: '+JSON.stringify(rms));
  const capture=await browser.evaluate(`(()=>{
    const ctx=audioQa.audio.activeGameAudioContext(),original=ctx.createOscillator,notes=[];
    ctx.createOscillator=function(){
      const source=original.call(this),note={hz:0,type:'',at:0,end:0};
      const frequency=source.frequency.setValueAtTime.bind(source.frequency);
      source.frequency.setValueAtTime=(hz,time)=>{note.hz=hz;note.type=source.type;return frequency(hz,time)};
      const start=source.start.bind(source),stop=source.stop.bind(source);
      source.start=time=>{note.at=time;return start(time)};
      source.stop=time=>{note.end=time;return stop(time)};
      notes.push(note);return source;
    };
    try{audioQa.audio.playGameSound('capture')}finally{ctx.createOscillator=original}
    return notes.map(n=>({hz:n.hz,type:n.type,duration:Math.round((n.end-n.at)*1000)}));
  })()`);
  assert.deepEqual(capture,[
    {hz:440,type:'sine',duration:180},{hz:660,type:'sine',duration:160},
  ],'Chess captures use brief, rounded low-pitched notes instead of the metallic clang');
  const victoryGains=await browser.evaluate(`(()=>{
    const ctx=audioQa.audio.activeGameAudioContext(),original=ctx.createGain,peaks=[];
    ctx.createGain=function(){
      const gain=original.call(this),ramp=gain.gain.linearRampToValueAtTime.bind(gain.gain);
      gain.gain.linearRampToValueAtTime=(value,time)=>{peaks.push(value);return ramp(value,time)};
      return gain;
    };
    try{audioQa.audio.playGameSound('victory')}finally{ctx.createGain=original}
    return peaks;
  })()`);
  const originalVictoryGains=[...Array.from({length:5},()=>[.13,.035]).flat(),.055,.055,.055];
  assert.equal(victoryGains.length,originalVictoryGains.length);
  victoryGains.forEach((gain,index)=>assert(Math.abs(gain-originalVictoryGains[index]*.6)<1e-12,'Every fanfare voice must be exactly 40% quieter'));
  const cardCues=await browser.evaluate(`(async()=>{
    const {cardSoundEvents}=await import('/src/lib/game-sound-events.ts');
    return ['blackjack','youknow'].map(game=>{
      const before={game,step:1,players:[{seat:0,count:1}],deck_count:80,dealer:[],discard:[]};
      const after={...before,step:2,players:[{seat:0,count:2}],deck_count:79,dealer:[{id:'dealer-card'}],discard:[{id:'played-card'}]};
      return cardSoundEvents(before,after).map(event=>event.sound);
    });
  })()`);
  assert.deepEqual(cardCues,[['soft-card','soft-card'],['soft-card','soft-card']],'Blackjack hits/deals and YouKnow plays/draws use the same soft paper effect');
  const softness=await browser.evaluate(`(async()=>{
    const audio=audioQa.audio;
    audio.setGameSoundsEnabled(false);audio.setGameSoundsEnabled(true);audio.unlockGameAudio();
    const ctx=audio.activeGameAudioContext(),analyser=ctx.createAnalyser(),silent=ctx.createGain();
    silent.gain.value=0;const destination=audio.gameAudioDestination(ctx);
    destination.connect(analyser);analyser.connect(silent).connect(ctx.destination);
    async function measure(sound, samples=14){
      await new Promise(r=>setTimeout(r,100));
      audio.playGameSound(sound);
      let peak=0;
      for(let i=0;i<samples;i++){
        await new Promise(r=>setTimeout(r,25));
        const data=new Float32Array(analyser.fftSize);analyser.getFloatTimeDomainData(data);
        peak=Math.max(peak,Math.sqrt(data.reduce((sum,n)=>sum+n*n,0)/data.length));
      }
      return peak;
    }
    const original=await measure('card'),soft=await measure('soft-card');
    const slide=await measure('slide'),place=await measure('place'),jump=await measure('jump'),capture=await measure('capture');
    const trophyReward=await measure('trophy-reward',36);
    destination.disconnect(analyser);analyser.disconnect();silent.disconnect();
    return {original,soft,slide,place,jump,capture,trophyReward};
  })()`);
  assert(softness.soft>0.00001,'Soft paper sound remains audible');
  assert(softness.soft<softness.original*.6,'YouKnow effect must be substantially quieter: '+JSON.stringify(softness));
  for(const sound of ['slide','place','jump','capture']){
    assert(softness[sound]>0.00001,sound+' remains audible');
    assert(softness[sound]<softness.original*.6,sound+' must stay soft: '+JSON.stringify(softness));
  }
  assert(softness.trophyReward>0.00001,'Trophy treasure reward effect remains audible');
  console.log('Measured card sound levels:',JSON.stringify(softness));
  const beforeHidden = await count();
  await browser.evaluate(`Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'));audioQa.audio.playGameSound('victory')`);
  assert.equal(await count(),beforeHidden,'Hidden tab does not start sounds');
  await browser.evaluate(`delete document.hidden;document.dispatchEvent(new Event('visibilitychange'));audioQa.audio.setGameSoundsEnabled(false)`);
  assert.equal(await browser.evaluate("localStorage.getItem('bf:game-sfx')"),'false','Device mute preference saved');
  const beforeMusic = await count();
  await browser.evaluate('audioQa.showMusic("fresh")');
  await browser.wait("[...document.querySelectorAll('#audio-qa-root button')].some(e=>e.textContent==='Music on'&&e.getAttribute('aria-pressed')==='true')");
  await browser.cmd('Input.dispatchMouseEvent', { type:'mousePressed',button:'left',clickCount:1,x:4,y:4 });
  await browser.cmd('Input.dispatchMouseEvent', { type:'mouseReleased',button:'left',clickCount:1,x:4,y:4 });
  await browser.wait(`audioQa.nodes>${beforeMusic}||audioQa.mediaPlays>0`);
  await browser.click("#audio-qa-root .arena-audio>button");
  assert.equal(await browser.evaluate("localStorage.getItem('bf:arena-music')"),'false','Music mute preference saved');
  await browser.evaluate('audioQa.showMusic("muted")');
  await browser.wait("[...document.querySelectorAll('#audio-qa-root button')].some(e=>e.textContent==='Music off'&&e.getAttribute('aria-pressed')==='false')");
  assert.equal(await browser.evaluate('audioQa.audio.gameSoundsEnabled()'),false,'Saved effects mute remains unchanged');
  console.log('Browser audio passed: trusted activation, matching soft Blackjack/YouKnow cards, quiet chess capture waveform, victory gain reduced exactly 40%, other board/quiz cues, non-silent defeat waveform, win/loss deduplication, draws and history silent, mute and hidden-tab suppression.');
}
main().catch(error=>{console.error(error.message);process.exitCode=1}).finally(async()=>{
  browser?.close();
  if(target)await fetch(`http://127.0.0.1:${port}/json/close/${target.id}`);
});
