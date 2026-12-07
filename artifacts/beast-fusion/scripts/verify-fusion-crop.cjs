const assert = require('node:assert/strict');
const fs = require('node:fs');

module.exports = async function verifyFusionCrop({ browser: b, db, uid }) {
  const errors = [], uploads = [];
  await b.cmd('Network.enable');
  b.onEvent(event => {
    if (event.method === 'Runtime.exceptionThrown') errors.push(event.params.exceptionDetails.text);
    if (event.method === 'Network.requestWillBeSent') {
      const r = event.params.request;
      if (['POST', 'PUT'].includes(r.method) && /\/storage\/v1\/object\/(card-art|catalog-art)\//.test(r.url)) uploads.push(r.url);
    }
  });
  const wallet = async () => (await db.query('select fusion_cells from public.bf_care_wallets where user_id=$1', [uid])).rows[0].fusion_cells;
  const initialCells = await wallet();
  const fingerprint = () => b.evaluate(`(()=>{
    const image=document.querySelector('img[alt="Fusion artwork preview"]'),canvas=document.createElement('canvas');
    canvas.width=canvas.height=8;const ctx=canvas.getContext('2d');ctx.drawImage(image,0,0,8,8);
    return {width:image.naturalWidth,height:image.naturalHeight,pixels:Array.from(ctx.getImageData(0,0,8,8).data)};
  })()`);
  async function select(mime, broken = false) {
    const result = await b.evaluate(`(async()=>{
      const canvas=document.createElement('canvas');canvas.width=900;canvas.height=300;
      const ctx=canvas.getContext('2d');['#e03a32','#287edf','#26a956'].forEach((color,i)=>{ctx.fillStyle=color;ctx.fillRect(i*300,0,300,300)});
      const blob=${broken ? "new Blob([new Uint8Array([137,80,78,71,13,10,26,10]),'broken'],{type:'image/png'})" : `await new Promise(r=>canvas.toBlob(r,${JSON.stringify(mime)},.9))`};
      const file=new File([blob],${JSON.stringify('source.' + (mime === 'image/jpeg' ? 'jpg' : mime.split('/')[1]))},{type:blob.type});
      const input=document.querySelector('[data-testid=input-fusion-art]'),dt=new DataTransfer();dt.items.add(file);input.files=dt.files;input.dispatchEvent(new Event('change',{bubbles:true}));
      return {size:file.size};
    })()`);
    assert(result.size > 0 && result.size < 8 * 1024 * 1024);
  }
  await b.wait("document.querySelector('[data-testid=input-fusion-art]')?.disabled===false");
  await select('image/png', true);
  await b.wait("!!document.querySelector('[data-testid=error-quick-art-decode]')");
  assert.equal(await b.evaluate("document.querySelector('[data-testid=button-quick-art-save]').disabled"), true);
  await b.click('[data-testid=button-quick-art-cancel]');
  assert.equal(await b.evaluate('!!document.querySelector(\'img[alt="Fusion artwork preview"]\')'), false);

  await select('image/jpeg');
  await b.wait("document.querySelector('[data-testid=img-quick-art-preview]')?.naturalWidth===900");
  assert.equal(await b.evaluate('!!document.querySelector(\'img[alt="Fusion artwork preview"]\')'), false, 'Selection is not committed before crop approval');
  assert.equal(await b.evaluate("!!document.querySelector('[data-testid=field-quick-art-rarity]')"), false, 'No admin controls in player cropper');
  await b.click('[data-testid=button-quick-art-fit]');
  assert(Number(await b.evaluate("document.querySelector('[data-testid=input-quick-art-zoom]').value")) < 1);
  await b.click('[data-testid=button-quick-art-reset]');
  const filledZoom = Number(await b.evaluate("document.querySelector('[data-testid=input-quick-art-zoom]').value"));
  assert(filledZoom >= 1 && filledZoom < 1.02, 'Fill frame includes the cropper’s small edge-coverage margin');
  await b.click('[data-testid=button-quick-art-zoom-in]');
  const before = await b.evaluate("parseFloat(document.querySelector('[data-testid=img-quick-art-preview]').style.left)");
  const point = await b.evaluate("(()=>{const r=document.querySelector('[data-testid=preview-quick-art]').getBoundingClientRect();return{x:r.x+r.width*.25,y:r.y+r.height*.5,dx:r.width*.5}})()");
  await b.cmd('Emulation.setTouchEmulationEnabled', { enabled: true });
  await b.cmd('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: point.x, y: point.y }] });
  for (let i = 1; i <= 5; i++) await b.cmd('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: point.x + point.dx * i / 5, y: point.y }] });
  await b.cmd('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  const after = await b.evaluate("parseFloat(document.querySelector('[data-testid=img-quick-art-preview]').style.left)");
  assert(after > before + 10, 'Real phone drag must reposition the image');
  fs.mkdirSync('generated-artifacts/fusion-crop', { recursive: true });
  for (const width of [390, 1280]) {
    await b.cmd('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 600 });
    const bounds = await b.evaluate("(()=>{const p=document.querySelector('[data-testid=dialog-quick-art]'),r=p.getBoundingClientRect();return{left:r.left,right:r.right,top:r.top,bottom:r.bottom,focused:p.contains(document.activeElement),viewport:innerWidth}})()");
    assert(bounds.left >= 0 && bounds.right <= width && bounds.top >= 0 && bounds.bottom <= 900);
    assert(bounds.focused);
    const image = await b.cmd('Page.captureScreenshot', { format: 'jpeg', quality: 85 });
    fs.writeFileSync(`generated-artifacts/fusion-crop/editor-${width}.jpg`, Buffer.from(image.data, 'base64'));
  }
  await b.click('[data-testid=button-quick-art-save]');
  await b.wait('document.querySelector(\'img[alt="Fusion artwork preview"]\')?.naturalWidth===1024');
  const approved = await fingerprint();
  assert.equal(approved.height, 1024);
  await b.click('[data-testid=button-fusion-art-crop]');
  await b.wait("document.querySelector('[data-testid=img-quick-art-preview]')?.naturalWidth===900");
  await b.click('[data-testid=button-quick-art-reset-crop]');
  await b.click('[data-testid=button-quick-art-cancel]');
  assert.deepEqual(await fingerprint(), approved, 'Cancel editing keeps the approved crop');
  for (const mime of ['image/png', 'image/webp']) {
    await select(mime);
    await b.wait("document.querySelector('[data-testid=img-quick-art-preview]')?.naturalWidth===900");
    await b.click('[data-testid=button-quick-art-cancel]');
    assert.deepEqual(await fingerprint(), approved, 'Cancel replacement keeps the approved crop');
  }
  await b.evaluate("window.__fusionCropOldDocument=true");
  await b.navigate('/fusion');
  await b.wait('!window.__fusionCropOldDocument&&document.querySelector(\'img[alt="Fusion artwork preview"]\')?.naturalWidth===1024', 40000);
  assert.deepEqual(await fingerprint(), approved, 'A fresh document restores the actual cropped pixels');
  assert.equal(await wallet(), initialCells);
  assert.deepEqual(uploads, [], 'Cropping must not upload to personal or shared storage');
  assert.deepEqual(errors, []);
  console.log('PASS signed-in Fusion Lab: JPG/PNG/WebP selection, broken-image rejection, real touch pan, zoom/fit/reset, mobile/desktop crop modal, original-image re-edit, cancel/replacement safety, exact cropped draft restored after reload, and no uploads/material spending.');
};
