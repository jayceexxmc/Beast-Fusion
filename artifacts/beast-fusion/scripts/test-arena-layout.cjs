// Actual signed-in Arena and local turn engine, using the parent runner's
// disposable player. Stop after one turn: never finish or award a test game.
const assert=require('node:assert/strict');
module.exports=async({browser,click,viewport,screenshot})=>{
 await viewport(390,844);
 await browser.navigate('/play');
 await browser.wait("!!document.querySelector('[data-testid=button-start-ranked-solo]')&&!document.querySelector('[data-testid=button-start-ranked-solo]').disabled");
 await click('[data-testid=button-start-ranked-solo]');
 await browser.wait("!!document.querySelector('[data-testid=notice-offline-arena]')&&!!document.querySelector('[data-testid=button-hand-0]')");
 await browser.evaluate("Object.defineProperty(navigator,'onLine',{configurable:true,get:()=>false})");
 const localHref=await browser.evaluate('location.pathname+location.search');
 const layout=async()=>{
  await browser.evaluate("document.querySelector('[data-testid=solo-arena]').scrollIntoView({block:'start',behavior:'instant'})");
  return browser.evaluate(`(()=>{
  const rect=s=>document.querySelector(s).getBoundingClientRect();
  const note=rect('[data-testid=notice-offline-arena]'),header=rect('[data-testid=arena-turn-header]');
  const scores=rect('.bt-scores'),stage=rect('.bt-stage');
  return{noteTop:note.top,headerTop:header.top,headerBottom:header.bottom,
    scoresTop:scores.top,gap:stage.top-scores.bottom,
    hint:!!document.querySelector('[data-testid=hint-arena-double-tap]'),
    turn:document.querySelector('[data-testid=text-turn]').textContent,
    overflow:document.documentElement.scrollWidth>innerWidth+2};
 })()`);
 };
 const first={};
 for(const width of [390,1400]){
  await viewport(width,width===390?844:900);
  const value=await layout();first[width]=value;
  assert(value.noteTop<value.headerTop,'Saved/sync notice is above the relocated turn block');
  assert(value.headerBottom<=value.scoresTop,'Turn block stays above objectives/scores');
  assert(value.hint&&value.turn.includes('Turn 1'),'Tip appears during the first turn');
  assert.equal(value.overflow,false);
  await screenshot('arena-layout-turn-one-'+width);
 }
 await viewport(390,844);
 await click('[data-testid=button-hand-0]');
 await click('[data-testid=button-lock-in]');
 await browser.wait("document.querySelector('[data-testid=text-turn]')?.textContent.includes('Turn 2')&&!document.querySelector('.bt-hand.reveal')");
 for(const width of [390,1400]){
  await viewport(width,width===390?844:900);
  const value=await layout();
  assert.equal(value.hint,false,'Tip must disappear after the first turn');
  assert(value.gap<first[width].gap-20,'Removing the tip must reclaim its vertical space: '+JSON.stringify({first:first[width],second:value}));
  assert(value.noteTop<value.headerTop&&!value.overflow);
  await screenshot('arena-layout-turn-two-'+width);
 }
 await viewport(390,844);
 await browser.navigate(localHref);
 await browser.wait("document.querySelector('[data-testid=text-turn]')?.textContent.includes('Turn 2')");
 assert.equal((await layout()).hint,false,'Resuming the match must not restore the first-turn tip');
 console.log('PASS signed-in offline Arena notice/header swap, first-turn-only tip, reclaimed card space on phone/desktop, and turn-two resume.');
};
