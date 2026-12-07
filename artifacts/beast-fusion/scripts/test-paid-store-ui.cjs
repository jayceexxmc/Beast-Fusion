// Real Supabase sign-in; read-only catalog interaction, no simulated purchases.
const fs=require('node:fs'),crypto=require('node:crypto');
const {createClient}=require('../node_modules/@supabase/supabase-js');
const {browserTab}=require('./browser-test-tools.cjs');
async function main(){
 const service=createClient(process.env.VITE_SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false}});
 let uid,b;
 try{
  const email=`store-${crypto.randomBytes(6).toString('hex')}@example.test`,password=crypto.randomBytes(24).toString('base64url');
  const created=await service.auth.admin.createUser({email,password,email_confirm:true,user_metadata:{username:'StoreQA'+crypto.randomBytes(3).toString('hex')}});
  if(created.error)throw created.error;uid=created.data.user.id;
  const pages=await(await fetch('http://127.0.0.1:9230/json/list')).json();b=await browserTab(pages.find(p=>p.type==='page').id,9230);
  await b.cmd('Storage.clearDataForOrigin',{origin:'http://127.0.0.1',storageTypes:'all'});
  await b.navigate('/store');await b.wait("!!document.querySelector('input[type=email]')");
  await b.fill('input[type=email]',email);await b.fill('input[type=password]',password);await b.click('[data-testid=button-auth-submit]');
  await b.wait("!!document.querySelector('[data-testid=list-store-catalog]')");
  const disabled=await b.evaluate("[...document.querySelectorAll('[data-testid^=button-buy-]')].map(x=>x.disabled)");
   if(disabled.length!==11||!disabled.every(Boolean))throw Error('Paid checkout buttons should remain gated until the player saves both acknowledgements');
   const visible=await b.evaluate("document.querySelector('[data-testid=status-odds]')?.innerText.includes('Published offer active')&&document.querySelector('[data-testid=status-supporter-pack]')?.innerText.includes('Available')&&document.querySelector('[data-testid=status-mythic-fusion]')?.innerText.includes('Available')");
   if(!visible)throw Error('All randomized offers should show as available when their published reward pools are active');
  await b.click('[data-testid=button-qty-plus-coins-20000]');await b.click('[data-testid=button-qty-plus-coins-20000]');
  await b.wait("document.querySelector('[data-testid=text-total-coins-20000]')?.textContent.includes('$13.50')");
  await b.fill('[data-testid=input-qty-coins-20000]','100');
  await b.wait("document.querySelector('[data-testid=input-qty-coins-20000]')?.value==='10'");
  await b.fill('[data-testid=input-qty-coins-20000]','0');
  await b.wait("document.querySelector('[data-testid=input-qty-coins-20000]')?.value==='1'");
   await b.click('[data-testid=checkbox-store-terms]');
    await b.wait("document.querySelector('[data-testid=checkbox-store-terms]')?.checked && !document.querySelector('[data-testid=checkbox-store-eligibility]')?.disabled");
   await b.click('[data-testid=checkbox-store-eligibility]');
   await b.wait("[...document.querySelectorAll('[data-testid^=button-buy-]')].every(x=>!x.disabled)");
   if(await b.evaluate('document.documentElement.scrollWidth>innerWidth'))throw Error('Mobile store overflows viewport after enabling purchase controls');
  await b.click('[data-testid=button-details-supporter-30]');
   await b.wait("document.querySelector('[data-testid=text-details-supporter-30]')?.textContent.includes('2,000-coin claim')&&document.querySelector('[data-testid=text-details-supporter-30]')?.textContent.includes('2× weekend coins-and-XP bonus')&&document.querySelector('[data-testid=text-details-supporter-30]')?.textContent.includes('claimable Inbox gift')");
  if(await b.evaluate('document.documentElement.scrollWidth>innerWidth'))throw Error('Mobile store overflows viewport');
  fs.writeFileSync('/tmp/beast-paid-store-mobile.png',Buffer.from((await b.cmd('Page.captureScreenshot',{format:'png',captureBeyondViewport:true})).data,'base64'));
  await b.click('[data-testid=link-store-shop]');
  await b.wait("!!document.querySelector('[data-testid=text-balance]')",40000);
  await b.click('[data-testid=link-shop-store]');
  await b.wait("!!document.querySelector('[data-testid=list-store-catalog]')");
   console.log('PASS: real sign-in; all paid purchases gated until both acknowledgements; quantity arithmetic and bounds; Supporter details; mobile layout; existing crate shop and return navigation.');
 }finally{
  b?.close();
  if(uid){const d=await service.auth.admin.deleteUser(uid);if(d.error)throw d.error;}
  console.log('Synthetic account removed; no charges or paid rewards issued.');
 }
}
main().catch(e=>{console.error(e.message);process.exitCode=1});
