// Actual controls and Web Audio; isolated soundtrack responses, no accounts or data writes.
const assert = require('node:assert/strict'), fs = require('node:fs');
const { browserTab, sleep } = require('./browser-test-tools.cjs');
let browser, target, customArena = false;
const install = async () => browser.evaluate(`(async()=>{
  const rm=await import('/node_modules/.vite/deps/react.js'),React=rm.default??rm;
  const dm=await import('/node_modules/.vite/deps/react-dom_client.js'),{createRoot}=dm.default??dm;
  const {SiteMusic}=await import('/src/components/site-music.tsx');
  const {ArenaAudioControls}=await import('/src/components/arena-audio.tsx');
  const state=await import('/src/lib/music-state.ts'),sfx=await import('/src/lib/game-audio.ts');
  const qa=window.volumeQa={state,sfx,outputs:[],mode:'',media:[]};
  const original=AudioNode.prototype.connect;
  AudioNode.prototype.connect=function(target,...args){
    if(this instanceof GainNode&&!this.qaSink&&target===this.context.destination)qa.outputs.push(this);
    return original.call(this,target,...args);
  };
  qa.energy=output=>{
    if(!output.qaAnalyser){
      output.qaAnalyser=output.context.createAnalyser();output.qaAnalyser.fftSize=1024;
      const sink=output.context.createGain();sink.qaSink=true;sink.gain.value=0;
      output.connect(output.qaAnalyser).connect(sink).connect(output.context.destination);
    }
    const samples=new Float32Array(1024);output.qaAnalyser.getFloatTimeDomainData(samples);
    return Math.sqrt(samples.reduce((sum,x)=>sum+x*x,0)/samples.length);
  };
  class Media extends EventTarget{
    constructor(src=''){super();this.src=src;this.currentTime=4;this.duration=10;this.volume=1;this.plays=0;this.paused=true;qa.media.push(this)}
    play(){this.plays++;this.paused=false;return Promise.resolve()}pause(){this.paused=true}load(){}removeAttribute(){this.src=''}
  }
  qa.Media=Media;
  const host=document.createElement('div');host.id='volume-qa';host.style='position:fixed;inset:0;z-index:999999;background:#17392c;color:white;padding:16px;overflow:auto';document.body.append(host);
  const root=createRoot(host);
  qa.render=()=>root.render(React.createElement('div',null,React.createElement('button',{id:'volume-unlock',className:'btn'},'Audio check'),React.createElement(SiteMusic),qa.mode?React.createElement(ArenaAudioControls,{key:qa.mode}):null));
  qa.render();
})()`);
async function volume(value) {
  await browser.fill('[data-testid=music-volume-slider]', String(value));
  await browser.wait(`[...document.querySelectorAll('[data-testid=music-volume-slider]')].every(e=>e.value==='${value}')`);
  await sleep(140);
}
async function run() {
  try {
    target = await (await fetch('http://127.0.0.1:9235/json/new?about:blank', { method: 'PUT' })).json();
    browser = await browserTab(target.id, 9235);
    await browser.cmd('Storage.clearDataForOrigin', { origin: 'http://127.0.0.1', storageTypes: 'all' });
    browser.route(async ({ requestId, request }) => {
      let data = null;
      if (request.method !== 'OPTIONS') {
        if (request.url.includes('bf_arena_music_get') && customArena) data = { path: 'qa/volume.mp3', name: 'Volume fixture' };
        if (request.url.includes('/object/sign/')) data = { signedURL: '/object/sign/arena-music/qa/volume.mp3?token=fixture' };
      }
      await browser.cmd('Fetch.fulfillRequest', { requestId, responseCode: 200,
        responseHeaders: [{ name: 'Content-Type', value: 'application/json' }, { name: 'Access-Control-Allow-Origin', value: '*' },
          { name: 'Access-Control-Allow-Headers', value: Object.entries(request.headers).find(([key]) => key.toLowerCase() === 'access-control-request-headers')?.[1] || '*' },
          { name: 'Access-Control-Allow-Methods', value: 'POST,OPTIONS' }],
        body: Buffer.from(JSON.stringify(data)).toString('base64') });
    });
    await browser.cmd('Fetch.enable', { patterns: [{ urlPattern: '*bf_home_music_get*' }, { urlPattern: '*bf_arena_music_get*' }, { urlPattern: '*storage/v1/object/sign/arena-music/*' }] });
    await browser.navigate('/login'); await browser.wait('document.readyState==="complete"'); await install();
    await browser.wait("!!document.querySelector('[data-testid=music-volume-slider]')");
    assert.equal(await browser.evaluate('volumeQa.state.musicVolume()'), 1, 'Preserve existing mix by default');
    const point = await browser.evaluate("(()=>{const r=document.querySelector('#volume-unlock').getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2}})()");
    await browser.cmd('Input.dispatchMouseEvent', { type: 'mousePressed', button: 'left', clickCount: 1, ...point });
    await browser.cmd('Input.dispatchMouseEvent', { type: 'mouseReleased', button: 'left', clickCount: 1, ...point });
    await browser.wait("document.querySelector('[data-testid=site-music]').dataset.playing==='true'&&volumeQa.outputs.length>0");
    await browser.evaluate('volumeQa.energy(volumeQa.outputs[0])');
    await browser.wait('volumeQa.energy(volumeQa.outputs[0])>0.00001', 8000).catch(async () => {
      const diagnostic = await browser.evaluate('({outputs:volumeQa.outputs.length,state:volumeQa.outputs[0].context.state,time:volumeQa.outputs[0].context.currentTime,gain:volumeQa.outputs[0].gain.value,energy:volumeQa.energy(volumeQa.outputs[0])})');
      throw Error('Browsing signal not observed: ' + JSON.stringify(diagnostic));
    });
    await volume(0);
    assert(await browser.evaluate('volumeQa.energy(volumeQa.outputs[0])<0.000001'), 'Zero silences browsing music');
    await volume(30);
    assert.equal(await browser.evaluate('document.querySelector("[data-testid=site-music] audio").volume'), .06);
    await browser.evaluate(`(async()=>{
      const {SiteMusicPlayer}=await import('/src/lib/site-music-player.ts');
      const media=new volumeQa.Media(),engine=new SiteMusicPlayer(media,()=>{});
      engine.setTrack('fixture.mp3');engine.setActive(true);engine.unlock();await Promise.resolve();
      engine.setVolume(.4);
      if(Math.abs(media.volume-.08)>1e-8||media.currentTime!==4||media.plays!==1)throw Error('Uploaded browsing volume restarted or sought the track');
      engine.setVolume(0);if(media.volume!==0)throw Error('Uploaded browsing mute failed');engine.dispose();
    })()`);
    await browser.evaluate("volumeQa.mode='builtin';volumeQa.render()");
    await browser.wait("document.querySelectorAll('[data-testid=music-volume-slider]').length===2&&volumeQa.outputs.length===2");
    await browser.evaluate('volumeQa.energy(volumeQa.outputs[1])'); await sleep(150);
    assert(await browser.evaluate('volumeQa.energy(volumeQa.outputs[1])>0.000001'), 'Built-in Arena music has a real signal');
    await volume(0);
    assert(await browser.evaluate('volumeQa.energy(volumeQa.outputs[1])<0.000001'), 'Zero silences Arena music');
    assert.equal(await browser.evaluate('volumeQa.sfx.gameSoundsEnabled()'), true, 'Music slider leaves effects preference unchanged');
    await browser.evaluate('volumeQa.sfx.unlockGameAudio()');
    await browser.wait('!!volumeQa.sfx.activeGameAudioContext()');
    await browser.evaluate("volumeQa.effectBus=volumeQa.sfx.gameAudioDestination(volumeQa.sfx.activeGameAudioContext());volumeQa.energy(volumeQa.effectBus);volumeQa.sfx.playGameSound('victory')");
    await sleep(120);
    assert(await browser.evaluate('volumeQa.energy(volumeQa.effectBus)>0.000001'), 'Effects still produce sound at zero music volume');
    customArena = true;
    await volume(40);
    await browser.evaluate("window.Audio=volumeQa.Media;volumeQa.mode='custom';volumeQa.render()");
    await browser.wait('volumeQa.media.some(e=>e.src.includes("/object/sign/")&&e.plays===1)');
    await volume(75);
    assert(await browser.evaluate('Math.abs(volumeQa.media.at(-1).volume-.165)<1e-8&&volumeQa.media.at(-1).plays===1'), 'Uploaded Arena volume updates without restarting');
    await browser.evaluate("localStorage.setItem('bf:music-volume','.42');window.dispatchEvent(new StorageEvent('storage',{key:'bf:music-volume',newValue:'.42'}))");
    await browser.wait("[...document.querySelectorAll('[data-testid=music-volume-slider]')].every(e=>e.value==='42')");
    await volume(37);
    for (const width of [320, 390, 1440]) {
      await browser.cmd('Emulation.setDeviceMetricsOverride', { width, height: 844, deviceScaleFactor: 1, mobile: width < 700 });
      await sleep(150);
      assert(await browser.evaluate("[...document.querySelectorAll('.music-volume-control')].every(e=>{const r=e.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth})"), 'Controls fit viewport');
    }
    await browser.evaluate('volumeQa.state.setMusicEnabled(false)');
    await browser.navigate('/login'); await browser.wait('document.readyState==="complete"'); await install();
    await browser.wait("document.querySelector('[data-testid=music-volume-slider]')?.value==='37'");
    assert.equal(await browser.evaluate('volumeQa.state.musicEnabled()'), false, 'Volume does not override saved mute');
    await browser.cmd('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    const image = await browser.cmd('Page.captureScreenshot', { format: 'jpeg', quality: 80 });
    fs.mkdirSync('generated-artifacts/music-volume-qa', { recursive: true });
    fs.writeFileSync('generated-artifacts/music-volume-qa/controls.jpg', Buffer.from(image.data, 'base64'));
    console.log('Music volume passed: actual site/Arena controls, audible built-in signals, zero-volume silence, independent audible effects, uploaded-track volume without restart (media fixture), storage synchronization, refresh persistence, saved mute and phone/desktop bounds.');
  } finally {
    browser?.close(); if (target) await fetch(`http://127.0.0.1:9235/json/close/${target.id}`).catch(() => {});
  }
}
run().catch(error => { console.error(error.message); process.exitCode = 1; });
