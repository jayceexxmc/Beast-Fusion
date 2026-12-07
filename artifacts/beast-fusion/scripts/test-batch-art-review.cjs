// Real importer and crop UI, with isolated in-memory API fixtures only.
// Does not sign in, upload objects, or change any live catalog data.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { browserTab } = require('./browser-test-tools.cjs');
const port = Number(process.env.ART_QA_PORT || 9235);
let target, b;
const test = id => `[data-testid="${id}"]`;
async function preview(name) {
  await b.wait(`document.querySelector('#qa-title')?.textContent.includes(${JSON.stringify(name)}) && !!document.querySelector('[data-testid="img-quick-art-preview"]')`);
}
async function selectRarity(value) {
  await b.evaluate(`(()=>{const s=document.querySelector('[data-testid="select-quick-art-rarity"]');s.value=${JSON.stringify(value)};s.dispatchEvent(new Event('change',{bubbles:true}))})()`);
}
async function replace(kind) {
  await b.evaluate(`(async()=>{
    const file=await artQa.file(${JSON.stringify(kind)}),dt=new DataTransfer();dt.items.add(file);
    const input=document.querySelector('[data-testid="input-quick-art-replacement"]');
    input.files=dt.files;input.dispatchEvent(new Event('change',{bubbles:true}));
  })()`);
}
async function main() {
  target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json();
  b = await browserTab(target.id, port);
  await b.cmd('Storage.clearDataForOrigin', { origin: 'http://127.0.0.1', storageTypes: 'all' });
  await b.navigate('/login');
  await b.wait('document.readyState==="complete"');
  await b.evaluate(`(async()=>{
    const React=(await import('/node_modules/.vite/deps/react.js')).default;
    const dom=await import('/node_modules/.vite/deps/react-dom_client.js'),{createRoot}=dom.default??dom;
    const {AdminCommonsArtImporter}=await import('/src/components/admin-commons-art.tsx');
    const nativeFetch=window.fetch.bind(window),json=(value,status=200)=>new Response(JSON.stringify(value),{status,headers:{'Content-Type':'application/json'}});
    const canvas=document.createElement('canvas');canvas.width=300;canvas.height=200;
    const ctx=canvas.getContext('2d');ctx.fillStyle='#d85b32';ctx.fillRect(0,0,300,200);
    const original=await (await nativeFetch(canvas.toDataURL())).blob();
     ctx.fillStyle='#287edf';ctx.fillRect(0,0,300,200);
     const secondPhoto=await new Promise(r=>canvas.toBlob(r,'image/png'));
    const qa=window.artQa={writes:[],uploads:[],notices:[],changed:0,failApply:false,failCatalog:false,
      randomRequests:[],failRandom:false,
       entries:Array.from({length:${process.env.ART_RANDOM_QA_ONLY ? 8 : 4}},(_,i)=>i+1).map(i=>({id:String(i),identity:'animal:'+i,name:'QA Animal '+i,species:'QA species '+i,scientific_name:null,element:'earth',power:3,rarity:'common',complex_ability_id:'herd',exclusive:false,shared_image_path:null,attribution:null})),
      file:async kind=>{
        if(kind==='gif')return new File(['invalid'], 'invalid.gif',{type:'image/gif'});
        if(kind==='broken')return new File(['invalid'], 'broken.png',{type:'image/png'});
        ctx.fillStyle='#287edf';ctx.fillRect(0,0,300,200);
        const mime=kind==='jpg'?'image/jpeg':'image/png',blob=await new Promise(r=>canvas.toBlob(r,mime));
        return new File([blob], 'replacement.'+(kind==='jpg'?'jpg':'png'),{type:mime});
      }};
    window.fetch=async(input,init={})=>{
      const url=new URL(typeof input==='string'?input:input.url||String(input),location.href);
      if(url.hostname==='commons.wikimedia.org')return json({query:{pages:[{title:'File:QA.png',imageinfo:[{
        url:'https://upload.wikimedia.org/qa.png',thumburl:'https://upload.wikimedia.org/qa.png',descriptionurl:'https://commons.wikimedia.org/wiki/File:QA.png',mime:'image/png',
        extmetadata:{LicenseShortName:{value:'CC0'},Artist:{value:'QA licensed photographer'}}}]}]}});
      if(url.hostname==='api.inaturalist.org'){
        if(!${Boolean(process.env.ART_SELECTION_QA_ONLY)})return json({results:[]});
        if(url.pathname.endsWith('/autocomplete'))return json({results:[{id:77,rank:'species',name:'QA species',preferred_common_name:url.searchParams.get('q')}]});
        return json({total_results:1,results:[{id:1001,uri:'https://www.inaturalist.org/observations/1001',taxon:{id:77},photos:[101,102].map(id=>({id,license_code:'cc0',url:'https://inaturalist-open-data.s3.amazonaws.com/photos/'+id+'/square.jpg'}))}]});
      }
      if(url.hostname==='inaturalist-open-data.s3.amazonaws.com')return new Response(url.pathname.includes('/102/')?secondPhoto:original,{headers:{'Content-Type':'image/png'}});
      if(url.hostname==='upload.wikimedia.org')return new Response(original,{headers:{'Content-Type':'image/png'}});
      if(url.pathname.includes('/storage/v1/object/')){
        if(init.method!=='POST')throw Error('Unexpected storage operation');
        const blob=init.body instanceof FormData?[...init.body.values()].find(v=>v instanceof Blob):init.body;
        const bitmap=await createImageBitmap(blob),sample=document.createElement('canvas');sample.width=sample.height=1;
        const sampleCtx=sample.getContext('2d');sampleCtx.drawImage(bitmap,0,0,1,1);bitmap.close();
        qa.uploads.push({path:url.pathname,pixel:[...sampleCtx.getImageData(0,0,1,1).data]});
        if(qa.holdSave)await new Promise(resolve=>{qa.releaseSave=resolve});
        return json({Key:url.pathname,Id:'qa-object'});
      }
      if(url.pathname.includes('/rest/v1/rpc/')){
        const name=url.pathname.split('/').pop(),args=JSON.parse(init.body||'{}');
        if(name==='bf_admin_commons_art_catalog'){
          if(qa.failCatalog)return json({message:'Simulated unavailable confirmation',code:'XX000'},500);
          const entries=qa.entries.filter(e=>(!args.p_search||e.identity===args.p_search)&&(!args.p_missing_only||!e.shared_image_path));
          return json({entries:${Boolean(process.env.ART_RANDOM_QA_ONLY)}?entries.slice(0,4):entries,total:entries.length});
        }
        if(name==='bf_admin_commons_art_random_batch'){
          qa.randomRequests.push(args);
          if(qa.failRandom)return json({message:'Random batch unavailable',code:'XX000'},500);
          const entries=[8,5,7,6].map(id=>qa.entries.find(e=>e.id===String(id))).filter(e=>e&&!e.shared_image_path&&!args.p_exclude.includes(e.identity));
          return json({entries:entries.slice(0,args.p_limit),total:entries.length});
        }
        qa.writes.push({name,args});
        if(name==='bf_admin_update_animal'){
          const entry=qa.entries.find(e=>e.identity===args.p_identity);
          if(args.p_rarity!==null)entry.rarity=args.p_rarity;
          if(args.p_complex_ability_id!==null)entry.complex_ability_id=args.p_complex_ability_id;
          return json({ok:true,exclusive:entry.exclusive,complex_ability_id:entry.complex_ability_id,ability_cards_updated:0});
        }
        if(name==='bf_admin_commons_art_apply'){
          if(qa.failApply){qa.failCatalog=true;return json({message:'Simulated lost save response',code:'XX000'},500)}
          const entry=qa.entries.find(e=>e.identity===args.p_identity);
          entry.shared_image_path=args.p_image_path;entry.attribution=args.p_attribution;return json({ok:true});
        }
        if(name==='bf_admin_action'){
          const entry=qa.entries.find(e=>e.identity===args.p_payload.identity);
          if(args.p_action==='set_art'){entry.shared_image_path=args.p_payload.image_path;entry.attribution=null}
          else throw Error('Unexpected admin action: '+args.p_action);
          return json({ok:true});
        }
        throw Error('Unexpected RPC: '+name);
      }
      if(url.hostname.endsWith('.supabase.co'))throw Error('Unexpected live service request');
      return nativeFetch(input,init);
    };
    const host=document.createElement('main');document.body.replaceChildren(host);
    document.documentElement.dataset.theme='dark';
    const root=createRoot(host);
    qa.showImporter=visible=>root.render(visible?React.createElement(AdminCommonsArtImporter,{notify:(message)=>qa.notices.push(message),onChanged:()=>qa.changed++}):null);
    qa.showImporter(true);
  })()`);
  await b.click(test('button-commons-batch-mode'));
  if(process.env.ART_RANDOM_QA_ONLY){
    await require('./verify-random-batch.cjs')(b);
    return;
  }
  await b.click(test('button-commons-search-batch'));
  if(process.env.ART_SELECTION_QA_ONLY){
    const cropPixel=async()=>{
      await b.wait("(()=>{const i=document.querySelector('[data-testid=img-quick-art-preview]');return i?.complete&&i.naturalWidth>0})()");
      return b.evaluate("(()=>{const c=document.createElement('canvas');c.width=c.height=1;const x=c.getContext('2d');x.drawImage(document.querySelector('[data-testid=img-quick-art-preview]'),0,0,1,1);return [...x.getImageData(0,0,1,1).data]})()");
    };
    const selected=async index=>b.evaluate(`document.querySelector('[data-testid="button-commons-select-1-${index}"]').getAttribute('aria-pressed')`);
    const choose=async index=>b.click(test('button-commons-select-1-'+index));
    await choose(1); // Photo 101.
    await choose(2); // Photo 102 shares the same observation page.
    assert.equal(await selected(1),'false','First photo must no longer be selected');
    assert.equal(await selected(2),'true','Only the latest photo is selected');
    await b.click(test('button-commons-review-batch'));await preview('QA Animal 1');
    let pixel=await cropPixel();
    assert(pixel[2]>180&&pixel[0]<70,'Cropper must load the second, blue photo');
    assert.match(await b.evaluate("document.querySelector('.qa-meta').textContent"),/photo 102/);
    await b.click(test('button-quick-art-cancel'));
    await choose(1);await b.click(test('button-commons-review-batch'));await preview('QA Animal 1');
    pixel=await cropPixel();
    assert(pixel[0]>180&&pixel[2]<90,'Switching back must load photo 101, not stale photo 102');
    await b.click(test('button-quick-art-cancel'));
    assert.deepEqual(await b.evaluate('[artQa.writes.length,artQa.uploads.length]'),[0,0],'Changing previews must never save art');
    await b.evaluate('artQa.showImporter(false)');
    await b.wait("!document.querySelector('[data-testid=button-commons-batch-mode]')");
    await b.evaluate('artQa.showImporter(true)');
    await b.click(test('button-commons-batch-mode'));await b.click(test('button-commons-search-batch'));
    await choose(1);await choose(2);
    await b.click(test('button-commons-review-batch'));await preview('QA Animal 1');
    pixel=await cropPixel();
    assert(pixel[2]>180&&pixel[0]<70,'Reopening the importer must still use the latest selected photo');
    fs.mkdirSync('generated-artifacts/batch-art-review',{recursive:true});
    fs.writeFileSync('generated-artifacts/batch-art-review/selected-second-photo.jpg',Buffer.from((await b.cmd('Page.captureScreenshot',{format:'jpeg',quality:80})).data,'base64'));
    await b.click(test('button-quick-art-save'));
    await b.wait('artQa.entries[0].shared_image_path!==null&&!document.querySelector("[data-testid=dialog-quick-art]")');
    pixel=await b.evaluate('artQa.uploads[0].pixel');
    assert(pixel[2]>180&&pixel[0]<70,'The saved crop must also contain the latest photo');
    const attribution=await b.evaluate('artQa.entries[0].attribution');
    assert.equal(attribution.source_image_url,'https://inaturalist-open-data.s3.amazonaws.com/photos/102/large.jpg');
    assert.equal(attribution.source_page_url,'https://www.inaturalist.org/observations/1001');
    assert.equal(await b.evaluate('artQa.uploads.length'),1);
    console.log('PASS latest photo selection, distinct approved states for photos sharing an observation, switching both ways, cancel/reopen, importer unmount/remount, correct cropped/uploaded pixels, and matching image attribution.');
    return;
  }
  for (let i = 1; i <= 4; i++) await b.click(test(`button-commons-select-${i}-0`));
  await b.click(test('button-commons-review-batch'));
  await preview('QA Animal 1');
  await selectRarity('rare');
  await b.click(test('button-quick-art-skip'));
  await preview('QA Animal 2');
  assert.deepEqual(await b.evaluate('[artQa.writes.length,artQa.uploads.length,artQa.entries[0].shared_image_path,artQa.entries[0].rarity]'), [0,0,null,'common']);
  await replace('gif');
  await b.wait(`document.querySelector('[data-testid="error-quick-art"]')?.textContent.includes('PNG')`);
  await replace('broken');
  await b.wait(`!!document.querySelector('[data-testid="error-quick-art-decode"]')`);
  await replace('png');
  await preview('QA Animal 2');
  await replace('jpg');
  await preview('QA Animal 2');
  await b.wait(`document.querySelector('.qa-meta')?.textContent.includes('replacement.jpg')`);
  await selectRarity('rare');
  await b.click(test('select-quick-art-complex-ability'));
  await b.click(test('select-quick-art-complex-ability-option-overgrowth'));
  fs.mkdirSync('generated-artifacts/batch-art-review', { recursive: true });
  const image = await b.cmd('Page.captureScreenshot', { format: 'jpeg', quality: 80 });
  fs.writeFileSync('generated-artifacts/batch-art-review/replacement-mobile.jpg', Buffer.from(image.data, 'base64'));
  await b.evaluate('artQa.holdSave=true');
  await b.click(test('button-quick-art-save'));
  await b.wait('typeof artQa.releaseSave==="function"');
  assert.equal(await b.evaluate(`['skip','replace','cancel','save'].every(action=>document.querySelector('[data-testid="button-quick-art-'+action+'"]').disabled)`), true, 'Source and navigation controls must lock during a save');
  await b.evaluate('artQa.holdSave=false;artQa.releaseSave()');
  await preview('QA Animal 3');
  const upload = await b.evaluate('artQa.uploads[0]');
  assert(upload.pixel[2] > 180 && upload.pixel[0] < 70, 'Saved crop must contain the blue replacement, not original orange artwork');
  assert.equal(await b.evaluate('artQa.entries[1].attribution'), null, 'Replacement must not inherit suggested source credit');
  assert.equal(await b.evaluate('artQa.entries[1].rarity'), 'rare');
  assert.equal(await b.evaluate('artQa.entries[1].complex_ability_id'), 'overgrowth', 'The importer must save the selected Complex Mode ability');
  await b.evaluate('artQa.failApply=true');
  await b.click(test('button-quick-art-save'));
  await b.wait(`document.querySelector('[data-testid="error-quick-art"]')?.textContent.includes('lost save')`);
  const pendingCount = await b.evaluate('[artQa.writes.length,artQa.uploads.length]');
  await b.click(test('button-quick-art-skip'));
  await b.wait(`document.querySelector('[data-testid="error-quick-art"]')?.textContent.includes('needs confirmation')`);
  await replace('jpg');
  assert.deepEqual(await b.evaluate('[artQa.writes.length,artQa.uploads.length]'), pendingCount);
  await b.evaluate('artQa.failApply=false;artQa.failCatalog=false');
  await b.click(test('button-quick-art-save'));
  await preview('QA Animal 4');
  assert.equal(await b.evaluate('artQa.uploads.length'), 2, 'Uncertain save retry must reuse the original upload');
  assert.equal(await b.evaluate('artQa.entries[2].attribution.artist'), 'QA licensed photographer');
  await replace('png');
  await preview('QA Animal 4');
  await b.click(test('button-quick-art-skip'));
  await b.wait(`!document.querySelector('[data-testid="dialog-quick-art"]')`);
  assert.deepEqual(await b.evaluate('[artQa.entries[3].shared_image_path,artQa.uploads.length,artQa.changed]'), [null,2,2]);
  await b.click(test('button-commons-clear-skips'));
  await b.click(test('button-commons-search-batch'));
  for (const i of [1,4]) await b.click(test(`button-commons-select-${i}-0`));
  await b.click(test('button-commons-review-batch'));
  await preview('QA Animal 1');
  await replace('png'); await preview('QA Animal 1');
  const beforeCancel = await b.evaluate('[artQa.writes.length,artQa.uploads.length]');
  await b.click(test('button-quick-art-cancel'));
  assert.deepEqual(await b.evaluate('[artQa.writes.length,artQa.uploads.length]'), beforeCancel);
  assert.equal(await b.evaluate(`document.documentElement.scrollWidth<=innerWidth+1`), true);
  await b.cmd('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  await b.click(test('button-commons-review-batch')); await preview('QA Animal 1');
  const desktop = await b.cmd('Page.captureScreenshot', { format: 'jpeg', quality: 80 });
  fs.writeFileSync('generated-artifacts/batch-art-review/review-desktop.jpg', Buffer.from(desktop.data, 'base64'));
  console.log('PASS batch skip (including last card), no art/rarity writes, PNG/JPG replacements, invalid/decode recovery, correct saved pixels, clean source attribution, save-and-advance, uncertain-save guard and retry without reupload, cancel and mobile width.');
}
main().catch(async error=>{console.error(error);console.error(await b?.evaluate("document.querySelector('[data-testid=commons-batch-row-1]')?.innerText"));process.exitCode=1}).finally(async()=>{
  b?.close();
  if(target)await fetch(`http://127.0.0.1:${port}/json/close/${target.id}`).catch(()=>{});
});
