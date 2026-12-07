// Real Supabase storage/database and a synthetic user. Simulates successful
// mutations whose browser responses are dropped, then verifies referenced files survive.
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { createClient } = require('../node_modules/@supabase/supabase-js');
const { browserTab } = require('./browser-test-tools.cjs');

async function main() {
  const options = { auth: { persistSession: false, autoRefreshToken: false } };
  const service = createClient(process.env.VITE_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, options);
  const client = createClient(process.env.VITE_SUPABASE_URL, process.env.VITE_SUPABASE_ANON_KEY, options);
  const port = Number(process.env.BROWSER_PORT || 9234);
  let userId, targetId, browser;
  const paths = [];
  const failures = { upload: 0, cardSave: 0, cardRemove: 0, avatarSave: 0, avatarRemove: 0 };
  const intercepted = Object.fromEntries(Object.keys(failures).map(key => [key, 0]));
  const routeErrors = [];
  try {
    const email = `personal-art-${crypto.randomUUID()}@example.test`;
    const password = `${crypto.randomUUID()}aA!`;
    const created = await service.auth.admin.createUser({ email, password, email_confirm: true });
    if (created.error) throw created.error;
    userId = created.data.user.id;
    const signed = await client.auth.signInWithPassword({ email, password });
    if (signed.error) throw signed.error;
    const initialized = await client.rpc('initialize_profile');
    if (initialized.error) throw initialized.error;

    const oldPath = `${userId}/cards/shared-photo.webp`;
    paths.push(oldPath);
    const seedImage = await service.storage.from('card-art').upload(oldPath, new Uint8Array([82, 73, 70, 70]), { contentType: 'image/webp', upsert: true });
    if (seedImage.error) throw seedImage.error;
    const cardResult = await service.from('cards').insert([
      { owner_id: userId, name: 'Recovery Card', category: 'Animal', element: 'Air', power: 4, copies: 1, image_path: oldPath, shared_image_path: 'shared-fallback' },
      { owner_id: userId, name: 'Reference Card', category: 'Animal', element: 'Water', power: 3, copies: 1, image_path: oldPath },
    ]).select('id');
    if (cardResult.error) throw cardResult.error;
    const [cardId, referenceCardId] = cardResult.data.map(row => row.id);
    const profileSeed = await service.from('profiles').update({ avatar_url: oldPath }).eq('id', userId);
    if (profileSeed.error) throw profileSeed.error;

    const target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json();
    targetId = target.id;
    browser = await browserTab(targetId, port);
    const { data: { session } } = await client.auth.getSession();
    const storageKey = `sb-${new URL(process.env.VITE_SUPABASE_URL).hostname.split('.')[0]}-auth-token`;
    await browser.cmd('Page.addScriptToEvaluateOnNewDocument', { source: `localStorage.setItem(${JSON.stringify(storageKey)},${JSON.stringify(JSON.stringify(session))});` });
    browser.route(async event => {
      try {
        const url = event.request.url;
        const request = event.request;
        const isUpload = url.includes('/storage/v1/object/card-art/') && ['POST', 'PUT'].includes(request.method);
        const isCards = url.includes('/rest/v1/cards') && request.method === 'PATCH';
        const isProfiles = url.includes('/rest/v1/profiles') && request.method === 'PATCH';
        let key = null;
        if (isUpload) key = 'upload';
        else if (isCards && request.postData?.includes('"image_path":null')) key = 'cardRemove';
        else if (isCards) key = 'cardSave';
        else if (isProfiles && request.postData?.includes('"avatar_url":null')) key = 'avatarRemove';
        else if (isProfiles && request.postData?.includes('"avatar_url"')) key = 'avatarSave';
        if (key && failures[key] > 0 && event.responseStatusCode >= 200 && event.responseStatusCode < 300) {
          failures[key]--; intercepted[key]++;
          await browser.cmd('Fetch.failRequest', { requestId: event.requestId, errorReason: 'Failed' });
        } else await browser.cmd('Fetch.continueRequest', { requestId: event.requestId });
      } catch (error) { routeErrors.push(error.message); }
    });
    await browser.cmd('Fetch.enable', { patterns: [
      { urlPattern: '*/storage/v1/object/card-art/*', requestStage: 'Response' },
      { urlPattern: '*/rest/v1/cards*', requestStage: 'Response' },
      { urlPattern: '*/rest/v1/profiles*', requestStage: 'Response' },
    ] });

    failures.upload = 1; failures.cardSave = 1;
    await browser.navigate('/collection');
    await browser.wait(`!!document.querySelector('[data-testid="card-creature-${cardId}"]')`, 40_000);
    await browser.click(`[data-testid="card-creature-${cardId}"]`);
    await browser.wait('!!document.querySelector("[data-testid=input-card-art]")');
    await uploadFixture(browser, '[data-testid=input-card-art]', '#347db2');
    await browser.click('[data-testid=button-save-card-art]');
    await browser.wait('!document.querySelector("[data-testid=input-card-art]")', 35_000);
    assert.equal(intercepted.upload, 1); assert.equal(intercepted.cardSave, 1);
    let savedCard = await service.from('cards').select('image_path,shared_image_path').eq('id', cardId).single();
    if (savedCard.error) throw savedCard.error;
    const cardArtPath = savedCard.data.image_path;
    paths.push(cardArtPath);
    assert(cardArtPath && cardArtPath !== oldPath);
    assert.equal(savedCard.data.shared_image_path, 'shared-fallback', 'Private art remains separate from shared fallback art.');
    assert.equal((await service.storage.from('card-art').download(oldPath)).error, null, 'The replaced image remains while another card and profile reference it.');

    await browser.cmd('Fetch.disable');
    const priorTime = await browser.evaluate('performance.timeOrigin');
    await browser.cmd('Page.reload');
    await browser.wait(`performance.timeOrigin !== ${priorTime} && !!document.querySelector('[data-testid="card-creature-${cardId}"]')`, 40_000);
    await browser.click(`[data-testid="card-creature-${cardId}"]`);
    await browser.wait('!!document.querySelector(".card-editor-layout img")');
    assert.deepEqual(await browser.evaluate('[document.querySelector(".card-editor-layout img")?.naturalWidth,document.querySelector(".card-editor-layout img")?.naturalHeight]'), [1600, 1200], 'The resized card photo loads after refresh.');
    failures.cardRemove = 1;
    await browser.click('[data-testid=button-remove-card-art]');
    await browser.wait('!document.querySelector("[data-testid=button-remove-card-art]")', 30_000);
    assert.equal(intercepted.cardRemove, 1);
    const removedCard = await service.from('cards').select('image_path,shared_image_path').eq('id', cardId).single();
    if (removedCard.error) throw removedCard.error;
    assert.equal(removedCard.data.image_path, null);
    assert.equal(removedCard.data.shared_image_path, 'shared-fallback', 'Removing private art preserves shared artwork priority.');
    assert.equal((await service.storage.from('card-art').download(cardArtPath)).error, null, 'Removal leaves art intact while the second card still references it.');

    await browser.navigate('/settings');
    await browser.wait('!!document.querySelector("[data-testid=input-profile-avatar]")', 40_000);
    failures.upload = 1; failures.avatarSave = 1;
    await uploadFixture(browser, '[data-testid=input-profile-avatar]', '#c16344');
    await browser.click('[data-testid=button-save-profile]');
    await browser.wait("document.body.innerText.includes('Profile details and avatar cosmetics saved.')", 35_000);
    assert.equal(intercepted.upload, 2); assert.equal(intercepted.avatarSave, 1);
    const profile = await service.from('profiles').select('avatar_url').eq('id', userId).single();
    if (profile.error) throw profile.error;
    const avatarPath = profile.data.avatar_url;
    paths.push(avatarPath);
    assert(avatarPath && avatarPath !== oldPath);
    assert.equal((await service.storage.from('card-art').download(oldPath)).error, null, 'Replacing the avatar keeps the shared card/profile image.');

    const reference = await service.from('cards').update({ image_path: avatarPath }).eq('id', referenceCardId);
    if (reference.error) throw reference.error;
    await browser.cmd('Fetch.disable');
    const settingsTime = await browser.evaluate('performance.timeOrigin');
    await browser.cmd('Page.reload');
    await browser.wait(`performance.timeOrigin !== ${settingsTime} && !!document.querySelector("[data-testid=button-remove-avatar]")`, 40_000);
    await browser.wait('!!document.querySelector(".profile-layout img[src]") && document.querySelector(".profile-layout img[src]").naturalWidth > 0', 15_000);
    assert.deepEqual(await browser.evaluate('[document.querySelector(".profile-layout img[src]")?.naturalWidth,document.querySelector(".profile-layout img[src]")?.naturalHeight]'), [1600, 1200], 'The resized avatar loads after refresh.');
    await browser.cmd('Fetch.enable', { patterns: [{ urlPattern: '*/rest/v1/profiles*', requestStage: 'Response' }] });
    failures.avatarRemove = 1;
    await browser.click('[data-testid=button-remove-avatar]');
    await browser.click('[data-testid=button-save-profile]');
    await browser.wait("document.body.innerText.includes('Profile details and avatar cosmetics saved.')", 35_000);
    assert.equal(intercepted.avatarRemove, 1);
    const removedAvatar = await service.from('profiles').select('avatar_url').eq('id', userId).single();
    if (removedAvatar.error) throw removedAvatar.error;
    assert.equal(removedAvatar.data.avatar_url, null);
    assert.equal((await service.storage.from('card-art').download(avatarPath)).error, null, 'Removing the avatar keeps the image while a card references the same file.');
    assert.deepEqual(routeErrors, []);
    console.log('PASS: card/avatar uploads and saves recover from dropped success responses; saved photos persist after refresh; replacing/removing art preserves any file still referenced by a card or profile; private/shared card art stays distinct.');
  } finally {
    browser?.close();
    if (targetId) await fetch(`http://127.0.0.1:${port}/json/close/${targetId}`).catch(() => {});
    if (userId) {
      const uniquePaths = [...new Set(paths.filter(Boolean))];
      if (uniquePaths.length) await service.storage.from('card-art').remove(uniquePaths);
      const deleted = await service.auth.admin.deleteUser(userId);
      if (deleted.error) throw deleted.error;
    }
  }
}

async function uploadFixture(browser, selector, color) {
  const result = await browser.evaluate(`(async()=>{const canvas=document.createElement('canvas');canvas.width=3200;canvas.height=2400;const ctx=canvas.getContext('2d');ctx.fillStyle=${JSON.stringify(color)};ctx.fillRect(0,0,canvas.width,canvas.height);const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));const transfer=new DataTransfer();transfer.items.add(new File([blob],'phone-photo.png',{type:'image/png'}));const input=document.querySelector(${JSON.stringify(selector)});input.files=transfer.files;input.dispatchEvent(new Event('change',{bubbles:true}));return blob.size;})()`);
  assert(result > 0);
}

main().catch(error => { console.error(error); process.exitCode = 1; });
