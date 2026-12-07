// Real BFA editor/renderers with isolated account/RPC fixtures; no live player writes.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { browserTab } = require('./browser-test-tools.cjs');
const port = Number(process.env.COSMETIC_TEST_CDP_PORT || 9230);
const cardId = '11111111-1111-4111-8111-111111111111';
const fixture = `(async()=>{
  const {supabase}=await import('/src/lib/beast-db.ts');
  const state=window.bfaCropFixture={saved:JSON.parse(localStorage.getItem('fixture-bfa-crop-saved')||'null'),
    uid:'22222222-2222-4222-8222-222222222222',editable:true,failSave:false,calls:[]};
  supabase.auth.getSession=async()=>({data:{session:state.uid?{user:{id:state.uid}}:null},error:null});
  window.bfaCropSignOut=()=>supabase.auth.signOut({scope:'local'});
  const originalRpc=supabase.rpc.bind(supabase);
  supabase.rpc=async(name,args)=>{
    if(name==='bf_bfa_art_crop') return {data:{editable:state.editable,crop:state.editable?state.saved:null},error:null};
    if(name==='bf_bfa_art_crop_history') return {data:{total:1,entries:[{
      edit_id:10,card_name:'BFA Crop Test',actor_name:'Another player',
      actor_id:'33333333-3333-4333-8333-333333333333',created_at:'2026-11-14T01:00:00Z',
      old_crop:{x:50,y:50,zoom:1},new_crop:{x:100,y:20,zoom:1.35}
    }].slice(args.p_offset,args.p_offset+args.p_limit)},error:null};
    if(name==='bf_bfa_art_crop_save'){
      state.calls.push({name,args});
      if(state.failSave)return {data:null,error:new Error('Crop save fixture unavailable')};
      state.saved={x:args.p_x,y:args.p_y,zoom:args.p_zoom};
      localStorage.setItem('fixture-bfa-crop-saved',JSON.stringify(state.saved));
      return {data:{editable:true,crop:state.saved},error:null};
    }
    return originalRpc(name,args);
  };
  const [reactModule,domModule,{BfaGradeCropEditor},{BfaGradeSeal},{SpecimenCard},{AdminBfaCropHistory}]=await Promise.all([
    import('/node_modules/.vite/deps/react.js'),import('/node_modules/.vite/deps/react-dom_client.js'),
    import('/src/components/bfa-grade-crop-editor.tsx'),import('/src/components/bfa-grade-seal.tsx'),
    import('/src/components/specimen-card.tsx'),import('/src/components/admin-bfa-crop-history.tsx')]);
  const r=reactModule.default||reactModule,dom=domModule.default||domModule;
  const host=document.createElement('div');host.id='bfa-editor-fixture';
  Object.assign(host.style,{position:'fixed',inset:'0',overflowY:'auto',zIndex:'2147483647',
    background:'#14221e',padding:'12px',boxSizing:'border-box'});
  document.body.append(host);
  const card={id:'${cardId}',name:'BFA Crop Test',category:'Animal',element:'Earth',rarity:'rare',power:6,
    crop_x:27,crop_y:61,crop_zoom:1.2};
  const svg='<svg xmlns="http://www.w3.org/2000/svg" width="800" height="800"><rect width="800" height="800" fill="#48647d"/><circle cx="650" cy="190" r="120" fill="#f4c17c"/><path d="M0 700L450 300 800 800H0" fill="#608757"/></svg>';
  const imageUrl='data:image/svg+xml,'+encodeURIComponent(svg);
  dom.createRoot(host).render(r.createElement(r.Fragment,null,
    r.createElement(BfaGradeCropEditor,{card,grade:6,imageUrl,testId:'editor-bfa-seal'}),
    r.createElement(AdminBfaCropHistory,{identity:'animal:44444444-4444-4444-8444-444444444444',cardName:card.name}),
    r.createElement('div',{style:{position:'absolute',left:'-900px',width:200}},
      r.createElement(BfaGradeSeal,{card,grade:6,imageUrl,testId:'mirror-bfa-seal'}),
      r.createElement(BfaGradeSeal,{card:{...card,id:'55555555-5555-4555-8555-555555555555'},grade:6,imageUrl,testId:'other-owner-bfa-seal'}),
      r.createElement(SpecimenCard,{item:card,imageUrl,testId:'unchanged-normal-card'}))));
})()`;

