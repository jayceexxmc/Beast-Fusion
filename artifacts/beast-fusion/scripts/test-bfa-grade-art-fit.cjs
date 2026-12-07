// Confirms wide artwork fills both large BFA previews and Inbox grade seals.
const assert = require('node:assert/strict');
const { browserTab } = require('./browser-test-tools.cjs');
const port = Number(process.env.COSMETIC_TEST_CDP_PORT || 9230);

(async () => {
  let target;
  let browser;
  try {
    target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json();
    browser = await browserTab(target.id, port);
    await browser.cmd('Page.navigate', { url: 'http://127.0.0.1:19859/' });
    await browser.wait("!!document.querySelector('[data-testid=input-email]')");
    await browser.evaluate(`(async()=>{
      const [reactModule,domModule,{BfaGradeSeal}]=await Promise.all([
        import('/node_modules/.vite/deps/react.js'),
        import('/node_modules/.vite/deps/react-dom_client.js'),
        import('/src/components/bfa-grade-seal.tsx'),
        import('/src/components/inbox-card-rewards.tsx'),
      ]);
      const React=reactModule.default||reactModule,dom=domModule.default||domModule;
      const host=document.createElement('div');host.id='bfa-art-fit-fixture';document.body.append(host);
      const root=dom.createRoot(host);
      const svg='<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="600"><rect width="1200" height="600" fill="#536a82"/><circle cx="600" cy="280" r="190" fill="#e39c4d"/></svg>';
      const imageUrl='data:image/svg+xml,'+encodeURIComponent(svg);
       const goldenCard={id:'wide-art-card',name:'Wide Art Test',element:'earth',category:'Animal',is_golden:true};
       const monochromeCard={id:'wide-art-card-mono',name:'Wide Art Test',element:'earth',category:'Animal',is_monochrome:true};
      root.render(React.createElement(React.Fragment,null,
         React.createElement(BfaGradeSeal,{card:goldenCard,grade:6,imageUrl,large:true,testId:'large-bfa-art-fit'}),
        React.createElement('div',{className:'inbox-bfa-grade-result__preview'},
           React.createElement(BfaGradeSeal,{card:monochromeCard,grade:6,imageUrl,testId:'inbox-bfa-art-fit'}))));
    })()`);
    await browser.wait("Array.from(document.querySelectorAll('#bfa-art-fit-fixture img')).length===2 && Array.from(document.querySelectorAll('#bfa-art-fit-fixture img')).every(image=>image.complete&&image.naturalWidth===1200)");
    const fit = await browser.evaluate(`Array.from(document.querySelectorAll('#bfa-art-fit-fixture .bfa-grade-seal')).map(seal=>{
      const window=seal.querySelector('.bfa-grade-seal-window');
      const image=window.querySelector('img');
      const imageStyle=getComputedStyle(image);
      const windowRect=window.getBoundingClientRect();
      const imageRect=image.getBoundingClientRect();
       return {fit:imageStyle.objectFit,finish:seal.dataset.finish,filter:imageStyle.filter,
         windowWidth:windowRect.width,windowHeight:windowRect.height,
        imageWidth:imageRect.width,imageHeight:imageRect.height};
    })`);
    assert.equal(fit.length, 2);
    for (const [index, item] of fit.entries()) {
      assert.equal(item.fit, 'cover', `${index ? 'Inbox' : 'large'} BFA art should fill its viewing window`);
      assert.ok(item.imageWidth >= item.windowWidth - 1);
      assert.ok(item.imageHeight >= item.windowHeight - 1);
    }
    assert.equal(fit[0].finish, 'golden');
    assert.match(fit[0].filter, /grayscale\(1\).*sepia\(1\)/, 'Golden slab artwork should use the metallic-gold filter');
    assert.equal(fit[1].finish, 'monochrome');
    assert.match(fit[1].filter, /grayscale\(1\).*contrast\(1\.18\)/, 'Monochrome slab artwork should use the grayscale filter');
    console.log('PASS: wide card art fills both large BFA previews and Inbox grade seals without letterbox bands.');
  } finally {
    browser?.close();
    if (target) await fetch(`http://127.0.0.1:${port}/json/close/${target.id}`).catch(() => {});
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
