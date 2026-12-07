// Render the real components with isolated fixture data, not an application auth bypass.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { browserTab } = require('./browser-test-tools.cjs');
let browser, target;
const results = [];
const viewport = async (width, height) => {
  await browser.cmd('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 1000 });
  await browser.sleep(150);
};
const select = async (id, value) => {
  await browser.evaluate(`(()=>{const e=document.querySelector('[data-testid=${id}]');Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event('change',{bubbles:true}))})()`);
  await browser.sleep(60);
};
const count = () => browser.evaluate("document.querySelectorAll('[data-testid^=status-membership-]').length");
const total = () => browser.evaluate("parseInt(document.querySelector('[data-testid=text-deck-total]').textContent)");
const screenshot = async (name) => fs.writeFileSync(`/tmp/beast-deck-${name}.jpg`,
  Buffer.from((await browser.cmd('Page.captureScreenshot', { format: 'jpeg', quality: 80 })).data, 'base64'));
async function bounds(label) {
  const r = await browser.evaluate(`(()=>{const cards=[...document.querySelectorAll('.bt-hand .bt-card')],images=[...document.querySelectorAll('.bt-card-art img')];return{w:innerWidth,h:innerHeight,sw:document.documentElement.scrollWidth,sh:document.documentElement.scrollHeight,outside:cards.filter(e=>{const r=e.getBoundingClientRect();return r.top<0||r.bottom>innerHeight+2||r.left<0||r.right>innerWidth+2}).length,bottom:document.querySelector('.bt-foot').getBoundingClientRect().bottom,fit:images.map(e=>getComputedStyle(e).objectFit),clipped:images.filter(e=>{const a=e.getBoundingClientRect(),f=e.closest('.ol-art').getBoundingClientRect(),p=e.closest('.bt-card-art').getBoundingClientRect();return a.left<f.left-1||a.right>f.right+1||a.top<f.top-1||a.bottom>f.bottom+1||f.bottom>p.bottom+1||f.top<p.top-1}).length}})()`);
  results.push({ label, ...r });
  assert.equal(r.outside, 0, `${label}: cards outside viewport`);
  assert(r.bottom <= r.h + 2 && r.sh <= r.h + 2 && r.sw <= r.w + 2, `${label}: scrolling required ${JSON.stringify(r)}`);
  assert(r.fit.every(v => v === 'contain'), `${label}: photo cropping`);
  assert.equal(r.clipped, 0, `${label}: image extends outside visible frame`);
}
async function main() {
  try {
    target = await (await fetch('http://127.0.0.1:9235/json/new?about:blank', { method: 'PUT' })).json();
    browser = await browserTab(target.id, 9235);
    await browser.navigate('/login');
    await browser.wait("!!document.querySelector('[data-testid=input-email]')");
    await browser.evaluate(`(async()=>{
      const reactModule=await import('/node_modules/.vite/deps/react.js');
      const domModule=await import('/node_modules/.vite/deps/react-dom_client.js');
      const React=reactModule.default||reactModule,ReactDOM=domModule.default||domModule;
      const {DeckEditor}=await import('/src/components/deck-editor.tsx');
      const {ArenaCard}=await import('/src/pages/online.tsx');
      const {ArenaObjective}=await import('/src/components/arena-objective.tsx');
      const h=React.createElement;
      document.body.replaceChildren();
      const host=document.createElement('div');document.body.append(host);
      const root=ReactDOM.createRoot(host);
      const cards=Array.from({length:12},(_,i)=>({id:'qa-'+i,name:'Creature '+i,element:['Air','Water','Earth'][i%3],secondary_element:i===0?'Water':null,power:i%6,copies:2,category:i<9?'Animal':'Fusion',rarity:['common','uncommon','rare','epic','legendary','mythical'][i%6],species:'rabbit',art_seed:i,image_path:null,owner_id:'fixture',cosmetics:null}));
      window.qaRenderDeck=()=>root.render(h(DeckEditor,{deck:null,cards,close:()=>{},refresh:()=>{},notify:()=>{},messageOf:e=>e.message}));
      window.qaRenderArena=(reveal=false,n=4)=>root.render(h('main',{className:'main main-battle'},h('div',{className:'page-wrap bt-arena'},
        h('header',{className:'bt-top'},h('button',{className:'bt-leave'},'Back'),h('div',{className:'bt-turn'},h('span',{className:'eyebrow'},'Ranked · 2v2'),h('strong',null,'Turn 6',h('small',null,'/6'))),h('div',{className:'bt-dots'},...Array.from({length:6},(_,i)=>h('span',{key:i,className:'done'}))),h('span',{className:'bt-timer'},'10s')),
        h(ArenaObjective,{challenge:{biome:'Air',biomes:['Air','Water'],rank:'Range',powers:[0,4,5],category:'Fusion',ranked:true},multiplier:2,heading:'Ranked objectives'}),
        h('div',{className:'bt-teams'},h('span',null,'Team A',h('b',null,'12')),h('span',null,'Team B',h('b',null,'10'))),
        h('div',{className:'bt-scores'},...Array.from({length:4},(_,i)=>h('div',{key:i,className:'bt-score'},h('span',{className:'bt-score-name'},'Long player name '+i),h('span',{className:'bt-score-state'},'ready'),h('b',null,'8')))),
        h('div',{className:'bt-stage'},h('div',{className:reveal?'bt-hand reveal n'+n:n>6?'bt-hand many':'bt-hand'},...cards.slice(0,reveal?n:n>6?n:5).map((card,i)=>h(ArenaCard,{key:card.id,card,selected:i===0,onClick:reveal?undefined:()=>{},footer:reveal?h(React.Fragment,null,h('span',null,'Player '+i),h('b',null,'+4')):undefined})))),
        h('div',{className:'bt-foot'},h('div',{className:'bt-piles'},h('span',null,'Deck 7'),h('span',null,'Played 0'),h('span',null,'Hand 5')),h('button',{className:'btn bt-submit'},'Lock in selected card')),
        h('p',{className:'bt-rule'},'Start with 5 cards, draw 1 before turns 2 to 6. Leaving finishes automatically.'))));
      document.documentElement.dataset.theme='dark';window.qaRenderDeck();
    })()`);
    await browser.wait("document.querySelectorAll('[data-testid^=status-membership-]').length===12");
    await browser.click('[data-testid=button-add-card-qa-0]');
    assert.equal(await total(), 1);
    assert.equal(await browser.evaluate("document.querySelector('[data-testid=deck-element-count-air] b').textContent"), '1');
    assert.equal(await browser.evaluate("document.querySelector('[data-testid=deck-element-count-water] b').textContent"), '1');
    assert.equal(await browser.evaluate("document.querySelector('[data-testid=deck-element-count-earth] b').textContent"), '0');
    assert.equal(await browser.evaluate("document.querySelector('[data-testid=deck-composition-power-0] b').textContent"), '1/2');
    await browser.click('[data-testid=button-toggle-view]');
    await browser.click('[data-testid=button-toggle-filters]');
    await browser.click('[data-testid=filter-membership-in]');
    assert.equal(await count(), 1);
    await browser.click('[data-testid=filter-membership-out]');
    assert.equal(await count(), 11);
    await browser.click('[data-testid=button-clear-filters]');
    await select('filter-element', 'Air');
    assert.equal(await count(), 4);
    await browser.click('[data-testid=button-clear-filters]');
    await select('filter-power', '0');
    assert.equal(await count(), 2);
    await browser.click('[data-testid=button-clear-filters]');
    await select('filter-rarity', 'legendary');
    assert.equal(await count(), 2);
    await browser.click('[data-testid=button-clear-filters]');
    await select('filter-category', 'Fusion');
    assert.equal(await count(), 3);
    await browser.click('[data-testid=button-clear-filters]');
    await browser.fill('[data-testid=input-deck-search]', 'no-match');
    await browser.wait("!!document.querySelector('.de-empty')");
    assert.equal(await total(), 1);
    await browser.click('[data-testid=button-clear-filters]');
    await browser.click('[data-testid=button-add-card-qa-0]');
    assert.equal(await total(), 2);
    assert.equal(await browser.evaluate("document.querySelector('[data-testid=button-add-card-qa-0]').disabled"), true);
    await browser.click('[data-testid=button-remove-card-qa-0]');
    await browser.click('[data-testid=button-toggle-filters]');
    for (const [w, h] of [[320, 600], [390, 844], [1280, 800]]) {
      await viewport(w, h);
      for (let i = 0; i < 2; i++) {
        await browser.click('[data-testid=button-toggle-view]');
        const r = await browser.evaluate("(()=>{const d=document.querySelector('.de-dialog').getBoundingClientRect(),f=document.querySelector('.de-footer').getBoundingClientRect(),l=document.querySelector('.de-cards').getBoundingClientRect(),c=document.querySelector('.de-card').getBoundingClientRect();return{left:d.left,right:d.right,top:d.top,bottom:d.bottom,foot:f.bottom,listTop:l.top,listBottom:l.bottom,cardTop:c.top,cardBottom:c.bottom,footerTop:f.top,w:innerWidth,h:innerHeight}})()");
        assert(r.left >= -1 && r.right <= r.w + 1 && r.foot <= r.h + 1, `Deck/save bar bounds: ${JSON.stringify(r)}`);
        assert(r.cardTop >= r.listTop - 1 && r.cardBottom <= r.listBottom + 1 && r.listBottom <= r.footerTop + 1, `Deck row obscured by toolbar or footer: ${JSON.stringify(r)}`);
        const content = await browser.evaluate("(()=>{const c=document.querySelector('.de-card'),r=c.getBoundingClientRect(),a=c.querySelector('.de-art').getBoundingClientRect();return{art:a.height,card:r.height,clipped:[...c.querySelectorAll('.de-name,.de-copies,.de-btn')].filter(e=>{const b=e.getBoundingClientRect();return b.height<10||b.top<r.top||b.bottom>r.bottom+1}).length}})()");
        assert(content.art >= 60 && content.clipped === 0, `Deck card content clipped: ${JSON.stringify(content)}`);
        if (w === 390) await screenshot(await browser.evaluate("document.querySelector('.de-cards').classList.contains('grid')?'grid':'list'"));
      }
    }
    await browser.click('[data-testid=button-randomize-deck]');
    assert.equal(await total(), 12);
    assert.equal(await browser.evaluate("document.querySelector('[data-testid=button-save-deck]').disabled"), false);
    console.log('PASS real deck component: filters, view switch, preserved selections, copy/Power cap, random legal deck, and dark/mobile dialog bounds.');
    for (const [reveal, n] of [[false, 4], [false, 12], [true, 4], [true, 2]]) {
      await browser.evaluate(`window.qaRenderArena(${reveal},${n})`);
      await browser.wait(`document.querySelectorAll('.bt-hand .bt-card').length===${reveal ? n : n > 6 ? n : 5}`);
      await browser.evaluate(`for(const frame of document.querySelectorAll('.bt-card-art .ol-art')){const img=document.createElement('img');img.src='data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400"><rect width="400" height="400" fill="lightblue"/><circle cx="200" cy="200" r="180" fill="teal"/></svg>';frame.replaceChildren(img)}`);
      for (const [w, h] of [[320, 600], [360, 640], [390, 844], [430, 932], [844, 390], [667, 375], [1280, 800]]) {
        await viewport(w, h);
        await bounds(`${reveal ? 'reveal-' + n : n > 6 ? 'legacy-hand' : 'hand'}-${w}x${h}`);
        if (!reveal && n === 4 && (w === 390 || w === 667)) await screenshot(`hand-${w}`);
      }
    }
    console.log('PASS real arena components: entire hand/reveal, whole-image CSS, objectives, team scores and submit fit portrait/landscape/desktop.');
  } finally {
    console.log(JSON.stringify(results));
    if (browser) browser.close();
    if (target) await fetch(`http://127.0.0.1:9235/json/close/${target.id}`).catch(() => {});
  }
}
main().catch(e => { console.error(e.message); process.exitCode = 1; });
