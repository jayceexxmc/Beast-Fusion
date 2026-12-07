// Isolated browser responses for the pending music migration; no shared settings
// or Storage objects are written. The disposable account is removed afterward.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { createClient } = require('../node_modules/@supabase/supabase-js');
const { browserTab } = require('./browser-test-tools.cjs');
const opts = { auth: { persistSession: false } };
const admin = createClient(process.env.VITE_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, opts);
let uid, browser, target, phase = 'setup';
const mp3 = fs.readFileSync('generated-artifacts/site-music-qa/test-track.mp3');
let track = { name: 'QA browsing soundtrack', path: 'qa/track.mp3' }, reads = 0, writes = 0, uploads = 0;
async function go(route) {
  await browser.evaluate(`(()=>{const a=document.createElement('a');a.href=${JSON.stringify(route)};a.onclick=e=>{e.preventDefault();history.pushState(null,'',a.href);dispatchEvent(new PopStateEvent('popstate'))};a.click()})()`);
  await browser.wait(`location.pathname===${JSON.stringify(route)}&&!!document.querySelector('[data-testid=site-music]')`);
}
async function run() {
  try {
    const email = `music-${crypto.randomBytes(8).toString('hex')}@example.test`, password = crypto.randomBytes(24).toString('base64url');
    const created = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { username: 'MusicQA' + crypto.randomBytes(3).toString('hex') } });
    if (created.error) throw created.error;
    uid = created.data.user.id;
    const player = createClient(process.env.VITE_SUPABASE_URL, process.env.VITE_SUPABASE_ANON_KEY, opts);
    const login = await player.auth.signInWithPassword({ email, password }); if (login.error) throw login.error;
    const init = await player.rpc('initialize_profile'); if (init.error) throw init.error;
    target = await (await fetch('http://127.0.0.1:9235/json/new?about:blank', { method: 'PUT' })).json();
    browser = await browserTab(target.id, 9235);
    await browser.cmd('Storage.clearDataForOrigin', { origin: 'http://127.0.0.1', storageTypes: 'all' });
    const errors = [];
    browser.onEvent(message => { if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails.text); });
    browser.route(async ({ requestId, request }) => {
      let value, audio = false;
      const url = new URL(request.url);
      if (request.method === 'OPTIONS') value = null;
      else if (url.pathname.endsWith('/bf_home_music_get')) { reads++; value = track; }
      else if (url.pathname.endsWith('/bf_admin_home_music')) {
        writes++; const data = JSON.parse(request.postData); track = data.p_path ? { path: data.p_path, name: data.p_name } : null; value = null;
      } else if (url.pathname.includes('/object/sign/arena-music/')) {
        if (request.method === 'GET') audio = true;
        else value = { signedURL: url.pathname.replace('/storage/v1', '') + '?token=qa' };
      } else if (url.pathname.includes('/object/arena-music/')) {
        uploads++; value = { Key: url.pathname.split('/object/')[1], Id: crypto.randomUUID() };
      } else { await browser.cmd('Fetch.continueRequest', { requestId }); return; }
      await browser.cmd('Fetch.fulfillRequest', { requestId, responseCode: 200,
        responseHeaders: [{ name: 'Content-Type', value: audio ? 'audio/mpeg' : 'application/json' }, { name: 'Access-Control-Allow-Origin', value: '*' },
          { name: 'Access-Control-Allow-Headers', value: Object.entries(request.headers).find(([key]) => key.toLowerCase() === 'access-control-request-headers')?.[1] || 'authorization,apikey,x-client-info,content-type,range,x-upsert,cache-control,x-metadata' },
          { name: 'Access-Control-Allow-Methods', value: 'GET,POST,PUT,OPTIONS' }],
        body: audio ? mp3.toString('base64') : Buffer.from(JSON.stringify(value)).toString('base64') });
    });
    await browser.cmd('Fetch.enable', { patterns: [
      { urlPattern: '*bf_home_music*' }, { urlPattern: '*bf_admin_home_music*' },
      { urlPattern: '*storage/v1/object/sign/arena-music/*' }, { urlPattern: '*storage/v1/object/arena-music/*' },
    ] });
    await browser.navigate('/login');
    await browser.wait("!!document.querySelector('[data-testid=input-email]')");
    await browser.fill('[data-testid=input-email]', email); await browser.fill('[data-testid=input-password]', password);
    await browser.click('[data-testid=button-auth-submit]');
    await browser.wait("!!document.querySelector('[data-testid=site-music] audio')&&!!document.querySelector('[data-testid=site-music] audio').getAttribute('src')");
    const button = await browser.evaluate("(()=>{const r=document.querySelector('[data-testid=site-music] button').getBoundingClientRect();return{x:r.left+4,y:r.top+4}})()");
    // A trusted gesture on the music area, not a synthetic programmatic unlock.
    await browser.cmd('Input.dispatchMouseEvent', { type: 'mousePressed', button: 'left', clickCount: 1, x: button.x - 2, y: button.y - 2 });
    await browser.cmd('Input.dispatchMouseEvent', { type: 'mouseReleased', button: 'left', clickCount: 1, x: button.x - 2, y: button.y - 2 });
    await browser.wait("document.querySelector('[data-testid=site-music]').dataset.playing==='true'");
    await browser.evaluate("document.querySelector('[data-testid=site-music] audio').dataset.qa='persistent'");
    phase = 'persistent page navigation';
    // With no physical audio device this Chromium build can stall MP3 clocks
    // and native seeks. Verify persistent source/instance here; exercise seek
    // preservation against a deterministic media double separately below.
    const source = await browser.evaluate("document.querySelector('[data-testid=site-music] audio').getAttribute('src')");
    await browser.evaluate("window.musicLoadStarts=0;document.querySelector('[data-testid=site-music] audio').addEventListener('loadstart',()=>musicLoadStarts++)");
    for (const route of ['/collection', '/bible', '/minigames', '/minigames/chess', '/ranked']) await go(route);
    assert.equal(reads, 1, 'Page changes must not refetch music settings');
    assert.equal(await browser.evaluate("document.querySelector('[data-testid=site-music] audio').dataset.qa"), 'persistent', 'One media element survives all routes');
    await browser.sleep(800);
    const progress = await browser.evaluate("(()=>{const a=document.querySelector('[data-testid=site-music] audio');return{time:a.currentTime,duration:a.duration,paused:a.paused}})()");
    assert(!progress.paused, 'Playback remains requested after navigation');
    assert.equal(await browser.evaluate("document.querySelector('[data-testid=site-music] audio').getAttribute('src')"), source);
    assert.equal(await browser.evaluate('musicLoadStarts'), 0, 'Navigation must not reload the media');
    phase = 'Arena ownership and resuming';
    await go('/arena-tutorial');
    await browser.wait("document.querySelector('[data-testid=site-music]').dataset.modeMusic==='true'&&document.querySelector('[data-testid=site-music] audio').paused");
    const paused = await browser.evaluate("document.querySelector('[data-testid=site-music] audio').currentTime");
    await browser.sleep(700);
    assert.equal(await browser.evaluate("document.querySelector('[data-testid=site-music] audio').currentTime"), paused, 'Mode soundtrack pauses, rather than resets, browsing music');
    await go('/collection');
    await browser.wait("!document.querySelector('[data-testid=site-music] audio').paused");
    assert(await browser.evaluate(`document.querySelector('[data-testid=site-music] audio').currentTime>=${paused}`));
    phase = 'admin upload, preview, replacement and reset';
    await browser.evaluate(`(async()=>{
      const ReactModule=await import('/node_modules/.vite/deps/react.js');
      const React=ReactModule.default??ReactModule;
      const DomModule=await import('/node_modules/.vite/deps/react-dom_client.js'),{createRoot}=DomModule.default??DomModule;
      const {AdminArenaMusic}=await import('/src/components/admin-arena-music.tsx');
      const host=document.createElement('div');host.id='music-admin-qa';host.style='position:fixed;inset:0;z-index:99999;background:#17362c;overflow:auto;padding:16px';document.body.append(host);
      window.musicAdminRoot=createRoot(host);musicAdminRoot.render(React.createElement(AdminArenaMusic,{target:'home'}));
    })()`);
    await browser.wait("document.querySelector('[data-testid=admin-home-music]').textContent.includes('QA browsing soundtrack')");
    await browser.click('#music-admin-qa .btn.secondary');
    await browser.wait("!!document.querySelector('#music-admin-qa audio')");
    await browser.evaluate("document.querySelector('#music-admin-qa audio').play()");
    await browser.wait("document.querySelector('[data-testid=site-music] audio').paused");
    await browser.evaluate("document.querySelector('#music-admin-qa audio').pause()");
    await browser.wait("!document.querySelector('[data-testid=site-music] audio').paused");
    await browser.cmd('DOM.enable');
    const document = await browser.cmd('DOM.getDocument');
    const input = await browser.cmd('DOM.querySelector', { nodeId: document.root.nodeId, selector: '#music-admin-qa input[type=file]' });
    await browser.cmd('DOM.setFileInputFiles', { nodeId: input.nodeId, files: [path.resolve('generated-artifacts/site-music-qa/test-track.mp3')] });
    await browser.click('#music-admin-qa .btn');
    await browser.wait("document.querySelector('[data-testid=admin-home-music]').textContent.includes('test-track.mp3')");
    assert.equal(uploads, 1); assert.equal(writes, 1);
    await browser.wait("document.querySelector('[data-testid=site-music] button').title.includes('test-track.mp3')");
    await browser.evaluate("[...document.querySelectorAll('#music-admin-qa button')].find(e=>e.textContent==='Use built-in music').click()");
    await browser.wait("document.querySelector('[data-testid=admin-home-music]').textContent.includes('Built-in browsing music')");
    await browser.wait("!document.querySelector('[data-testid=site-music] audio').hasAttribute('src')");
    assert.equal(writes, 2);
    await browser.evaluate("musicAdminRoot.unmount();document.querySelector('#music-admin-qa').remove()");
    await browser.wait("document.querySelector('[data-testid=site-music]').dataset.playing==='true'");
    await browser.evaluate(`(async()=>{
      const {SiteMusicPlayer}=await import('/src/lib/site-music-player.ts');
      class Media extends EventTarget {
        currentTime=0;duration=10;paused=true;value='';loop=false;volume=1;
        set src(value){this.value=value;this.currentTime=0}get src(){return this.value}
        play(){this.paused=false;return Promise.resolve()}pause(){this.paused=true}
        removeAttribute(){this.value=''}load(){}
      }
      const media=new Media(),engine=new SiteMusicPlayer(media,()=>{});
      engine.setTrack('first.mp3');engine.setActive(true);engine.unlock();await Promise.resolve();
      media.currentTime=4;engine.setActive(false);
      if(!media.paused||media.currentTime!==4)throw Error('Pause lost position');
      engine.setActive(true);await Promise.resolve();
      if(media.paused||media.currentTime!==4)throw Error('Resume lost position');
      engine.setTrack('renewed.mp3',true);media.dispatchEvent(new Event('loadedmetadata'));
      if(media.currentTime!==4)throw Error('Signed URL renewal lost position');
      engine.dispose();
    })()`);
    phase = 'saved mute and hidden-tab suspension';
    await browser.click('[data-testid=site-music] button');
    assert.equal(await browser.evaluate("localStorage.getItem('bf:game-music')"), 'false');
    await go('/minigames');
    assert.equal(await browser.evaluate("document.querySelector('[data-testid=site-music] button').getAttribute('aria-pressed')"), 'false');
    await browser.click('[data-testid=site-music] button');
    await browser.evaluate("Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});document.dispatchEvent(new Event('visibilitychange'))");
    await browser.wait("document.querySelector('[data-testid=site-music]').dataset.playing==='false'");
    await browser.evaluate("delete document.hidden;document.dispatchEvent(new Event('visibilitychange'))");
    await browser.wait("document.querySelector('[data-testid=site-music]').dataset.playing==='true'");
    const image = await browser.cmd('Page.captureScreenshot', { format: 'jpeg', quality: 80 });
    fs.writeFileSync('generated-artifacts/site-music-qa/site-music.jpg', Buffer.from(image.data, 'base64'));
    assert.deepEqual(errors, []);
    console.log('Site music passed: real SPA navigation without media reloads, Arena pause/resume, admin preview/upload/reset, shared mute and hidden tabs. Media-double tests verified position preservation and signed-URL renewal. MP3 audibility is not verified without an output device. RPC/Storage responses were isolated fixtures.');
  } catch (error) {
    console.error('Music fixture diagnostics:', { reads, writes, uploads, page: await browser?.evaluate("({path:location.pathname,music:document.querySelector('[data-testid=site-music]')?.innerText,state:document.querySelector('[data-testid=site-music] audio')?.readyState})").catch(() => null) });
    throw error;
  } finally {
    browser?.close();
    if (target) await fetch(`http://127.0.0.1:9235/json/close/${target.id}`).catch(() => {});
    if (uid) { const removed = await admin.auth.admin.deleteUser(uid); if (removed.error) throw removed.error; }
  }
}
run().catch(error => { console.error(`${phase}: ${error.message}`); process.exitCode = 1; });
