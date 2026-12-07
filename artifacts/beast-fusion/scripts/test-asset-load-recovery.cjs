// No auth bypass: exercise the recovery guard without creating users or touching game data.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const source = fs.readFileSync(path.join(__dirname, '../src/lib/asset-load-recovery.ts'), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const api = {};
new Function('exports', compiled)(api);

for (const message of [
  'Failed to fetch dynamically imported module: /assets/minigames-old.js',
  'error loading dynamically imported module',
  'Importing a module script failed.',
  'Unable to preload CSS for /assets/old.css',
  'Loading chunk 12 failed.',
  'Loading CSS chunk 12 failed.',
]) assert.equal(api.isAssetLoadError(new Error(message)), true, message);
for (const message of ['Insufficient coins', 'Cannot read properties of undefined', 'Invalid deck']) {
  assert.equal(api.isAssetLoadError(new Error(message)), false, message);
}
let last = null, now = 100_000, reloads = 0, prevented = 0, online = true;
const event = { payload: new TypeError('Failed to fetch dynamically imported module: /assets/old.js'), preventDefault: () => prevented++ };
const deps = { online: () => online, now: () => now, readAttempt: () => last, writeAttempt: value => { last = value; }, reload: () => reloads++ };
assert.equal(api.recoverAssetLoadFailure(event, deps), true);
assert.equal(reloads, 1); assert.equal(prevented, 1); assert.equal(last, '100000');
assert.equal(api.recoverAssetLoadFailure(event, deps), false, 'Immediate retry cannot reload forever');
assert.equal(reloads, 1); assert.equal(prevented, 1);
now += api.ASSET_RELOAD_COOLDOWN_MS;
assert.equal(api.recoverAssetLoadFailure(event, deps), true, 'A later update can recover again');
online = false; now += api.ASSET_RELOAD_COOLDOWN_MS;
assert.equal(api.recoverAssetLoadFailure(event, deps), false, 'Offline failures leave manual recovery available');
online = true;
assert.equal(api.recoverAssetLoadFailure({ ...event, payload: new Error('Invalid card') }, deps), false);
assert.equal(api.recoverAssetLoadFailure(event, { ...deps, readAttempt: () => { throw new Error('Storage disabled'); } }), false);
assert.equal(api.recoverAssetLoadFailure(event, { ...deps, writeAttempt: () => { throw new Error('Storage disabled'); } }), false);
assert.equal(reloads, 2); assert.equal(prevented, 2);
console.log('PASS asset-load recovery: module/CSS detection, once-per-minute reload guard, later recovery, offline/storage failure handling, and no recovery for ordinary game errors.');
