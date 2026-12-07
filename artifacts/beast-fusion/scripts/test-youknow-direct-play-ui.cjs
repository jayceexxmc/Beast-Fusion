// Isolated real Auth accounts and real game API; fixture writes affect only their disposable room.
const fs = require('node:fs'), crypto = require('node:crypto'), assert = require('node:assert/strict');
const { browserTab, sleep } = require('./browser-test-tools.cjs');
const { createClient } = require('../node_modules/@supabase/supabase-js');
const root = require('node:path').resolve(__dirname, '../../..');
const pgDir = fs.readdirSync(root + '/node_modules/.pnpm').find(n => n.startsWith('pg@'));
const { Client } = require(root + `/node_modules/.pnpm/${pgDir}/node_modules/pg`);
async function main() {
  const service = createClient(process.env.VITE_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
  const users = []; let db, b, socket, command, context, rid;
  try {
    db = new Client({ connectionString: process.env.SUPABASE_DATABASE_URL, connectionTimeoutMillis:15000, query_timeout:30000, ssl: { ca: fs.readFileSync('/tmp/supabase-ca.crt', 'utf8'), rejectUnauthorized: true } }); await db.connect();
    for (let i = 0; i < 2; i++) {
      const tag = crypto.randomBytes(6).toString('hex'), email = `direct-${tag}@example.test`, password = crypto.randomBytes(24).toString('base64url');
      const c = await service.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { username: 'DirectQA' + tag } }); if (c.error) throw c.error;
      const client = createClient(process.env.VITE_SUPABASE_URL, process.env.VITE_SUPABASE_ANON_KEY, { auth: { persistSession: false } });
      users.push({ uid: c.data.user.id, client, email, password });
      const auth = await client.auth.signInWithPassword({ email, password }); if (auth.error) throw auth.error;
      users[i].token = auth.data.session.access_token;
      const init = await client.rpc('initialize_profile'); if (init.error) throw init.error;
      users[i].avatar = `${users[i].uid}/avatars/${crypto.randomUUID()}.png`;
      const upload = await client.storage.from('card-art').upload(users[i].avatar,Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l1sAAAAASUVORK5CYII=','base64'),{contentType:'image/png'});
      if(upload.error)throw upload.error;
      await db.query('update public.profiles set avatar_url=$2 where id=$1',[users[i].uid,users[i].avatar]);
    }
    async function api(action, body, user = users[0]) {
      const r = await fetch('http://127.0.0.1:80/api/beast/minigames/' + action, {
        method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${user.token}`, 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}),
      }); const data = await r.json(); if (!r.ok) throw Error(data.error || JSON.stringify(data)); return data;
    }
    const room = await api('create', { game: 'youknow', capacity: 2, private: true, mode: 'solo' }); rid = room.room.id;
    await api('join', { code: room.room.code }, users[1]);
    await api('ready', { room_id: rid }); await api('ready', { room_id: rid }, users[1]); await api('start', { room_id: rid });
    const avatarState=await api(`state?room_id=${rid}`);
    assert(avatarState.seats.every(s=>s.avatar_url&&!('avatar_path'in s)));
    for(const seat of avatarState.seats)assert.equal((await fetch(seat.avatar_url)).status,200);
    assert.equal(avatarState.state.players.find(p=>p.seat===1).cards,undefined);
    await db.query('update public.profiles set avatar_url=$2 where id=$1',[users[0].uid,users[1].avatar]);
    assert.equal((await api(`state?room_id=${rid}`)).seats.find(p=>p.seat===0).avatar_url,null,'Cannot sign another user’s avatar');
    await db.query('update public.profiles set avatar_url=$2 where id=$1',[users[0].uid,users[0].avatar]);
    const meta = await (await fetch('http://127.0.0.1:9230/json/version')).json(); socket = new WebSocket(meta.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
    let seq = 0; const pending = new Map();
    socket.onmessage = e => { const m = JSON.parse(e.data); if (m.id) { const p = pending.get(m.id); if (p) { pending.delete(m.id); m.error ? p.reject(Error(m.error.message)) : p.resolve(m.result); } } };
    command = (method, params = {}) => new Promise((resolve, reject) => { const id = ++seq; pending.set(id, { resolve, reject }); socket.send(JSON.stringify({ id, method, params })); });
    context = (await command('Target.createBrowserContext')).browserContextId;
    b = await browserTab((await command('Target.createTarget', { url: 'about:blank', browserContextId: context })).targetId, 9230);
    await b.navigate(`/minigames/room/${rid}`); await b.wait("!!document.querySelector('[data-testid=input-email]')");
    await b.fill('[data-testid=input-email]', users[0].email); await b.fill('[data-testid=input-password]', users[0].password); await b.click('[data-testid=button-auth-submit]');
    await b.wait("!!document.querySelector('[data-testid=yk-field]')");
    console.log('Authenticated YouKnow board loaded.');
    async function current() { return (await db.query('select state from public.bf_mini_rooms where id=$1', [rid])).rows[0].state; }
    const original = await current();
    const make = (id, color = 'red', value = '5') => ({ ...original.deck[0], id, name: 'QA Otter', image_path: null, shared_image_path: null, color, value, label: value === 'wild' ? 'Wild' : value === 'draw4' ? '+4' : value });
    let step = original.step + 100;
    async function seed(hand, options = {}) {
      const st = structuredClone(original); step += 20; st.step = step; st.current_seat = options.turn ?? 0; st.active_color = 'red';
      st.deadline = new Date(Date.now() + 3600000).toISOString(); st.discard = [make('qa-top', 'red', '3')];
      st.players[0].hand = hand; st.players[1].hand = [make('other-1', 'blue', '2'), make('other-2', 'green', '7'), make('other-3', 'yellow', '8')];
      st.deck = Array.from({ length: 24 }, (_, i) => make(`deck-${i}`, 'red', '6'));
      delete st.results; delete st.reveal_until; delete st.drawn_id; st.message = 'QA layout fixture';
      await db.query('update public.bf_mini_rooms set state=$2::jsonb,version=version+1 where id=$1', [rid, JSON.stringify(st)]);
      await api(`state?room_id=${rid}`, undefined, users[1]);
      await b.wait(`document.querySelector('.mg-status')?.innerText.includes('Step ${step}')`);
    }
    async function trustedClick(selector) {
      await b.wait(`!!document.querySelector(${JSON.stringify(selector)})`);
      await b.evaluate(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({block:'center',inline:'center',behavior:'instant'})`);
      const p = await b.evaluate(`(()=>{const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2}})()`);
      assert(await b.evaluate(`document.querySelector(${JSON.stringify(selector)}).contains(document.elementFromPoint(${p.x},${p.y}))`),'Trusted click must hit intended control, not fixed mobile navigation');
      await b.cmd('Input.dispatchMouseEvent', { type: 'mousePressed', x: p.x, y: p.y, button: 'left', clickCount: 1 });
      await b.cmd('Input.dispatchMouseEvent', { type: 'mouseReleased', x: p.x, y: p.y, button: 'left', clickCount: 1 });
    }
    if(!process.env.COIN_TALLY_ONLY){
    const ordinary = make('qa-play'), blocked = make('qa-blocked', 'blue', '9'), wild = make('qa-wild', 'wild', 'wild');
    await seed([ordinary, blocked, wild, ...Array.from({ length: 17 }, (_, i) => make('qa-many-' + i, 'green', '8'))]);
    assert.equal(await b.evaluate("getComputedStyle(document.querySelector('.mg-card.dimmed')).opacity"), '0.45');
    assert.equal(await b.evaluate("!!document.querySelector('[data-testid=button-play]')"), false);
    assert.equal(await b.evaluate("document.documentElement.scrollWidth<=innerWidth"), true);
    assert.equal(await b.evaluate("document.querySelector('.ykb-hand').scrollWidth>document.querySelector('.ykb-hand').clientWidth"), true);
    await trustedClick('[data-testid=card-mini-qa-blocked]'); assert.equal((await current()).step, step);
    await trustedClick('[data-testid=card-mini-qa-play]'); await b.wait(`!document.querySelector('[data-testid=card-mini-qa-play]')`);
    assert.equal((await current()).discard.at(-1).id, ordinary.id);
    assert.equal((await current()).players[0].hand.length, 19);
    await seed([wild, blocked, make('qa-third', 'green', '6')]);
    await trustedClick('[data-testid=card-mini-qa-wild]'); await b.wait("!!document.querySelector('[data-testid=overlay-wild-color]')");
    assert.equal(await b.evaluate("document.activeElement.dataset.testid"), 'button-wild-red');
    await trustedClick('[data-testid=button-wild-cancel]'); assert.equal((await current()).step, step);
    await trustedClick('[data-testid=card-mini-qa-wild]'); await trustedClick('[data-testid=button-wild-blue]');
    await b.wait("document.querySelector('[data-testid=text-active-color]')?.innerText.toLowerCase().includes('blue')");
    assert.equal((await current()).active_color, 'blue'); assert.equal((await current()).discard.at(-1).id, wild.id);
    await seed([ordinary, blocked]); await trustedClick('[data-testid=button-call-youknow]');
    await trustedClick('[data-testid=card-mini-qa-play]'); await b.wait("document.querySelector('.mg-status')?.innerText.includes('Step '+ " + (step + 1) + ")");
    assert.equal((await current()).players[0].hand.length, 1, 'Calling prevents two-card penalty');
    await seed([ordinary, blocked]); await trustedClick('[data-testid=card-mini-qa-play]'); await sleep(700);
    assert.equal((await current()).players[0].hand.length, 3, 'Missing call retains server penalty');
    for(const value of ['skip','draw2','draw4','reverse']){
      console.log('Checking diagram action:',value);
      const actionCard=make('qa-'+value,value==='draw4'?'wild':'red',value);
      await seed([actionCard,blocked,make('qa-spare','green','6')]);
      await trustedClick(`[data-testid=card-mini-qa-${value}]`);
      if(value==='draw4')await trustedClick('[data-testid=button-wild-red]');
      await b.wait("document.querySelector('[data-testid=yk-dir-seat-1]')?.innerText.includes('SKIPPED')");
      assert.equal((await current()).turn_event.skipped_seat,1);
      assert.equal((await current()).current_seat,0);
      assert.equal(await b.evaluate("/now|due/i.test(document.querySelector('[data-testid=yk-dir-seat-0]')?.innerText)"),true);
      if(value==='reverse')assert.equal(await b.evaluate("document.querySelector('[data-testid=text-yk-direction]')?.innerText.includes('Reversed')"),true);
      await trustedClick('[data-testid=button-draw-pile]');
      await b.wait("!document.querySelector('.ykd-skipped')");
    }
    await seed([ordinary, blocked, make('qa-third', 'green', '6')]); await trustedClick('[data-testid=button-draw-pile]');
    await b.wait("!!document.querySelector('[data-testid=button-pass]')");
    assert.equal((await current()).players[0].hand.length, 4);
    assert.equal(await b.evaluate("document.querySelectorAll('.ykb-hand button.playable').length"), 1, 'Only drawn card is playable');
    await trustedClick('[data-testid=button-pass]'); await b.wait("!document.querySelector('[data-testid=button-pass]')");
    assert.equal((await current()).current_seat, 1);
    await seed([ordinary, blocked, make('qa-third', 'green', '6')], { turn: 1 });
    assert.equal(await b.evaluate("document.querySelector('[data-testid=button-draw-pile]').disabled"), true);
    assert.equal(await b.evaluate("document.querySelectorAll('.ykb-hand button.playable').length"), 0);
    await seed([wild, blocked, make('qa-third', 'green', '6')]);
    await trustedClick('[data-testid=card-mini-qa-wild]');
    await seed([wild, blocked, make('qa-third', 'green', '6')], { turn: 1 });
    await b.wait("!document.querySelector('[data-testid=overlay-wild-color]')");
    await seed([ordinary, blocked, wild, ...Array.from({ length: 17 }, (_, i) => make('qa-many-' + i, 'green', '8'))]);
    for (const [width, height] of [[390, 844], [320, 740], [844, 390], [1280, 900]]) {
      await b.cmd('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 900 }); await sleep(300);
      assert.equal(await b.evaluate("document.documentElement.scrollWidth<=innerWidth"), true, `${width} wide: no page overflow`);
      assert.equal(await b.evaluate("new Set([...document.querySelectorAll('.ykb-slot')].map(e=>Math.round(e.getBoundingClientRect().top))).size"), 1, 'Single-row hand');
    }
    await b.cmd('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    await b.cmd('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    assert.equal(await b.evaluate("getComputedStyle(document.querySelector('.ykb-hand .playable')).transform"), 'none');
    fs.writeFileSync('/tmp/beast-youknow-direct-play-mobile.png', Buffer.from((await b.cmd('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
    await seed([ordinary,blocked]);
    const beforeLayout=(await current()).step;
    await b.cmd('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'no-preference'}]});
    await trustedClick('[data-testid=button-layout-avatar]');
    await b.wait("!!document.querySelector('[data-testid=yk-avatar-table]')");
    assert.equal((await current()).step,beforeLayout);
    await b.wait("document.querySelector('[data-testid=yk-avatar-seat-0] img')?.naturalWidth>0");
    await b.wait("document.querySelector('[data-testid=yk-avatar-seat-1] img')?.naturalWidth>0");
    await b.evaluate(`window.__ykFx={play:0,deal:0,exposedDrawFace:false};window.__ykObserver=new MutationObserver(ms=>ms.forEach(m=>m.addedNodes.forEach(n=>{if(n.nodeType!==1)return;const plays=n.matches('.ykat-flight')?[n]:[...n.querySelectorAll('.ykat-flight')],deals=n.matches('[data-testid^="fx-yk-deal-"]')?[n]:[...n.querySelectorAll('[data-testid^="fx-yk-deal-"]')];window.__ykFx.play+=plays.length;window.__ykFx.deal+=deals.length;if(deals.some(d=>d.querySelector('img')))window.__ykFx.exposedDrawFace=true})));window.__ykObserver.observe(document.body,{childList:true,subtree:true})`);
    await trustedClick('[data-testid=button-avatar-call-youknow]');
    await trustedClick('[data-testid=button-layout-original]');
    assert.equal(await b.evaluate("document.querySelector('[data-testid=button-call-youknow]').getAttribute('aria-pressed')"),'true');
    await trustedClick('[data-testid=button-layout-avatar]');
    assert.equal(await b.evaluate("document.querySelector('[data-testid=button-avatar-call-youknow]').getAttribute('aria-pressed')"),'true');
    await trustedClick('[data-testid=card-mini-qa-play]');await b.wait(`document.querySelector('.mg-status')?.innerText.includes('Step ${step+1}')`);
    assert.equal((await current()).players[0].hand.length,1);
    assert(await b.evaluate('window.__ykFx.play>0'),'Real play triggers card flight');
    await seed([wild,blocked,ordinary]);await trustedClick('[data-testid=card-mini-qa-wild]');
    await trustedClick('[data-testid=button-wild-cancel]');assert.equal((await current()).step,step);
    await trustedClick('[data-testid=card-mini-qa-wild]');await trustedClick('[data-testid=button-wild-blue]');
    await b.wait("document.querySelector('[data-testid=text-avatar-active-color]')?.innerText.toLowerCase().includes('blue')");
    assert.equal((await current()).discard.at(-1).id,wild.id);
    await seed([ordinary,blocked,wild]);
    await trustedClick('[data-testid=button-avatar-draw-pile]');await b.wait("!!document.querySelector('[data-testid=button-avatar-pass]')");
    await b.wait('window.__ykFx.deal>0');assert.equal(await b.evaluate('window.__ykFx.exposedDrawFace'),false);
    assert.equal(await b.evaluate("document.querySelectorAll('[data-testid^=yk-avatar-hand] button.playable').length"),1);
    await trustedClick('[data-testid=button-avatar-pass]');await b.wait("!document.querySelector('[data-testid=button-avatar-pass]')");
    await seed([ordinary,blocked,wild],{turn:1});
    assert.equal(await b.evaluate("document.querySelector('[data-testid=button-avatar-draw-pile]').disabled"),true);
    await seed([ordinary,blocked,wild]);
    const storedStep=(await current()).step;await b.evaluate('window.__oldYouknowDocument=1');await b.cmd('Page.reload');
    await b.wait("window.__oldYouknowDocument!==1&&!!document.querySelector('[data-testid=yk-avatar-table]')");
    assert.equal((await current()).step,storedStep);
    assert.equal(await b.evaluate("document.querySelector('[data-testid=button-layout-avatar]').getAttribute('aria-checked')"),'true');
    fs.mkdirSync(root+'/generated-artifacts/youknow-avatar',{recursive:true});
    fs.writeFileSync(root+'/generated-artifacts/youknow-avatar/two-mobile.png',Buffer.from((await b.cmd('Page.captureScreenshot',{format:'png'})).data,'base64'));
    await trustedClick('[data-testid=button-layout-original]');
    await db.query('delete from public.bf_mini_rooms where id=$1',[rid]);
    const four=await api('create',{game:'youknow',capacity:4,private:true,mode:'teams'});rid=four.room.id;
    await api('join',{code:four.room.code},users[1]);
    await api('ready',{room_id:rid});await api('ready',{room_id:rid},users[1]);
    await api('fill_bots',{room_id:rid});await api('start',{room_id:rid});
    const fourState=await current();
    fourState.direction=-1;fourState.current_seat=0;
    fourState.turn_event={step:fourState.step-1,actor:2,skipped_seat:1,reason:'draw2',next_seat:0};
    await db.query('update public.bf_mini_rooms set state=$2::jsonb,version=version+1 where id=$1',[rid,JSON.stringify(fourState)]);
    await b.navigate(`/minigames/room/${rid}`);
    await b.wait("document.querySelectorAll('.ykd-chip').length===4 && !!document.querySelector('.ykd-skipped')");
    assert.equal(await b.evaluate("Array.from(document.querySelectorAll('.ykd-chip')).map(e=>e.dataset.testid).join(',')"),'yk-dir-seat-2,yk-dir-seat-1,yk-dir-seat-0,yk-dir-seat-3');
    assert.equal(await b.evaluate("/up next/i.test(document.querySelector('[data-testid=yk-dir-seat-3]')?.innerText)"),true);
    assert.equal(await b.evaluate("document.documentElement.scrollWidth>innerWidth+2"),false);
    assert.equal(await b.evaluate("(()=>{const field=document.querySelector('[data-testid=yk-direction]').getBoundingClientRect();return [...document.querySelectorAll('.ykd-chip')].every(e=>{const r=e.getBoundingClientRect();return r.left>=field.left&&r.right<=field.right})})()"),true,'All diagram seats including next player visible without horizontal scroll');
    fs.writeFileSync('/tmp/beast-youknow-four-player-mobile.png',Buffer.from((await b.cmd('Page.captureScreenshot',{format:'png'})).data,'base64'));
    await b.cmd('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
    const fieldHeight=await b.evaluate("document.querySelector('[data-testid=yk-field]').getBoundingClientRect().height");
    assert(fieldHeight<360,`Desktop playmat should be compact, got ${fieldHeight}px`);
    fs.writeFileSync('/tmp/beast-youknow-four-player-desktop.png',Buffer.from((await b.cmd('Page.captureScreenshot',{format:'png'})).data,'base64'));
    await trustedClick('[data-testid=button-layout-avatar]');
    await b.wait("document.querySelectorAll('[data-testid^=yk-avatar-seat-]').length===4");
    await b.wait("!!document.querySelector('[data-testid=yk-avatar-direction-arrow] .ykat-arrow-head')?.getAttribute('d')");
    assert.deepEqual(await b.evaluate("(()=>{const a=document.querySelector('[data-testid=yk-avatar-direction-arrow]');return [a.dataset.fromSeat,a.dataset.nextSeat,a.dataset.dir,a.dataset.to]})()"),['0','3','reversed','right']);
    assert.equal(await b.evaluate("document.querySelector('[data-testid=yk-avatar-seat-1]').textContent.includes('SKIPPED')"),true);
    assert.equal(await b.evaluate("document.querySelector('[data-testid=text-avatar-direction]').textContent.includes('Reversed')"),true);
    const projected=await api(`state?room_id=${rid}`);
    assert(projected.seats.filter(s=>s.is_bot).every(s=>s.avatar_url===null));
    assert(projected.state.players.filter(s=>s.seat!==0).every(s=>s.cards===undefined));
    for(const[width,height,label]of[[390,844,'teams-portrait'],[320,740,'small-portrait'],[844,390,'teams-landscape'],[1280,900,'desktop-dark']]){
     await b.cmd('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<900});
     if(label==='desktop-dark')await b.evaluate("document.documentElement.dataset.theme='dark';document.documentElement.classList.add('dark')");
     await sleep(300);
     assert.equal(await b.evaluate('document.documentElement.scrollWidth<=innerWidth+1'),true,'Avatar layout fits '+label);
     assert.equal(await b.evaluate("(()=>{const f=document.querySelector('[data-testid=yk-avatar-table]').getBoundingClientRect();return [...document.querySelectorAll('[data-testid^=yk-avatar-seat-]')].every(e=>{const r=e.getBoundingClientRect();return r.left>=f.left-1&&r.right<=f.right+1})})()"),true,'All avatar seats fit '+label);
     fs.writeFileSync(root+`/generated-artifacts/youknow-avatar/${label}.png`,Buffer.from((await b.cmd('Page.captureScreenshot',{format:'png'})).data,'base64'));
    }
    await b.cmd('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
    await b.cmd('Emulation.setDeviceMetricsOverride',{width:844,height:390,deviceScaleFactor:1,mobile:true});
    const fsState=await current();fsState.current_seat=0;fsState.step+=20;fsState.deadline=new Date(Date.now()+3600000).toISOString();
    fsState.players[0].hand=[make('qa-fs-wild','wild','wild'),ordinary,blocked];
    fsState.direction=1;delete fsState.turn_event;delete fsState.reveal_until;
    await db.query('update public.bf_mini_rooms set state=$2::jsonb,version=version+1 where id=$1',[rid,JSON.stringify(fsState)]);
    await b.wait(`document.querySelector('.mg-status')?.innerText.includes('Step ${fsState.step}')`);
    assert.deepEqual(await b.evaluate("(()=>{const a=document.querySelector('[data-testid=yk-avatar-direction-arrow]');return [a.dataset.fromSeat,a.dataset.nextSeat,a.dataset.dir,a.dataset.to]})()"),['0','1','clockwise','left']);
     assert.equal(await b.evaluate("document.querySelectorAll('[data-testid=text-avatar-next-player],[data-testid=text-yk-next-player]').length"),0,'No visible Next labels remain in YouKnow');
     assert.equal(await b.evaluate("!document.querySelector('[data-testid=yk-avatar-table]').innerText.includes('Next:')&&!document.querySelector('[data-testid=yk-avatar-table]').innerText.includes('Up next')"),true,'The avatar view contains no Next label');
    await b.evaluate("window.__lockCalls=0;window.__unlockCalls=0;Object.defineProperty(screen.orientation,'lock',{configurable:true,value:async()=>{window.__lockCalls++;throw new DOMException('Unsupported','NotSupportedError')}});Object.defineProperty(screen.orientation,'unlock',{configurable:true,value:()=>{window.__unlockCalls++}});void 0");
    await b.evaluate("window.__avatarBoard=document.querySelector('[data-testid=yk-avatar-table]');void 0");
    await trustedClick('[data-testid=button-youknow-fullscreen]');
    await b.wait("!!document.querySelector('[data-testid=fullscreen-youknow]')");
    assert.equal(await b.evaluate("window.__avatarBoard===document.querySelector('[data-testid=yk-avatar-table]')"),true);
    assert.equal(await b.evaluate("([...document.querySelectorAll('[data-testid^=yk-avatar-seat-]'),document.querySelector('[data-testid=yk-avatar-discard]'),document.querySelector('[data-testid^=yk-avatar-hand]')].every(e=>{const r=e.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth+1&&r.top>=0&&r.bottom<=innerHeight+1}))"),true,'Fullscreen landscape seats/piles/hand all fit');
    await trustedClick('[data-testid=button-youknow-orientation-landscape]');
    await b.wait("document.querySelector('[data-testid=fullscreen-youknow]').dataset.ykOrient==='landscape'");
    assert.equal(await b.evaluate("getComputedStyle(document.querySelector('[data-testid=fullscreen-frame-youknow]')).transform"),'none','Natural landscape is never rotated twice');
     assert.equal(await b.evaluate("getComputedStyle(document.querySelector('.ykat-landscape-meta')).display"),'grid','Landscape status HUD is visible');
     assert.equal(await b.evaluate("getComputedStyle(document.querySelector('.ykat-center-meta')).display"),'none','Landscape hides the old center labels');
     assert.equal(await b.evaluate("getComputedStyle(document.querySelector('.ykat-name')).display"),'none','Landscape hides player usernames');
     assert.equal(await b.evaluate("!document.querySelector('[data-testid=yk-avatar-table]').innerText.includes('Next:')"),true,'Landscape contains no Next label');
    assert.equal(await b.evaluate("(()=>{const q=s=>document.querySelector('[data-testid=yk-avatar-seat-'+s+']').getBoundingClientRect();const c=document.querySelector('[data-testid=yk-avatar-discard]').getBoundingClientRect();return q(2).bottom<=c.top+5&&q(1).left<c.left&&q(3).left>c.right&&q(0).top>c.bottom})()"),true,'Landscape uses desktop around-table seat positions');
    await b.cmd('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
    await b.wait("getComputedStyle(document.querySelector('[data-testid=fullscreen-frame-youknow]')).transform!=='none'");
    await b.wait("([...document.querySelectorAll('[data-testid^=yk-avatar-seat-]'),document.querySelector('[data-testid=yk-avatar-discard]'),document.querySelector('[data-testid^=yk-avatar-hand]')].every(e=>{const r=e.getBoundingClientRect();return r.left>=-1&&r.right<=innerWidth+1&&r.top>=-1&&r.bottom<=innerHeight+1}))");
    assert.equal(await b.evaluate("getComputedStyle(document.querySelector('[data-testid=fullscreen-youknow]')).transform"),'none','Native fullscreen host stays untransformed');
    assert.equal(await b.evaluate("window.__avatarBoard===document.querySelector('[data-testid=yk-avatar-table]')"),true);
    assert.equal(await b.evaluate("([...document.querySelectorAll('[data-testid^=yk-avatar-seat-]'),document.querySelector('[data-testid=yk-avatar-discard]'),document.querySelector('[data-testid^=yk-avatar-hand]')].every(e=>{const r=e.getBoundingClientRect();return r.left>=-1&&r.right<=innerWidth+1&&r.top>=-1&&r.bottom<=innerHeight+1}))"),true,'Rotated portrait fallback fits all seats, piles and hand');
    fs.writeFileSync(root+'/generated-artifacts/youknow-avatar/portrait-rotated-landscape.png',Buffer.from((await b.cmd('Page.captureScreenshot',{format:'png'})).data,'base64'));
    fs.writeFileSync(root+'/generated-artifacts/youknow-avatar/fullscreen-landscape.png',Buffer.from((await b.cmd('Page.captureScreenshot',{format:'png'})).data,'base64'));
    await trustedClick('[data-testid=card-mini-qa-fs-wild]');await b.wait("!!document.querySelector('[data-testid=overlay-wild-color]')");
    assert.equal(await b.evaluate("document.querySelector('[data-testid=fullscreen-youknow]').contains(document.querySelector('[data-testid=overlay-wild-color]'))"),true,'Wild picker visible inside native fullscreen host');
    assert.equal(await b.evaluate("(()=>{const r=document.querySelector('[data-testid=overlay-wild-color]').getBoundingClientRect();return r.left>=-1&&r.right<=innerWidth+1&&r.top>=-1&&r.bottom<=innerHeight+1})()"),true,'Rotated wild picker fits physical viewport');
    await trustedClick('[data-testid=button-wild-blue]');
    await b.wait("document.querySelector('[data-testid=text-avatar-active-color]')?.textContent.toLowerCase().includes('blue')");
    await trustedClick('[data-testid=button-youknow-orientation-auto]');
    await b.wait("!document.querySelector('[data-testid=fullscreen-youknow]').hasAttribute('data-yk-orient')");
    assert.equal(await b.evaluate('window.__unlockCalls'),0,'Unsupported lock never unlocks another owner');
    await b.evaluate("window.__pendingLockCalls=0;Object.defineProperty(screen.orientation,'lock',{configurable:true,value:()=>new Promise(r=>{window.__pendingLockCalls++;window.__resolveLock=r})});void 0");
    await trustedClick('[data-testid=button-youknow-orientation-landscape]');
    await b.wait("typeof window.__resolveLock==='function'");
    await trustedClick('[data-testid=button-youknow-orientation-auto]');
    await b.evaluate('window.__resolveLock();void 0');
    await b.wait('window.__unlockCalls===1');
    assert.equal(await b.evaluate("document.querySelector('[data-testid=fullscreen-youknow]').hasAttribute('data-yk-orient')"),false,'Late successful lock cannot override Auto');
    await trustedClick('[data-testid=button-youknow-orientation-landscape]');
    await b.wait("document.querySelector('[data-testid=fullscreen-youknow]').hasAttribute('data-yk-orient')");
    await trustedClick('[data-testid=button-youknow-orientation-auto]');
    await trustedClick('[data-testid=button-youknow-orientation-landscape]');
    assert.equal(await b.evaluate('window.__pendingLockCalls'),2,'Rapid toggles never overlap native lock requests');
    await trustedClick('[data-testid=button-youknow-exit-fullscreen]');
    await b.evaluate('window.__resolveLock();void 0');await b.wait('window.__unlockCalls===2');
    assert.equal(await b.evaluate("window.__avatarBoard===document.querySelector('[data-testid=yk-avatar-table]')"),true);
    console.log('PASS stable fullscreen phone landscape, all seats/piles/hand inside viewport, functional native-fullscreen wild picker and safe exit.');
    console.log('PASS clockwise/reversed directional arrows and named next seat; desktop-style Landscape, rotated portrait fallback, real transformed card input/wild picker, Auto and late-lock cleanup.');
    console.log('PASS optional avatar table: authorized avatars, private hands, switching/call state, wild/draw/pass, persistence, bots/teams/skip/reverse, mobile/dark bounds.');
    const botState=await current();botState.current_seat=2;botState.direction=-1;botState.step+=20;
    botState.active_color='red';botState.discard=[make('qa-bot-top','red','3')];
    delete botState.players[2].last_played;delete botState.reveal_until;
    botState.deadline=new Date(Date.now()+3600000).toISOString();
    botState.players[2].hand=[make('qa-bot-red','red','5'),make('qa-bot-red2','red','6'),make('qa-bot-red3','red','7')];
    await db.query('update public.bf_mini_rooms set state=$2::jsonb,version=version+1 where id=$1',[rid,JSON.stringify(botState)]);
    for(let n=0;n<30;n++){
      const state=await current();
      if(state.players[2].last_played){
        assert(Date.parse(state.reveal_until)-Date.now()<=3000,'Real bot reveal never exceeds 3 seconds');
        assert(state.turn_event.actor===2 && state.turn_event.next_seat===1);
        break;
      }
      if(n===29)throw Error('Real bot did not play promptly');
      await sleep(250);
    }
    }
    fs.mkdirSync(root+'/generated-artifacts/youknow-victory',{recursive:true});
    for(const variant of ['original','avatar','rotated','bot-team-reduced']){
      await db.query('delete from public.bf_mini_rooms where id=$1',[rid]);rid=null;
      const teams=variant==='bot-team-reduced',winSeat=teams?2:0;
      const created=await api('create',{game:'youknow',capacity:teams?4:2,private:true,mode:teams?'teams':'solo'});rid=created.room.id;
      await api('join',{code:created.room.code},users[1]);
      await api('ready',{room_id:rid});await api('ready',{room_id:rid},users[1]);
      if(teams)await api('fill_bots',{room_id:rid});
      await api('start',{room_id:rid});
      // Real completion and settlement, but disposable users never roll global discoveries.
      for(const u of users)await db.query("insert into public.bf_completion_card_drops(user_id,source,source_id,roll,status) values($1,'youknow',$2,99,'miss') on conflict do nothing",[u.uid,rid]);
      await b.cmd('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
      await b.cmd('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:teams?'reduce':'no-preference'}]});
      await b.navigate('/minigames/room/'+rid);await b.wait("!!document.querySelector('.mg-status')");
      await trustedClick(`[data-testid=button-layout-${variant==='original'?'original':'avatar'}]`);
      const last=await current();last.current_seat=winSeat;last.step+=20;last.active_color='red';last.discard=[make('qa-final-top','red','3')];delete last.turn_event;delete last.results;
      last.deadline=new Date(Date.now()+3600000).toISOString();delete last.reveal_until;
      for(const p of last.players)p.hand=[make(`qa-end-${p.seat}-a`,'red','5'),make(`qa-end-${p.seat}-b`,'red','6'),make(`qa-end-${p.seat}-c`,'red','7')];
      last.players[winSeat].hand=[make('qa-final-discard','red','5')];
      if(teams)last.reveal_until=new Date(Date.now()+5000).toISOString();
      await db.query('update public.bf_mini_rooms set state=$2::jsonb,version=version+1 where id=$1',[rid,JSON.stringify(last)]);
      await b.wait(`document.querySelector('.mg-status')?.innerText.includes('Step ${last.step}')`);
      if(variant==='rotated'){
        await trustedClick('[data-testid=button-youknow-fullscreen]');await b.wait("!!document.querySelector('[data-testid=fullscreen-youknow]')");
        await trustedClick('[data-testid=button-youknow-orientation-landscape]');await b.wait("!!document.querySelector('[data-testid=fullscreen-youknow][data-yk-orient]')");
      }
      await b.evaluate("window.__sameFinalTable=document.querySelector('.mg-table');void 0");
      await b.evaluate("window.__coinSamples=[];window.__coinObserver=new MutationObserver(()=>{const e=document.querySelector('[data-testid=text-minigame-coins] [data-testid=coin-tally]');if(e)window.__coinSamples.push(Number(e.dataset.value));});window.__coinObserver.observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['data-value']});void 0");
      if(!teams)await trustedClick('[data-testid=card-mini-qa-final-discard]');
      await b.wait("!!document.querySelector('[data-testid=yk-victory-final-discard]')");
      assert.equal(await b.evaluate("window.__sameFinalTable===document.querySelector('.mg-table')"),true,'Final play keeps same mounted table');
      assert.equal(await b.evaluate("!!document.querySelector('.mg-results')"),false);
      const completed=await api(`state?room_id=${rid}`);assert.equal(completed.room.status,'completed');
      assert.equal(completed.state.discard.at(-1).id,'qa-final-discard');assert.equal(completed.state.players.find(p=>p.seat===winSeat).count,0);
      const beforeXP=await db.query('select total_xp from public.profiles where id=$1',[users[0].uid]);
      await b.wait("!!document.querySelector('[data-testid=text-yk-victory]')");
      assert.equal(await b.evaluate("document.querySelector('[data-testid=text-yk-victory]').textContent"),last.players[winSeat].name+' Won!');
       assert.equal(await b.evaluate(`!!document.querySelector('[data-testid="yk-victory-winner-${winSeat}"] .player-avatar')`),true,'Victory shows the winning player avatar');
      if(teams){
        assert.equal(await b.evaluate("!!document.querySelector('[data-testid=yk-victory-confetti]')"),false);
        assert((await b.evaluate("document.querySelector('[data-testid=text-yk-victory-sub]').textContent")).includes('Team 1 wins'));
      }else{
        assert.equal(await b.evaluate("document.querySelector('[data-testid=yk-victory-confetti]').children.length"),42);
        await sleep(850);
        assert(await b.evaluate("Array.from(document.querySelectorAll('[data-testid=yk-victory-confetti] i')).some(e=>getComputedStyle(e).transform!=='none')"));
      }
      assert.equal(await b.evaluate("(()=>{const r=document.querySelector('[data-testid=yk-victory-overlay]').getBoundingClientRect();return r.left>=-1&&r.right<=innerWidth+1&&r.top>=-1&&r.bottom<=innerHeight+1})()"),true,'Victory overlay fits '+variant);
      if(variant==='rotated')assert.equal(await b.evaluate("document.querySelector('[data-testid=fullscreen-frame-youknow]').contains(document.querySelector('[data-testid=yk-victory-overlay]'))"),true);
      fs.writeFileSync(root+`/generated-artifacts/youknow-victory/${variant}.png`,Buffer.from((await b.cmd('Page.captureScreenshot',{format:'png'})).data,'base64'));
      if(variant!=='original')await trustedClick('[data-testid=button-yk-victory-continue]');
      await b.wait("!!document.querySelector('.mg-results')&&!document.querySelector('[data-testid=yk-victory-overlay]')");
      await b.wait("document.querySelector('[data-testid=text-minigame-coins] [data-testid=coin-tally]')?.dataset.animating==='false'");
      const weekly=(await db.query(`select t.won_coins,t.wins,e.amount,
        (select sum(c.amount)::bigint from public.bf_coin_events c where c.user_id=e.user_id and c.kind='minigame'
         and c.amount>0 and c.details->>'game'='youknow' and c.details->>'outcome'='win'
         and c.event_key like 'mini-result:%' and public.bf_ranked_week_start(c.created_at)=t.week_start) expected
        from public.bf_coin_events e join public.bf_youknow_weekly_entries t on t.user_id=e.user_id
         and t.week_start=public.bf_ranked_week_start(e.created_at)
        where e.event_key=$1 and e.amount>0 and e.details->>'outcome'='win'`,['mini-result:'+rid])).rows;
      assert(weekly.length>0);for(const row of weekly){assert.equal(row.won_coins,row.expected);assert(Number(row.wins)>=1);assert(Number(row.amount)>0)}
      const payout=await b.evaluate("(()=>{const e=document.querySelector('[data-testid=text-minigame-coins] [data-testid=coin-tally]');window.__coinObserver.disconnect();return{target:Number(e.dataset.target),value:Number(e.dataset.value),samples:window.__coinSamples,label:e.getAttribute('aria-label'),text:e.textContent}})()");
      assert.equal(payout.value,payout.target);assert(payout.target>0);
      if(teams)assert(payout.samples.every(n=>n===payout.target),'Reduced motion shows exact final amount without rolling');
      else{assert.equal(payout.samples[0],0);assert(payout.samples.some(n=>n>0&&n<payout.target));assert(payout.samples.every((n,i,a)=>i===0||n>=a[i-1]),'Coin tally never goes backwards');}
      assert.equal(payout.text,'+'+payout.target+' coins');assert.equal(payout.label,payout.text);
      console.log('PASS exact, monotonic 0-to-payout YouKnow coin tally and accessible final amount: '+variant);
      await api(`state?room_id=${rid}`);await api(`state?room_id=${rid}`);
      assert.equal((await db.query('select total_xp from public.profiles where id=$1',[users[0].uid])).rows[0].total_xp,beforeXP.rows[0].total_xp,'Presentation/read requests never reaward XP');
      await b.evaluate('window.__oldVictoryDocument=1');await b.cmd('Page.reload');
      await b.wait("window.__oldVictoryDocument!==1&&!!document.querySelector('.mg-results')");
      assert.equal(await b.evaluate("!!document.querySelector('[data-testid=yk-victory-overlay]')||!!document.querySelector('[data-testid=yk-victory-final-discard]')"),false,'Completed refresh never replays celebration');
      console.log('PASS real final discard -> golden victory -> results: '+variant+'; same table, correct winner, confetti/reduced motion, no duplicate XP or refresh replay.');
    }
    if(!process.env.COIN_TALLY_ONLY)console.log('PASS: real authenticated game API, one-tap play, blocked cards, Wild cancel/pick/stale turn, call/penalty, draw/pass, drawn-only and waiting locks, 20-card horizontal hand, four viewports and reduced motion.');
  } catch (e) {
    console.error('YouKnow UI check failed:',e.stack||e.message);
    if (b) fs.writeFileSync('/tmp/beast-youknow-direct-play-failure.png', Buffer.from((await b.cmd('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
    throw e;
  } finally {
    b?.close(); if (context) await command('Target.disposeBrowserContext', { browserContextId: context }); socket?.close();
    if (db) { if (rid) await db.query('delete from public.bf_mini_rooms where id=$1', [rid]); await db.end(); }
    for (const u of users) { if(u.avatar)await service.storage.from('card-art').remove([u.avatar]);await u.client.auth.signOut(); const r = await service.auth.admin.deleteUser(u.uid); if (r.error) throw r.error; }
  }
}
main().catch(e => { console.error(e.stack || e.message); process.exitCode = 1; });
