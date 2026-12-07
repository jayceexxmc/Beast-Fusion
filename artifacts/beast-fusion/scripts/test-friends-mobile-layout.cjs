const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { browserTab, sleep } = require('./browser-test-tools.cjs');

async function main() {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'friends-mobile-layout-'));
  const port = 9253;
  const chrome = spawn('/repl/tools/bin/chromium', [
    '--headless', '--no-sandbox', '--disable-dev-shm-usage',
    `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, 'about:blank',
  ], { stdio: 'ignore' });
  let browser;
  try {
    let ready = false;
    for (let attempt = 0; attempt < 60; attempt++) {
      try { ready = (await fetch(`http://127.0.0.1:${port}/json/version`)).ok; } catch {}
      if (ready) break;
      await sleep(250);
    }
    assert(ready, 'Chromium unavailable');
    const target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json();
    browser = await browserTab(target.id, port);
    await browser.cmd('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    await browser.navigate('/friends');
    await browser.wait("!!document.querySelector('input[type=email]')");
    await browser.evaluate(`(async()=>{
      await import('/src/pages/friends.tsx');
      document.querySelector('#root').style.display='none';
      const fixture=document.createElement('main');
      fixture.className='page-wrap friends-page';
      fixture.innerHTML='<section class="friends-section panel"><div class="friends-row friends-row-with-actions"><div style="width:46px;height:46px;border-radius:50%;background:#52715f"></div><div class="friends-row-copy"><strong>ExtremelyLongFriendUsernameThatShouldRemainReadableOnPhones</strong><small>Level 123 · 456 wins</small></div><div class="friends-row-actions"><a class="btn secondary">View profile</a><button class="btn secondary">Message</button><button class="icon-btn friends-remove" aria-label="Remove friend">×</button></div></div></section>';
      document.body.appendChild(fixture);
    })()`);
    await browser.wait("!!document.querySelector('.friends-row-with-actions .friends-row-actions')");
    const layout = await browser.evaluate(`(()=>{
      const row=document.querySelector('.friends-row-with-actions');
      const name=row.querySelector('.friends-row-copy strong');
      const copy=row.querySelector('.friends-row-copy').getBoundingClientRect();
      const actions=row.querySelector('.friends-row-actions').getBoundingClientRect();
      return {
        display:getComputedStyle(row).display,
        nameWidth:name.getBoundingClientRect().width,
        whiteSpace:getComputedStyle(name).whiteSpace,
        overflowWrap:getComputedStyle(name).overflowWrap,
        actionsBelowName:actions.top>=copy.bottom,
        actionsRight:actions.right,
        viewport:innerWidth,
        documentWidth:document.documentElement.scrollWidth,
      };
    })()`);
    assert.equal(layout.display, 'grid');
    assert(layout.nameWidth >= 180, `Friend name column too narrow: ${layout.nameWidth}`);
    assert.equal(layout.whiteSpace, 'normal');
    assert.equal(layout.overflowWrap, 'anywhere');
    assert.equal(layout.actionsBelowName, true);
    assert(layout.actionsRight <= layout.viewport, 'Friend actions exceed mobile viewport');
    assert(layout.documentWidth <= layout.viewport, 'Friends page has horizontal overflow');
    console.log('PASS mobile Friends rows keep long names readable, move actions below the name, and avoid horizontal overflow.');
  } finally {
    if (browser) try { await browser.close(); } catch {}
    chrome.kill('SIGTERM');
    await new Promise(resolve => { chrome.once('exit', resolve); setTimeout(resolve, 1500); });
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 });
  }
}

main().catch(error => { console.error(error.stack || error.message); process.exitCode = 1; });
