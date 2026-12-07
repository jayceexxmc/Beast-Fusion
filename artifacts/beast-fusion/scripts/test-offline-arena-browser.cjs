// Uses rollback-produced plans and disposable login. Real loot is tested only
// in SQL rollback; UI settlement is bridged through a reward-free forfeit.
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
module.exports = async ({ browser, click, viewport, screenshot, uid, player }) => {
  const fixtures = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../../generated-artifacts/arena-offline-fixtures.json')));
  assert.equal(fixtures.length, 6);
  const equalScoring = await browser.evaluate(`(async()=>{
    const {replayOfflineArena}=await import('/src/lib/offline-arena.ts');
    return ${JSON.stringify(fixtures)}.every(({prepared,receipt})=>{
      const cardIds=receipt.turn_log.map(t=>t.choices.find(c=>c.seat===0).card_id);
      const actual=replayOfflineArena({state:prepared.match,payload:{cardIds,botChoices:prepared.bot_choices}});
      return actual.length===6 && actual.every((turn,i)=>JSON.stringify(turn.points)===JSON.stringify(receipt.turn_log[i].points)
        && JSON.stringify(turn.scores)===JSON.stringify(receipt.turn_log[i].scores)
        && JSON.stringify(turn.choices)===JSON.stringify(receipt.turn_log[i].choices));
    });
  })()`);
  assert(equalScoring, 'Actual client scorer and frozen bot choices must match SQL in all six modes');
  let turnRpcs = 0, unexpectedSettlements = 0;
  await browser.cmd('Network.enable');
  browser.onEvent(event => {
    if (event.method !== 'Network.requestWillBeSent') return;
    if (event.params.request.url.endsWith('/rpc/play_match_turn')) turnRpcs++;
    if (event.params.request.url.endsWith('/rpc/bf_solo_offline_complete')) unexpectedSettlements++;
  });
  for (const index of [0, 5]) {
    const fixture = fixtures[index], prepared = structuredClone(fixture.prepared);
    prepared.match.owner_id = uid;
    // No remote art or signing is needed to exercise the offline game engine.
    for (const participant of prepared.match.deck_snapshot.participants) for (const card of participant.deck) {
      card.image_path = null; card.shared_image_path = null;
    }
    await browser.evaluate(`(async()=>{
      const {storePreparedArena}=await import('/src/lib/offline-arena.ts');
      await storePreparedArena(${JSON.stringify(uid)},${JSON.stringify(prepared)});
    })()`);
    await viewport(index === 0 ? 390 : 1400, index === 0 ? 844 : 900);
    await browser.navigate('/battle?match=' + prepared.match.id + '&offline_session=' + prepared.session_id);
    await browser.wait("!!document.querySelector('[data-testid=notice-offline-arena]')");
    await browser.evaluate(`(()=>{
      Object.defineProperty(navigator,'onLine',{configurable:true,get:()=>false});
      const original=window.setTimeout.bind(window);
      window.setTimeout=(fn,ms,...args)=>original(fn,ms===6500?1200:ms,...args);
    })()`);
    for (let turn = 1; turn <= 6; turn++) {
      const id = fixture.receipt.turn_log[turn - 1].choices.find(c => c.seat === 0).card_id;
      await browser.wait(`document.querySelector('[data-testid=text-turn]')?.textContent==='Turn ${turn}/6'&&!document.querySelector('.bt-hand.reveal')`);
      // The first identical copy can already have been spent; choose any visible copy.
      const visibleSlot = await browser.evaluate(`(()=>{
        const ids=${JSON.stringify(prepared.match.deck_snapshot.participants[0].deck.map(card => card.id))};
        const button=[...document.querySelectorAll('[data-testid^="button-hand-"]')].find(b=>ids[Number(b.dataset.testid.split('-').at(-1))]===${JSON.stringify(id)});
        if(!button)throw Error('Expected prepared human card is not in the visible hand');
        return button.dataset.testid;
      })()`);
      await click(`[data-testid="${visibleSlot}"]`);
      await click('[data-testid=button-lock-in]');
      await browser.wait("!!document.querySelector('.bt-hand.reveal')");
      const scores = await browser.evaluate("[...document.querySelectorAll('.bt-score>b')].map(e=>Number(e.textContent))");
      assert.deepEqual(scores, fixture.receipt.turn_log[turn - 1].scores);
      if (turn === 1) await screenshot('offline-reveal-' + index);
      await browser.wait("!document.querySelector('.bt-hand.reveal')");
    }
    await browser.wait(`(async()=>{const s=await import('/src/lib/offline-minigame-store.ts');return (await s.getOfflineSessionById(${JSON.stringify(prepared.session_id)}))?.status==='completed';})()`);
    await browser.evaluate(`(async()=>{
      const s=await import('/src/lib/offline-minigame-store.ts'),a=await import('/src/lib/offline-arena.ts');
      const session=await s.getOfflineSessionById(${JSON.stringify(prepared.session_id)});
      await s.markOfflineCompletionSynced(${JSON.stringify(uid)},session.payload.requestId,session.id,${JSON.stringify(fixture.receipt)});
      await s.removeSyncedOfflineCompletion(${JSON.stringify(uid)},session.payload.requestId);
      await Promise.all([a.syncOfflineArena(${JSON.stringify(uid)}),a.syncOfflineArena(${JSON.stringify(uid)})]);
    })()`);
  }
  assert.equal(turnRpcs, 0); assert.equal(unexpectedSettlements, 0);
  // Exercise the real default Start button twice, with real prepared sessions.
  // Forfeit the disposable records before releasing the mocked completion so
  // no random reward can assign global discovery credit to this test account.
  for (const startSelector of ['[data-testid=button-start-ranked-solo]']) {
    await browser.navigate('/play?ranked=1');
    await browser.wait(`!!document.querySelector(${JSON.stringify(startSelector)})&&!document.querySelector(${JSON.stringify(startSelector)}).disabled`);
    await browser.evaluate(`(async()=>{
      const client=(await import('/src/lib/beast-db.ts')).requireDb(),rpc=client.rpc.bind(client);
      window.qaSettlementCalls=0;window.qaCompletion=null;window.qaResolveCompletion=null;
      client.rpc=(name,args,...rest)=>{
        if(name==='bf_solo_offline_complete'){
          window.qaSettlementCalls++;window.qaCompletion=args;
          return new Promise(resolve=>window.qaResolveCompletion=resolve);
        }
        return rpc(name,args,...rest);
      };
    })()`);
    await click(startSelector);
    await browser.wait("!!new URLSearchParams(location.search).get('offline_session')&&!!document.querySelector('[data-testid=notice-offline-arena]')");
    for (let turn = 1; turn <= 6; turn++) {
      await browser.wait(`document.querySelector('[data-testid=text-turn]')?.textContent==='Turn ${turn}/6'&&!document.querySelector('.bt-hand.reveal')`);
      await click('[data-testid^="button-hand-"]');
      await click('[data-testid=button-lock-in]');
    }
    await browser.wait('!!window.qaCompletion');
    const args = await browser.evaluate('window.qaCompletion');
    const canceled = await player.rpc('bf_solo_offline_cancel', { p_match_id: args.p_match_id, p_session_id: args.p_session_id });
    if (canceled.error) throw canceled.error;
    const forfeited = await player.rpc('bf_solo_forfeit', { p_match_id: args.p_match_id });
    if (forfeited.error) throw forfeited.error;
    const receipt = await player.rpc('finish_match', { p_match_id: args.p_match_id });
    if (receipt.error) throw receipt.error;
    // finish_match returns an outcome summary, not the full offline receipt.
    const record = await player.from('matches').select('*').eq('id', args.p_match_id).single();
    if (record.error) throw record.error;
    const matchReceipt = record.data;
    assert.equal(matchReceipt.id, args.p_match_id, 'The server bridge must return the real match receipt');
    await browser.evaluate(`window.qaResolveCompletion({data:${JSON.stringify(matchReceipt)},error:null})`);
    try { await browser.wait("location.pathname==='/results'"); }
    catch (error) {
      console.error('Offline sync diagnostic', await browser.evaluate("JSON.stringify({path:location.pathname,calls:window.qaSettlementCalls,notice:document.querySelector('[data-testid=notice-offline-arena]')?.textContent})"));
      await screenshot('offline-sync-failure'); throw error;
    }
    assert.equal(await browser.evaluate('window.qaSettlementCalls'), 1);
    for (let visit = 0; visit < 2; visit++) {
      await browser.navigate('/play?ranked=1');
      await browser.wait("!!document.querySelector('[data-testid=button-start-ranked-solo]')&&!document.querySelector('[data-testid=button-start-ranked-solo]').disabled");
      await browser.sleep(350);
      assert.equal(await browser.evaluate('location.pathname'), '/play', 'Completed receipts must not hijack the Arena menu');
    }
  }
  assert.equal(turnRpcs, 0); assert.equal(unexpectedSettlements, 0);
  console.log('PASS actual client scoring equals SQL in all six modes; phone/desktop disconnected play reveals bots and scores locally with no turn RPCs; Ranked starts prepare locally; repeated completions settle once and do not block/re-route later starts. UI settlement uses reward-free forfeits; actual rewards tested in SQL rollback.');
};
