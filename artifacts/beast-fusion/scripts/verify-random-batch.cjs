const assert = require('node:assert/strict'), fs = require('node:fs');
module.exports = async b => {
  const selector = '[data-testid=select-commons-batch-order]';
  await b.evaluate(`(()=>{const e=document.querySelector('${selector}');e.value='random';e.dispatchEvent(new Event('change',{bubbles:true}));const size=document.querySelector('[data-testid=select-commons-batch-size]');size.value='5';size.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  assert.equal(await b.evaluate('artQa.randomRequests.length'),0,'Changing order does not start searches');
  const search = async () => {
    await b.click('[data-testid=button-commons-search-batch]');
    await b.wait("document.querySelectorAll('.cca-batch-row').length===4&&!document.querySelector('.cca-batch-row .loading-shimmer')");
    await b.wait("!document.querySelector('[data-testid=select-commons-batch-size]').disabled");
  };
  await search();
  assert.deepEqual(await b.evaluate("Array.from(document.querySelectorAll('.cca-batch-row')).map(e=>e.dataset.testid)"),
    [8,5,7,6].map(id=>'commons-batch-row-'+id),'Rows retain the randomized API order, including animals outside the loaded catalog page');
  assert.equal(await b.evaluate(`document.querySelector('${selector}').disabled`),true,'Cannot change order during an unfinished batch');
  const request=await b.evaluate('artQa.randomRequests[0]');
  assert.deepEqual(request,{p_search:'',p_limit:5,p_exclude:[]});
  for(const width of [390,1280]){
    await b.cmd('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:width<600});
    const bounds=await b.evaluate("(()=>{const s=document.querySelector('[data-testid=select-commons-batch-order]'),r=s.getBoundingClientRect();return{left:r.left,right:r.right,overflow:document.documentElement.scrollWidth>innerWidth}})()");
    assert(bounds.left>=0&&bounds.right<=width&&!bounds.overflow,'Batch order control fits the viewport');
    await b.evaluate("document.querySelector('.cca-batch-controls').scrollIntoView({block:'start'})");
    fs.mkdirSync('generated-artifacts/reward-fulfillment',{recursive:true});
    const image=await b.cmd('Page.captureScreenshot',{format:'jpeg',quality:85});
    fs.writeFileSync(`generated-artifacts/reward-fulfillment/random-batch-${width}.jpg`,Buffer.from(image.data,'base64'));
  }
  for(const id of [8,5,7,6])await b.click(`[data-testid=button-commons-skip-${id}]`);
  await b.click('[data-testid=button-commons-search-batch]');
  await b.wait("artQa.notices.some(n=>n.includes('No matching, unskipped'))");
  assert.deepEqual((await b.evaluate('artQa.randomRequests[1].p_exclude')).sort(),['animal:5','animal:6','animal:7','animal:8']);
  await b.click('[data-testid=button-commons-clear-skips]');
  await b.evaluate('artQa.failRandom=true');
  await b.click('[data-testid=button-commons-search-batch]');
  await b.wait("artQa.notices.some(n=>n.includes('Random batch unavailable'))");
  assert.equal(await b.evaluate("document.querySelector('[data-testid=button-commons-search-batch]').disabled"),false);
  await b.evaluate('artQa.failRandom=false');
  await search();
  assert.deepEqual(await b.evaluate('[artQa.writes.length,artQa.uploads.length]'),[0,0],'Random selection never publishes, retires, or uploads art');
  await b.click('[data-testid=button-commons-select-8-0]');
  await b.click('[data-testid=button-commons-review-batch]');
  await b.wait("document.querySelector('#qa-title')?.textContent.includes('QA Animal 8')&&document.querySelector('[data-testid=img-quick-art-preview]')?.naturalWidth>0");
  await b.click('[data-testid=button-quick-art-save]');
  await b.wait("artQa.entries.find(e=>e.id==='8').shared_image_path&&!document.querySelector('[data-testid=dialog-quick-art]')");
  assert.equal(await b.evaluate("artQa.entries.filter(e=>e.shared_image_path).map(e=>e.id).join(',')"),'8','Outside-page crop saves to the reviewed animal only');
  console.log('PASS random batch UI: explicit opt-in, full-catalog RPC inputs, randomized order, outside-page review/crop/save, skipped exclusions, empty/error/retry states, active-batch lock and mobile/desktop bounds.');
};
