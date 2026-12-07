// Isolated rendering of the real admin page. All Supabase calls are intercepted;
// no test identity, write or authentication bypass is added to the application.
const assert = require('node:assert/strict');
const { browserTab } = require('./browser-test-tools.cjs');
const fixture = '/__admin_catalog_cache_test';
const html = `<!doctype html><html><body><main id="root"></main><script type="module">
import RefreshRuntime from '/@react-refresh';
RefreshRuntime.injectIntoGlobalHook(window);
window.$RefreshReg$=()=>{};window.$RefreshSig$=()=>type=>type;
window.__vite_plugin_react_preamble_installed__=true;
window.clockOffset=0;
const realNow=Date.now;Date.now=()=>realNow()+window.clockOffset;
const [{default:React},{default:ReactDOM},db]=await Promise.all([
  import('/node_modules/.vite/deps/react.js'),
  import('/node_modules/.vite/deps/react-dom_client.js'),import('/src/lib/beast-db.ts')]);
window.testUser='77900000-0000-4000-8000-000000000001';
await db.supabase.auth.getSession();
db.supabase.auth.getSession=async()=>({data:{session:window.testUser?{user:{id:window.testUser},access_token:'isolated-test'}:null},error:null});
db.supabase.auth.getUser=async()=>({data:{user:{id:window.testUser}},error:null});
window.testAuthListeners=[];
db.supabase.auth.onAuthStateChange=(callback)=>{
  window.testAuthListeners.push(callback);
  callback('INITIAL_SESSION',{user:{id:window.testUser}});
  return {data:{subscription:{unsubscribe(){}}}};
};
window.setTestUser=(user)=>{
  window.testUser=user;
  window.testAuthListeners.forEach(callback=>callback(user?'SIGNED_IN':'SIGNED_OUT',user?{user:{id:user}}:null));
};
window.adminDb=await import('/src/lib/admin-db.ts');
window.discoveryDb=await import('/src/lib/discovery-art-db.ts');
const {AdminPage}=await import('/src/pages/admin.tsx');
window.root=ReactDOM.createRoot(document.getElementById('root'));
root.render(React.createElement(AdminPage,{notify:()=>{},onChanged:()=>{}}));
</script></body></html>`;

