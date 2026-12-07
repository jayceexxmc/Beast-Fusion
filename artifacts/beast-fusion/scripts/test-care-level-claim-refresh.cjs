// Reproduce a Care Den level claim racing with an older in-flight refresh.
// All API responses are intercepted; no signed-in or live player data is used.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { browserTab, sleep } = require('./browser-test-tools.cjs');

async function main() {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'care-level-refresh-'));
  const port = 9247;
  const chrome = spawn('/repl/tools/bin/chromium', [
    '--headless', '--no-sandbox', '--disable-dev-shm-usage',
    `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, 'about:blank',
  ], { stdio: 'ignore' });

  const uid = '11111111-1111-4111-8111-111111111111';
  const card = {
    id: '22222222-2222-4222-8222-222222222222',
    owner_id: uid, user_id: uid, category: 'Animal', rarity: 'common',
    name: 'QA Lynx', element: 'Earth', power: 1, copies: 1,
    element2: null, element3: null, image_url: null, image_path: null, custom_art_path: null,
  };
  const progress = { level: 19, xp: 3515, needed: 2240, ready: true, passive_per_hour: 10 };
  const state = {
    food: 100, fusion_cells: 1, pet_pills: 0, server_time: new Date().toISOString(),
    pet_slot_count: 1, cleaning_cooldown_scope: 'pet', activity_reward_bonus_percent: 10,
    active: card, progress, exploration: null, next_battle_at: null, next_clean_at: null,
    pet_slots: [{
      slot_number: 1, card, progress, hunger: 100, exploration: null,
      injured_until: null, next_clean_at: null,
    }],
    activity_odds: { cleaning: {}, breeding: { hours: 6, food_min: 3, food_max: 15 } },
    variant_tokens: 0, golden_cards: [],
  };

  let browser;
  let holdNextCareState = false;
  let heldCareState = null;
  let heldCareStateRequestId = null;
  let failNextLevelClaim = false;

  try {
    let ready = false;
    for (let i = 0; i < 60; i += 1) {
      try {
        ready = (await fetch(`http://127.0.0.1:${port}/json/version`)).ok;
      } catch {}
      if (ready) break;
      await sleep(250);
    }
    assert(ready, 'Chromium unavailable');

    const target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, {
      method: 'PUT',
    })).json();
    browser = await browserTab(target.id, port);
    await browser.cmd('Emulation.setDeviceMetricsOverride', {
      width: 390, height: 844, deviceScaleFactor: 1, mobile: true,
    });

    browser.route(async (request) => {
      let value = null;
      let status = 200;
      if (request.request.method !== 'OPTIONS') {
        const name = new URL(request.request.url).pathname.split('/').pop();
        const body = JSON.parse(request.request.postData || '{}');
        if (name === 'bf_care_state' && holdNextCareState) {
          holdNextCareState = false;
          heldCareState = JSON.parse(JSON.stringify(state));
          heldCareStateRequestId = request.requestId;
          return;
        }
        if (name === 'bf_care_state') {
          value = state;
        } else if (name === 'bf_care_claim_levels') {
          if (failNextLevelClaim) {
            failNextLevelClaim = false;
            status = 400;
            value = { code: 'P0001', message: 'The test claim was rejected.' };
          } else {
            const level = Number(body.p_payload.level);
            const nextProgress = {
              ...state.progress,
              level: level + 1,
              xp: state.progress.xp - state.progress.needed,
              needed: 200 + 20 * level,
              ready: false,
            };
            state.progress = nextProgress;
            state.server_time = new Date().toISOString();
            state.pet_slots[0].progress = nextProgress;
            value = {
              state,
              event: {
                kind: 'level',
                message: 'Claimed 1 pet level (20–20).',
                level_before: level,
                level_after: level + 1,
                levels_claimed: 1,
                more_levels_ready: false,
                level_rewards: [{
                  level: level + 1,
                  reward: { kind: 'coins', coins: 250, message: 'Level-up reward.' },
                }],
              },
            };
          }
        } else if (name === 'bf_care_playpen_action') {
          const payload = body.p_payload || {};
          value = {
            session_active: body.p_action !== 'stop',
            session_id: payload.session_id || null,
            card_id: payload.card_id || card.id,
            seconds_awarded: 0,
            coins: 0,
            account_xp: 0,
            pet_xp: 0,
            total_active_seconds: 0,
            seconds_until_cosmetic: 7200,
            cosmetic: null,
            server_time: new Date().toISOString(),
          };
        } else {
          status = 400;
          value = { code: 'P0001', message: 'Optional provider data unavailable in isolated fixture' };
        }
      }
      await browser.cmd('Fetch.fulfillRequest', {
        requestId: request.requestId,
        responseCode: status,
        responseHeaders: [
          { name: 'Content-Type', value: 'application/json' },
          { name: 'Access-Control-Allow-Origin', value: '*' },
          { name: 'Access-Control-Allow-Headers', value: '*' },
          { name: 'Access-Control-Allow-Methods', value: 'GET,POST,OPTIONS' },
        ],
        body: Buffer.from(JSON.stringify(value)).toString('base64'),
      });
    });

    await browser.cmd('Fetch.enable', { patterns: [{ urlPattern: '*/rest/v1/*' }, { urlPattern: '*/api/beast/*' }] });
    await browser.navigate('/');
    await browser.wait("!!document.querySelector('input[type=email]')");
    await browser.evaluate(`(async()=>{
      const [rm,dm,p,e,h]=await Promise.all([
        import('/node_modules/.vite/deps/react.js'),
        import('/node_modules/.vite/deps/react-dom_client.js'),
        import('/src/pages/care.tsx'),
        import('/src/components/economy-provider.tsx'),
        import('/src/components/hub-appearance-provider.tsx'),
      ]);
      const R=rm.default||rm,D=dm.default||dm;
      document.getElementById('root').style.display='none';
      const host=document.createElement('main');document.body.appendChild(host);
      D.createRoot(host).render(R.createElement(h.HubAppearanceProvider,null,
        R.createElement(e.EconomyProvider,{userId:${JSON.stringify(uid)},profileVersion:null,onCollectionChanged:()=>{}},
          R.createElement(p.CarePage,{userId:${JSON.stringify(uid)},cards:[${JSON.stringify(card)}],refresh:()=>{},notify:()=>{}}))));
    })()`);
    await browser.wait("document.querySelector('[data-testid=button-claim-level]')?.textContent.includes('Claim one level')");
    await sleep(1600);

    holdNextCareState = true;
    await browser.evaluate("window.dispatchEvent(new Event('focus'))");
    for (let i = 0; i < 40 && !heldCareStateRequestId; i += 1) await sleep(100);
    assert(heldCareStateRequestId, 'A pre-claim snapshot should be in flight');

    await browser.click('[data-testid=button-claim-level]');
    await browser.wait("document.querySelector('[data-testid=text-care-level]')?.textContent==='Lv 20'&&!document.querySelector('[data-testid=button-claim-level]')");

    await browser.cmd('Fetch.fulfillRequest', {
      requestId: heldCareStateRequestId,
      responseCode: 200,
      responseHeaders: [
        { name: 'Content-Type', value: 'application/json' },
        { name: 'Access-Control-Allow-Origin', value: '*' },
        { name: 'Access-Control-Allow-Headers', value: '*' },
        { name: 'Access-Control-Allow-Methods', value: 'GET,POST,OPTIONS' },
      ],
      body: Buffer.from(JSON.stringify(heldCareState)).toString('base64'),
    });
    await sleep(150);
    assert.equal(
      await browser.evaluate("document.querySelector('[data-testid=text-care-level]').textContent"),
      'Lv 20',
      'An older in-flight Care snapshot must not undo the visible level claim',
    );
    assert.equal(
      await browser.evaluate("!!document.querySelector('[data-testid=button-claim-level]')"),
      false,
      'An older ready-state snapshot must not restore the level-claim button',
    );

    const retryableProgress = { ...state.progress, level: 20, xp: 4000, needed: 3000, ready: true };
    state.progress = retryableProgress;
    state.pet_slots[0].progress = retryableProgress;
    await browser.click('[data-testid=button-enter-playpen]');
    await browser.wait("!!document.querySelector('[data-testid=button-playpen-claim-level]')");
    failNextLevelClaim = true;
    await browser.click('[data-testid=button-playpen-claim-level]');
    await browser.wait("document.querySelector('[data-testid=playpen-level-claim-error]')?.textContent.includes('test claim was rejected')");
    assert.equal(
      await browser.evaluate("document.querySelector('[data-testid=button-playpen-claim-level]')?.textContent.includes('Claim level')"),
      true,
      'The Playpen claim can be retried after a failed request',
    );
    await browser.click('[data-testid=button-playpen-claim-level]');
    await browser.wait("!!document.querySelector('[data-testid=panel-playpen-level-reward]')");
    console.log('PASS: successful claims survive stale refreshes, and failed Playpen claims show an inline retryable error.');
  } catch (error) {
    if (browser) console.error('Fixture:', await browser.evaluate('document.body.innerText.slice(-1000)'));
    throw error;
  } finally {
    if (browser) try { await browser.close(); } catch {}
    chrome.kill('SIGTERM');
    await new Promise((resolve) => {
      chrome.once('exit', resolve);
      setTimeout(resolve, 1500);
    });
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 });
  }
}

main().catch((error) => {
  console.error(error.stack || error.message);
  process.exitCode = 1;
});
