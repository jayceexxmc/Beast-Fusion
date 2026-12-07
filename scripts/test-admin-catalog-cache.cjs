// Exercise the real client cache with isolated transports; no database writes.
const assert = require('node:assert/strict');
const path = require('node:path');
const os = require('node:os');
const esbuild = require('../artifacts/api-server/node_modules/esbuild');

async function main() {
  const output = path.join(os.tmpdir(), 'bf-admin-catalog-cache-test.cjs');
  const mocks = {
    react: 'export const useCallback=x=>x,useEffect=()=>{},useState=()=>[];',
    './beast-db': "export const requireDb=()=>globalThis.__adminCacheTest.db;export const CATALOG_ART_BUCKET='test';",
    './catalog-memory-api': 'export const catalogMemoryRpc=(...args)=>globalThis.__adminCacheTest.read(...args);',
    './profanity-check': 'export const moderatePlayerText=async()=>null;',
  };
  await esbuild.build({
    entryPoints: [path.resolve('artifacts/beast-fusion/src/lib/admin-db.ts')],
    outfile: output, bundle: true, platform: 'node', format: 'cjs', logLevel: 'error',
    plugins: [{ name: 'isolated-admin-transports', setup(build) {
      build.onResolve({ filter: /^(react|\.\/beast-db|\.\/catalog-memory-api|\.\/profanity-check)$/ },
        args => ({ path: args.path, namespace: 'admin-test' }));
      build.onLoad({ filter: /.*/, namespace: 'admin-test' }, args => ({ contents: mocks[args.path], loader: 'js' }));
    } }],
  });
  const originalNow = Date.now;
  let clock = 0, user = 'account-one', authListener;
  const calls = [];
  Date.now = () => clock;
  globalThis.__adminCacheTest = {
    db: {
      auth: {
        getSession: async () => ({ data: { session: { user: { id: user } } }, error: null }),
        onAuthStateChange: listener => { authListener = listener; },
      },
      rpc: async name => {
        assert.equal(name, 'bf_admin_catalog_presentation');
        return { data: { art_only: true, total_animals: 1, illustrated_animals: 1, crates: [] }, error: null };
      },
    },
    read: async (name, args) => {
      calls.push({ name, args });
      return { data: { entries: [], total: 0 }, error: null };
    },
  };
  try {
    const admin = require(output);
    const read = () => admin.adminCatalogFiltered('animal', 'fox', 1);
    await Promise.all([read(), read(), read()]);
    assert.equal(calls.length, 1, 'Concurrent and identical searches must share one request');
    await admin.adminCatalogFiltered('animal', 'fox', 2);
    await read();
    assert.equal(calls.length, 2, 'Returning to a fresh page must not request it again');
    await admin.adminCatalogFiltered('animal', 'fox', 1, false, 'Water');
    await admin.adminCatalogFiltered('animal', 'fox', 1, false, null, 'epic');
    await admin.adminCatalogFiltered('animal', 'fox', 1, false, null, null, 'newest');
    await admin.adminCatalogFiltered('animal', 'fox', 1, true);
    assert.equal(calls.length, 6, 'Every filter/sort/retired dimension must have its own cache key');
    await admin.adminCatalog('animal', 'fox', 1, true);
    assert.equal(calls.at(-1).name, 'bf_admin_removed_catalog');
    await admin.adminCatalogPresentation(true);
    await read();
    assert.equal(calls.length, 8, 'An admin write must invalidate cached searches');
    clock += 60_001;
    await read();
    assert.equal(calls.length, 9, 'A page expires after 60 seconds');
    user = 'account-two';
    authListener('SIGNED_IN', { user: { id: user } });
    await read();
    assert.equal(calls.length, 10, 'Account changes must not reuse another admin session cache');
    console.log('PASS: real admin client cache coalesces reads, reuses pages for 60 seconds, separates all filters and clears after edits/account changes.');
  } finally {
    Date.now = originalNow;
    delete globalThis.__adminCacheTest;
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
