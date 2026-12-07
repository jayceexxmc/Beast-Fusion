// Render the real ArenaCard in an isolated, signed-out browser. No matches,
// accounts, authentication bypasses or live data writes are needed.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { browserTab, sleep } = require('./browser-test-tools.cjs');
async function main() {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'arena-card-layout-'));
  const chrome = spawn('/repl/tools/bin/chromium', ['--headless', '--no-sandbox', '--disable-dev-shm-usage',
    '--remote-debugging-port=9228', `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' });
  let browser;
  try {
    let ready = false;
    for (let n = 0; n < 60; n++) {
      try { ready = (await fetch('http://127.0.0.1:9228/json/version')).ok; } catch {}
      if (ready) break;
      await sleep(250);
    }
    assert(ready, 'Isolated Chromium did not start');
    const target = await (await fetch('http://127.0.0.1:9228/json/new?about:blank', { method: 'PUT' })).json();
    browser = await browserTab(target.id);
    browser.route(async req => {
      const tall = req.request.url.includes('tall');
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${tall ? 100 : 200}" height="${tall ? 200 : 100}"><rect width="100%" height="100%" fill="#35867b"/><circle cx="50" cy="50" r="35" fill="#f5c35e"/></svg>`;
      const signing = req.request.method === 'POST';
      const preflight = req.request.method === 'OPTIONS';
      const objectPath = new URL(req.request.url).pathname.split('/storage/v1')[1];
      const body = preflight ? '' : signing ? JSON.stringify({ signedURL: objectPath+'?token=fixture' }) : svg;
      await browser.cmd('Fetch.fulfillRequest', { requestId: req.requestId, responseCode: 200,
        responseHeaders: [
          { name: 'Content-Type', value: signing ? 'application/json' : 'image/svg+xml' },
          { name: 'Access-Control-Allow-Origin', value: '*' },
          { name: 'Access-Control-Allow-Headers', value: '*' },
          { name: 'Access-Control-Allow-Methods', value: 'GET,POST,OPTIONS' },
        ], body: Buffer.from(body).toString('base64') });
    });
    await browser.cmd('Fetch.enable', { patterns: [{ urlPattern: '*/storage/v1/object/sign/card-art/fixture-*' }] });
    await browser.navigate('/');
    await browser.wait("!!document.querySelector('input[type=email]')");
    await browser.evaluate(`(async()=>{
      const [react,dom,arena]=await Promise.all([
        import('/node_modules/.vite/deps/react.js'),
        import('/node_modules/.vite/deps/react-dom_client.js'),
        import('/src/pages/online.tsx')
      ]);
      const R=react.default||react;
      document.getElementById('root').style.display='none';
      const host=document.createElement('main');host.className='main';host.id='arena-layout-fixture';
      host.setAttribute('data-site-seasonal-scope','true');document.body.appendChild(host);
      const style=document.createElement('style');style.textContent='#arena-layout-fixture *,#arena-layout-fixture *::after,#arena-layout-fixture *::before{animation:none!important;transition:none!important}';
      document.head.appendChild(style);
      const card=(id,custom)=>R.createElement(arena.ArenaCard,{
        key:id,testId:id,
        card:{name:'Long Animal Card Name',element:'Air',secondary_element:'Water',power:4,
          category:'Animal',rarity:'common',crop_x:70,crop_y:30,
          image_path:'fixture-'+(custom?'wide':'tall')+'.svg',
          cosmetics:custom?{border:'gold',sticker:'whale'}:{}},
        footer:R.createElement('span',null,'You · +3 points')
      });
      (dom.default||dom).createRoot(host).render(R.createElement('section',{className:'page-wrap'},
        ...['many','reveal n2','reveal n4'].map((kind,i)=>R.createElement('section',{className:'bt-arena',key:kind},
          R.createElement('div',{className:'bt-hand '+kind},...Array.from({length:i===2?4:2},(_,n)=>card('fixture-'+i+'-'+n,n%2===1)))))
      ));
    })()`);
    await browser.wait("document.querySelectorAll('#arena-layout-fixture img.arena-art-image').length===8&&[...document.querySelectorAll('#arena-layout-fixture img.arena-art-image')].every(i=>i.complete&&i.naturalWidth>0)");
    for (const width of [390,844,1280]) for (const theme of ['light','dark']) {
      await browser.cmd('Emulation.setDeviceMetricsOverride', { width,height:844,deviceScaleFactor:1,mobile:width<900 });
      const rows = await browser.evaluate(`(()=>{
        document.documentElement.dataset.theme=${JSON.stringify(theme)};
        document.documentElement.classList.toggle('dark',${JSON.stringify(theme)}==='dark');
        return [...document.querySelectorAll('#arena-layout-fixture .bt-card')].map(card=>{
          const art=card.querySelector('.bt-card-art'),img=art.querySelector('img');
          const stats=card.querySelector('.bt-card-stats').getBoundingClientRect(),name=card.querySelector('.bt-card-name').getBoundingClientRect();
          const c=card.getBoundingClientRect(),a=art.getBoundingClientRect(),s=card.querySelector('.cos-sticker')?.getBoundingClientRect();
          const ring=getComputedStyle(card,'::after');
          return {id:card.dataset.testid,square:Math.abs(a.width-a.height)<1,fit:getComputedStyle(img).objectFit,
            focus:getComputedStyle(img).objectPosition,edge:Math.abs(a.left-c.left-3)<1&&Math.abs(a.top-c.top-3)<1,
            custom:card.classList.contains('cos-border'),ring:ring.inset,ringWidth:ring.paddingTop,
            border:getComputedStyle(card).borderTopWidth,statsHeight:stats.height,height:c.height,
            stickerSafe:!s||(s.top>=stats.top&&s.bottom<=stats.bottom&&s.bottom<name.top&&s.left>=stats.left&&s.right<=stats.right)};
        });
      })()`);
      for (const row of rows) {
        const label = `${width}px ${theme} ${row.id}`;
        assert(row.square, label+' square artwork');
        assert.equal(row.fit, 'cover', label+' artwork fill');
        assert.equal(row.focus, '70% 30%', label+' saved crop focus');
        assert(row.edge, label+' frame alignment');
        assert(row.stickerSafe, label+' sticker containment');
        assert(row.statsHeight>=34, label+' uniform stats row');
        if (row.custom) {
          assert.equal(row.ring,'0px',label+' outer ring');
          assert.equal(row.ringWidth,'3px',label+' ring thickness');
          assert.equal(row.border,'0px',label+' no extra physical border');
        }
      }
      for (let i=0;i<rows.length;i+=2) assert(Math.abs(rows[i].height-rows[i+1].height)<1, `${width}px ${theme} uniform card height`);
    }
    const screenshot = await browser.cmd('Page.captureScreenshot', { format:'jpeg',quality:75 });
    fs.writeFileSync('/tmp/arena-card-layout.jpg',Buffer.from(screenshot.data,'base64'));
    console.log('PASS: real ArenaCard artwork, crop position, borders, sticker/name separation and equal heights; hands and 2/4-seat reveals at 390/844/1280px in light/dark.');
  } finally {
    browser?.close();
    const exited = new Promise(resolve => chrome.once('exit',resolve));
    chrome.kill('SIGTERM');
    await Promise.race([exited,sleep(3000)]);
    if(chrome.exitCode===null) chrome.kill('SIGKILL');
    fs.rmSync(profile,{recursive:true,force:true,maxRetries:3,retryDelay:100});
  }
}
main().catch(e=>{console.error(e.message);process.exitCode=1});