async function main() {
  const target = await (await fetch('http://127.0.0.1:9228/json/new?about:blank', { method: 'PUT' })).json();
  const b = await browserTab(target.id);
  const calls = [];
  const exceptions = [];
  const rpcPaths = [];
  let version = 0, failWrite = false;
  const respond = (id, body, status = 200, type = 'application/json') => b.cmd('Fetch.fulfillRequest', {
    requestId: id, responseCode: status,
    responseHeaders: [
      { name: 'Content-Type', value: type },
      { name: 'Access-Control-Allow-Origin', value: '*' },
      { name: 'Access-Control-Allow-Headers', value: '*' },
      { name: 'Access-Control-Allow-Methods', value: 'GET,POST,OPTIONS' },
    ],
    body: Buffer.from(type === 'text/html' ? body : JSON.stringify(body)).toString('base64'),
  });
  b.onEvent(e => {
    if (e.method === 'Runtime.exceptionThrown') exceptions.push(e.params.exceptionDetails.text);
  });
  b.route(async ({ requestId, request }) => {
    try {
      const u = new URL(request.url);
      if (u.pathname === fixture) return await respond(requestId, html, 200, 'text/html');
      if (u.pathname.includes('/rest/v1/') || u.pathname.includes('/auth/v1/')) {
        rpcPaths.push(u.pathname);
        if (request.method === 'OPTIONS') return await respond(requestId, {});
        const name = u.pathname.split('/').pop();
        if (name === 'bf_admin_catalog_filtered_sorted') {
          const args = JSON.parse(request.postData || '{}'); calls.push(args);
          return await respond(requestId, { total: 80, entries: [{
            id: '77900000-0000-4000-8000-000000000010',
            identity: 'animal:77900000-0000-4000-8000-000000000010',
            name: 'Cache Fox ' + version, category: 'Animal', element: 'Earth',
            rarity: 'common', power: 1, art_seed: 1, retired: false, exclusive: false,
            shared_image_path: null, species: 'Fox',
          }] });
        }
        if (name === 'bf_admin_status') return await respond(requestId, { admin: true });
        if (name === 'bf_admin_action') {
          version++;
          if (failWrite) { failWrite = false; return await respond(requestId, { code: 'P0001', message: 'Simulated lost response' }, 500); }
          return await respond(requestId, { ok: true });
        }
        return await respond(requestId, { entries: [], total: 0, pending: 0 });
      }
      await b.cmd('Fetch.continueRequest', { requestId });
    } catch (e) { exceptions.push(String(e)); }
  });
  try {
    await b.cmd('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
    await b.navigate(fixture);
    await b.wait("!!document.querySelector('[data-testid=input-admin-search]') && document.body.textContent.includes('Cache Fox')");
    const initial = calls.length;
    assert.equal(initial, 1, 'Initial catalog must load once');
    for (const value of ['f', 'fo', 'fox']) {
      await b.fill('[data-testid=input-admin-search]', value);
      await b.sleep(60);
    }
    assert.equal(calls.length, initial, 'Typing must not request each keystroke');
    await b.wait("document.querySelector('[data-testid=input-admin-search]').value==='fox'");
    await b.sleep(500);
    assert.equal(calls.length, initial + 1, 'One request after 300 ms debounce');
    assert.equal(calls.at(-1).p_search, 'fox');
    await b.fill('[data-testid=input-admin-search]', '');
    await b.sleep(450);
    await b.fill('[data-testid=input-admin-search]', 'fox');
    await b.sleep(450);
    assert.equal(calls.length, initial + 1, 'Repeated fresh search must use cache');
    await b.click('[data-testid=button-admin-top-next]');
    await b.wait("document.querySelector('[data-testid=select-admin-page]').value==='2'");
    await b.sleep(300);
    assert.equal(calls.at(-1).p_page, 1);
    const paged = calls.length;
    await b.click('[data-testid=button-admin-top-prev]');
    await b.sleep(300);
    assert.equal(calls.length, paged, 'Back to a fresh page must use cache');
    await b.click('[data-testid=button-admin-reload-catalog]');
    await b.sleep(300);
    assert.equal(calls.length, paged + 1, 'Manual reload must bypass cache');

    const read = "window.adminDb.adminCatalogFiltered('animal','fox',1)";
    await b.evaluate(read);
    let n = calls.length;
    await b.evaluate(`Promise.all([${read},${read}])`);
    assert.equal(calls.length, n, 'Cached concurrent reads must reuse the page');
    await b.evaluate("window.adminDb.invalidateAdminCatalog()");
    await b.evaluate(`Promise.all([${read},${read}])`);
    assert.equal(calls.length, n + 1, 'Uncached concurrent reads must share one request');
    n = calls.length;
    await b.evaluate("window.adminDb.adminRename('animal:test','Updated fox')");
    const edited = await b.evaluate(read);
    assert.equal(calls.length, n + 1, 'Successful edit must clear cached pages');
    assert.equal(edited.entries[0].name, 'Cache Fox 1');
    failWrite = true; n = calls.length;
    await b.evaluate("window.adminDb.adminRename('animal:test','Unknown outcome').catch(()=>{})");
    await b.evaluate(read);
    assert.equal(calls.length, n + 1, 'Uncertain edit must also clear cached pages');
    n = calls.length;
    await b.evaluate("window.discoveryDb.adminVariant('update',{id:'test-variant',active:false})");
    await b.evaluate(read);
    assert.equal(calls.length, n + 1, 'Writes from the art tools must clear catalog pages');
    n = calls.length;
    const filterCalls = [
      ['animal', 'fox', 1, false, 'Air', null, 'name'],
      ['animal', 'fox', 1, false, null, 'rare', 'name'],
      ['animal', 'fox', 1, false, null, null, 'newest'],
      ['animal', 'fox', 1, false, null, null, 'newest_art'],
      ['animal', 'fox', 1, true, null, null, 'name'],
      ['fusion', 'fox', 1, false, null, null, 'name'],
    ];
    for (const args of filterCalls) {
      await b.evaluate(`window.adminDb.adminCatalogFiltered(...${JSON.stringify(args)})`);
    }
    assert.equal(calls.length, n + filterCalls.length, 'Every filter, sort, kind and removed state needs its own cache key');
    for (const args of filterCalls) {
      await b.evaluate(`window.adminDb.adminCatalogFiltered(...${JSON.stringify(args)})`);
    }
    assert.equal(calls.length, n + filterCalls.length, 'Each filtered page should be reusable');
    n = calls.length;
    await b.evaluate('window.clockOffset+=60001');
    await b.evaluate(read);
    assert.equal(calls.length, n + 1, 'Pages must expire after 60 seconds');
    n = calls.length;
    await b.evaluate("window.setTestUser('77900000-0000-4000-8000-000000000002')");
    await b.evaluate(read);
    assert.equal(calls.length, n + 1, 'Another account must not reuse cached admin data');
    n = calls.length;
    await b.evaluate("window.setTestUser('77900000-0000-4000-8000-000000000001')");
    await b.evaluate(read);
    assert.equal(calls.length, n + 1, 'Account boundaries must clear the previous cache');
    n = calls.length;
    await b.evaluate("window.setTestUser(null)");
    assert.match(await b.evaluate(`${read}.catch(e=>e.message)`), /Sign in/);
    assert.equal(calls.length, n, 'Signed-out access must not read cached admin data');
    assert.deepEqual(exceptions, []);
    console.log('PASS: real admin UI debounce, repeat searches, page reuse, reload, request coalescing, edit and uncertain-write invalidation, TTL, account boundaries, signed-out protection.');
  } catch (error) {
    console.error('Isolated browser diagnostics:', JSON.stringify({
      exceptions, calls: calls.length, rpcPaths,
      page: await b.evaluate("document.body.innerText.slice(0,1200)").catch(() => ''),
    }));
    throw error;
  } finally {
    await b.cmd('Page.close').catch(() => {}); b.close();
  }
}
main().catch(e => { console.error(e); process.exitCode = 1; });
