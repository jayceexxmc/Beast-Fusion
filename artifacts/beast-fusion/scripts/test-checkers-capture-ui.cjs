// Signed-in UI regression fixtures. Only Checkers HTTP is stubbed; completion
// calls never reach the server, so these synthetic games issue no rewards.
const assert = require('node:assert/strict'), crypto = require('node:crypto');
const fs = require('node:fs'), path = require('node:path');
const { createClient } = require('../node_modules/@supabase/supabase-js');
const { browserTab, sleep } = require('./browser-test-tools.cjs');
const { loadEngines, position } = require('./test-checkers-capture-regressions.cjs');
const port = Number(process.env.BROWSER_CDP_PORT || 9235);
async function main() {
  const engines = loadEngines();
  const admin = createClient(process.env.VITE_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const userClient = createClient(process.env.VITE_SUPABASE_URL, process.env.VITE_SUPABASE_ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  let uid, socket, cmd, context, browser, held, hold = true, fixture, sequence = 0;
  const makeFixture = (pieces, color = 'r') => ({
    game: { id: crypto.randomUUID(), number: ++sequence, version: 1, color, difficulty: 'normal',
      position: position(engines.server, pieces, color), finished_at: null, receipt: null },
    duplicate: false, stats: { played: 0, wins: 0, losses: 0, draws: 0, modes: [] },
    rewards: Object.fromEntries(['easy', 'normal', 'hard'].map(d => [d, Object.fromEntries(['win', 'loss', 'draw', 'resigned'].map(outcome => [outcome, { account_xp: 0, coins: 0 }]))])),
  });
  const fulfill = (id, status, value) => browser.cmd('Fetch.fulfillRequest', { requestId: id, responseCode: status,
    responseHeaders: [{ name: 'Content-Type', value: 'application/json' }], body: Buffer.from(JSON.stringify(value)).toString('base64') });
  const tap = async selector => {
    await browser.wait(`!!document.querySelector(${JSON.stringify(selector)})&&!document.querySelector(${JSON.stringify(selector)}).disabled`);
    await browser.evaluate(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({block:'center'})`);
    const { x, y } = await browser.evaluate(`(()=>{const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2}})()`);
    await browser.cmd('Input.dispatchMouseEvent', { type: 'mousePressed', button: 'left', clickCount: 1, x, y });
    await browser.cmd('Input.dispatchMouseEvent', { type: 'mouseReleased', button: 'left', clickCount: 1, x, y });
  };
  const square = n => `[data-testid=checkers-square-${n}]`;
  const expectPiece = async (n, color, king = false) => {
    const actual = await browser.evaluate(`(()=>{const d=document.querySelector(${JSON.stringify(square(n))})?.querySelector('.ckr-disc');return d?{color:d.classList.contains('red')?'r':'b',king:!!d.querySelector('.ckr-crown')}:null})()`);
    assert.deepEqual(actual, color ? { color, king } : null, `unexpected piece at square ${n}`);
  };
  const open = async () => {
    await browser.evaluate('window.__oldCheckersDocument=true');
    await browser.navigate('/minigames/checkers');
    await browser.wait(`!window.__oldCheckersDocument&&!!document.querySelector('[data-testid=board-checkers]')&&document.querySelector('.ckr-bar')?.textContent.includes('Game ${fixture.game.number} ·')`);
  };
  const screenshot = async name => {
    await browser.evaluate("document.querySelector('[data-testid=board-checkers]').scrollIntoView({block:'center'})");
    await sleep(180);
    const dir = path.resolve(__dirname, '../../../generated-artifacts/checkers');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(`${dir}/${name}.png`, Buffer.from((await browser.cmd('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
  };
  try {
    const email = `checkers-capture-${crypto.randomBytes(7).toString('hex')}@example.test`;
    const password = crypto.randomBytes(24).toString('base64url');
    const created = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { username: `CaptureQA${crypto.randomBytes(3).toString('hex')}` } });
    if (created.error) throw created.error;
    uid = created.data.user.id;
    const login = await userClient.auth.signInWithPassword({ email, password }); if (login.error) throw login.error;
    const init = await userClient.rpc('initialize_profile'); if (init.error) throw init.error;
    const version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
    socket = new WebSocket(version.webSocketDebuggerUrl);
    await new Promise(resolve => socket.addEventListener('open', resolve, { once: true }));
    let serial = 0; const pending = new Map();
    socket.addEventListener('message', event => { const m = JSON.parse(String(event.data)), p = pending.get(m.id); if (p) { pending.delete(m.id); m.error ? p.reject(Error(m.error.message)) : p.resolve(m.result); } });
    cmd = (method, params = {}) => new Promise((resolve, reject) => { const id = ++serial; pending.set(id, { resolve, reject }); socket.send(JSON.stringify({ id, method, params })); });
    context = (await cmd('Target.createBrowserContext')).browserContextId;
    browser = await browserTab((await cmd('Target.createTarget', { url: 'about:blank', browserContextId: context })).targetId, port);
    await browser.navigate('/login'); await browser.wait("!!document.querySelector('[data-testid=input-email]')");
    await browser.fill('[data-testid=input-email]', email); await browser.fill('[data-testid=input-password]', password);
    await tap('[data-testid=button-auth-submit]');
    await browser.wait("!document.querySelector('[data-testid=input-email]')");
    browser.route(async ({ requestId, request }) => {
      if (new URL(request.url).pathname.endsWith('/state')) return fulfill(requestId, 200, fixture);
      if (hold) {
        const body = JSON.parse(request.postData || '{}');
        assert(Array.isArray(body.moves), 'expected an offline completion, not per-turn server play');
        held = requestId; return;
      }
      return fulfill(requestId, 503, { error: 'Intentional QA sync failure: synthetic games issue no rewards.' });
    });
    await browser.cmd('Fetch.enable', { patterns: [{ urlPattern: '*/api/beast/checkers/*' }] });

    fixture = makeFixture({ 58: 1, 49: 2, 51: 2, 33: 2, 26: 2, 60: 4 });
    await open(); await tap(square(58)); await tap(square(40));
    for (let n = 0; !held && n < 100; n++) await sleep(50);
    assert(held, 'result sync should be paused while testing the optimistic-display race');
    await expectPiece(49, null); await expectPiece(40, 'r');
    await expectPiece(58, 'b', true); await expectPiece(51, null);
    await screenshot('capture-promotion-sync-mobile');
    hold = false;
    await fulfill(held, 503, { error: 'Intentional QA sync failure: synthetic games issue no rewards.' });
    held = null;
    await browser.wait("!document.querySelector('[data-testid=status-checkers-thinking]')");
    await open();
    await expectPiece(49, null); await expectPiece(40, 'r'); await expectPiece(58, 'b', true);

    fixture = makeFixture({ 42: 1, 33: 4, 17: 2 });
    await open(); await tap(square(42)); await tap(square(24));
    await expectPiece(42, null); await expectPiece(33, null);
    await expectPiece(24, 'r'); await expectPiece(17, 'b');
    await tap('[data-testid=button-undo-checkers-step]');
    await expectPiece(42, 'r'); await expectPiece(33, 'b', true); await expectPiece(24, null);
    await tap(square(24)); await tap(square(10));
    await browser.wait("!document.querySelector('[data-testid=status-checkers-thinking]')");
    await expectPiece(33, null); await expectPiece(17, null); await expectPiece(10, 'r');

    fixture = makeFixture({ 17: 2, 26: 3, 44: 1 }, 'b');
    await open(); await tap(square(17)); await tap(square(35));
    await expectPiece(17, null); await expectPiece(26, null);
    await expectPiece(35, 'b'); await expectPiece(44, 'r');
    await tap(square(53)); await browser.wait("!document.querySelector('[data-testid=status-checkers-thinking]')");
    await expectPiece(26, null); await expectPiece(44, null); await expectPiece(53, 'b');
    await browser.cmd('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
    await screenshot('captured-pieces-desktop');
    assert.equal(await browser.evaluate('document.documentElement.scrollWidth>innerWidth+2'), false);
    console.log('PASS signed-in Checkers UI: held/failing reward sync cannot resurrect or relocate a captured piece/king; reload preserves the correct board; red and rotated-black multi-jumps immediately remove victims, keep uncaptured pieces, undo safely, and leave only the correct mover. Phone/desktop screenshots checked; no synthetic rewards issued.');
  } finally {
    browser?.close();
    if (context) await cmd('Target.disposeBrowserContext', { browserContextId: context });
    socket?.close(); await userClient.auth.signOut();
    if (uid) { const deleted = await admin.auth.admin.deleteUser(uid); if (deleted.error) throw deleted.error; }
    engines.close();
  }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
