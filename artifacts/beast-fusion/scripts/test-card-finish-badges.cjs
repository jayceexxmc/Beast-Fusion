const assert = require('node:assert/strict');
const { browserTab } = require('./browser-test-tools.cjs');
const port = 9230;
async function main() {
  const target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method:'PUT' })).json();
  let b;
  try {
    b = await browserTab(target.id, port);
    await b.cmd('Page.navigate', { url:'http://127.0.0.1:19859/' });
    await b.wait("!!document.querySelector('[data-testid=input-email]')");
    await b.evaluate(`Promise.all([
      import('/src/components/specimen-card.tsx'),import('/node_modules/.vite/deps/react.js'),
      import('/node_modules/.vite/deps/react-dom_client.js'),import('/src/pages/economy.css'),
      import('/src/components/crate-opening-dialog.css')
    ]).then(([cards,r,d])=>{
      r=r.default||r;d=d.default||d;
      document.getElementById('root').style.display='none';
      const host=document.createElement('div');host.className='bestiary-page';document.body.append(host);
      host.style='display:grid;gap:20px;width:330px;margin:auto';
      const image='data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="420"><path fill="red" d="M0 0h300v140H0z"/><path fill="blue" d="M0 140h300v140H0z"/><path fill="green" d="M0 280h300v140H0z"/></svg>');
      const entries=['golden','monochrome','normal'].flatMap(finish=>[false,true].map(natural=>
        r.createElement('div',{className:natural?'cod':'',key:finish+natural},
          r.createElement(cards.SpecimenCard,{
            item:{id:finish+natural,name:'Finish coverage sample',category:'Animal',rarity:'Rare',element:'Earth',secondary_element:'Water',power:10,
              is_golden:finish==='golden',is_monochrome:finish==='monochrome'},
            imageUrl:image,artworkPreloaded:true,eagerArtwork:true,naturalArtwork:natural,
            status:'A longer footer must not affect artwork coverage',testId:finish+'-'+natural
          }))
      ));
      d.createRoot(host).render(r.createElement(r.Fragment,null,...entries));
    })`);
    await b.wait("document.querySelectorAll('.bestiary-page .specimen').length===6");
    for (const finish of ['golden','monochrome']) {
      for (const natural of [false,true]) {
        const id = `${finish}-${natural}`;
        // Trigger the real visibility observer, including cards below the first viewport.
        await b.evaluate(`document.querySelector('[data-testid="${id}"]').scrollIntoView({block:'center'})`);
        await b.wait(`!!document.querySelector('[data-testid="${id}"] .cfx-artwork-finish > .cfx-${finish}')`);
        const check = await b.evaluate(`(()=>{
          const card=document.querySelector('[data-testid="${id}"]');
          const finish=getComputedStyle(card.querySelector('.${finish}-finish-label'));
          const badges=Array.from(card.querySelectorAll('.specimen-meta .rarity-badge,.specimen-meta .el-pills .pill')).map(el=>{
            const s=getComputedStyle(el);
            return ['backgroundImage','color','borderTopColor','borderRadius','boxShadow'].every(k=>s[k]===finish[k]);
          });
          const art=card.querySelector('.creature-art').getBoundingClientRect();
          const layer=card.querySelector('.cfx-artwork-finish > .cfx-${finish}');
          const rect=layer.getBoundingClientRect();
          return {badges,mask:getComputedStyle(layer).maskImage,
            bounds:['top','left','right','bottom'].every(k=>Math.abs(art[k]-rect[k])<1),
            outer:card.querySelectorAll(':scope > .cfx > .cfx-${finish}').length,
            filter:card.querySelector('.specimen-img').style.filter,
            corner:getComputedStyle(card.querySelector('.card-rarity-corner .rarity-badge')).backgroundColor};
        })()`);
        assert.ok(check.badges.length === 3 && check.badges.every(Boolean), `${id} badges match finish pill`);
        assert.equal(check.mask, 'none', `${id} has no partial-height mask`);
        assert.equal(check.bounds, true, `${id} covers exact artwork bounds`);
        assert.equal(check.outer, 0, 'no duplicate finish paint above the footer');
        assert.equal(check.corner, 'rgba(0, 0, 0, 0)', 'corner rarity remains unboxed');
        if (finish === 'golden') assert.ok(check.filter.includes('grayscale(1) sepia(1)'), 'gold base has no remaining original-color strip');
      }
    }
    await b.evaluate("document.documentElement.dataset.motionEffects='reduced'");
    assert.ok(await b.evaluate("Array.from(document.querySelectorAll('.cfx-artwork-finish > .cfx-layer')).every(el=>getComputedStyle(el).maskImage==='none')"));
    console.log('PASS: matching gold/silver rarity and element badges; full artwork coverage for square/natural art and crate layouts; unchanged corner markers and reduced-motion coverage.');
  } finally {
    b?.close();
    await fetch(`http://127.0.0.1:${port}/json/close/${target.id}`);
  }
}
main().catch(e => { console.error(e);process.exitCode=1; });