(async () => {
  let browser, target;
  try {
    target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json();
    browser = await browserTab(target.id, port);
    await browser.cmd('Storage.clearDataForOrigin', { origin: 'http://127.0.0.1', storageTypes: 'all' });
    const mount = async () => {
      await browser.evaluate('window.bfaFixtureLeaving=true');
      await browser.navigate('/login');
      await browser.wait("!window.bfaFixtureLeaving&&document.readyState==='complete'&&!!document.querySelector('[data-testid=input-email]')");
      await browser.evaluate(fixture);
      await browser.wait("!!document.querySelector('[data-testid=button-edit-bfa-crop]')");
    };
    const setRange = async (key, value) => browser.evaluate(`(()=>{
      const input=document.querySelector('[data-testid=input-bfa-crop-${key}]');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,${value});
      input.dispatchEvent(new Event('input',{bubbles:true}));
      input.dispatchEvent(new Event('change',{bubbles:true}));
    })()`);
    const cropStyle = testId => browser.evaluate(`(()=>{
      const image=document.querySelector('[data-testid=${testId}] img');
      return {position:image.style.objectPosition,transform:image.style.transform};
    })()`);
    await mount();
    await browser.click('[data-testid=button-edit-bfa-crop]');
    await setRange('x', 100); await setRange('y', 20); await setRange('zoom', 1.35);
    await browser.wait("document.querySelector('[data-testid=editor-bfa-seal] img')?.style.objectPosition==='100% 20%'");
    assert.deepEqual(await cropStyle('editor-bfa-seal'), { position: '100% 20%', transform: 'scale(1.35)' });
    assert.equal((await cropStyle('mirror-bfa-seal')).position, '27% 61%', 'draft does not change other previews');
    assert.equal(await browser.evaluate("document.querySelectorAll('#bfa-editor-fixture input[type=file]').length"), 0);
    const capture = await browser.cmd('Page.captureScreenshot', { format: 'jpeg', quality: 80 });
    fs.writeFileSync('/tmp/bfa-crop-editor.jpg', Buffer.from(capture.data, 'base64'));
    await browser.click('[data-testid=button-save-bfa-crop]');
    await browser.wait("!document.querySelector('[data-testid=bfa-crop-controls]')");
    await browser.wait("document.querySelector('[data-testid=mirror-bfa-seal] img')?.style.objectPosition==='100% 20%'");
    await browser.wait("document.querySelector('[data-testid=other-owner-bfa-seal] img')?.style.objectPosition==='100% 20%'");
    await browser.click('[data-testid=button-admin-bfa-crop-history-animal-44444444-4444-4444-8444-444444444444]');
    await browser.wait("!!document.querySelector('[data-testid=row-admin-bfa-crop-edit-animal-44444444-4444-4444-8444-444444444444-10]')");
    const historyText = await browser.evaluate("document.querySelector('[data-testid=row-admin-bfa-crop-edit-animal-44444444-4444-4444-8444-444444444444-10]').innerText");
    assert.match(historyText, /Another player/);
    assert.match(historyText, /100%/);
    const calls = await browser.evaluate('window.bfaCropFixture.calls');
    assert.deepEqual(calls, [{ name: 'bf_bfa_art_crop_save', args: { p_card: cardId, p_x: 100, p_y: 20, p_zoom: 1.35 } }]);
    assert.deepEqual(await cropStyle('unchanged-normal-card'), { position: '27% 61%', transform: 'scale(1.2)' });

    await browser.click('[data-testid=button-edit-bfa-crop]');
    await setRange('x', 0);
    await browser.click('[data-testid=button-cancel-bfa-crop]');
    assert.equal((await cropStyle('editor-bfa-seal')).position, '100% 20%', 'cancel restores the saved crop');
    await browser.click('[data-testid=button-edit-bfa-crop]');
    await setRange('x', 10);
    await browser.evaluate('window.bfaCropFixture.failSave=true');
    await browser.click('[data-testid=button-save-bfa-crop]');
    await browser.wait("!!document.querySelector('#bfa-editor-fixture [role=alert]')");
    assert.equal((await cropStyle('mirror-bfa-seal')).position, '100% 20%', 'failed saves do not replace the saved crop');
    await browser.click('[data-testid=button-cancel-bfa-crop]');

    await mount();
    await browser.wait("document.querySelector('[data-testid=editor-bfa-seal] img')?.style.objectPosition==='100% 20%'");
    assert.equal((await cropStyle('editor-bfa-seal')).transform, 'scale(1.35)', 'saved crop survives a fresh document');
    await browser.click('[data-testid=button-edit-bfa-crop]');
    await setRange('x', 0);
    await browser.evaluate(`(async()=>{
      const state=window.bfaCropFixture;state.uid=null;state.editable=false;
      await window.bfaCropSignOut();
    })()`);
    await browser.wait("!document.querySelector('[data-testid=button-edit-bfa-crop]')&&!document.querySelector('[data-testid=bfa-crop-controls]')");
    await browser.wait("document.querySelector('[data-testid=editor-bfa-seal] img')?.style.objectPosition==='27% 61%'");
    await browser.evaluate(`(()=>{
      const state=window.bfaCropFixture;state.uid='33333333-3333-4333-8333-333333333333';
      window.dispatchEvent(new Event('focus'));
    })()`);
    await browser.sleep(100);
    assert.equal(await browser.evaluate("!!document.querySelector('[data-testid=button-edit-bfa-crop]')"), false, 'non-owners have no crop editor');
    console.log('PASS: live crop preview, save/reload, shared BFA updates, cancel, errors, account boundaries, crop-only payload and unchanged normal cards.');
  } finally {
    browser?.close();
    if (target) await fetch(`http://127.0.0.1:${port}/json/close/${target.id}`).catch(() => {});
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
