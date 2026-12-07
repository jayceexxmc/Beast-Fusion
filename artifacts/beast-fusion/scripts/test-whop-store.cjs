const fs=require('node:fs'),crypto=require('node:crypto'),path=require('node:path');
const {createClient}=require('../node_modules/@supabase/supabase-js');
const {browserTab,sleep}=require('./browser-test-tools.cjs');
const root=path.resolve(__dirname,'../../..'),pgDir=fs.readdirSync(root+'/node_modules/.pnpm').find(n=>n.startsWith('pg@'));
const {Client}=require(root+`/node_modules/.pnpm/${pgDir}/node_modules/pg`);
const assert=(ok,msg)=>{if(!ok)throw Error(msg)};
async function main(){
 const service=createClient(process.env.VITE_SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false}});
 const users=[];let db,b,tx=false;
 try{
  for(let i=0;i<2;i++){
   const email=`whop-${crypto.randomBytes(5).toString('hex')}@example.test`,password=crypto.randomBytes(24).toString('base64url');
   const result=await service.auth.admin.createUser({email,password,email_confirm:true,user_metadata:{username:'WhopQA'+crypto.randomBytes(3).toString('hex')}});
   if(result.error)throw result.error;
   const client=createClient(process.env.VITE_SUPABASE_URL,process.env.VITE_SUPABASE_ANON_KEY,{auth:{persistSession:false}});
   const login=await client.auth.signInWithPassword({email,password});if(login.error)throw login.error;
   const init=await client.rpc('initialize_profile');if(init.error)throw init.error;
    users.push({id:result.data.user.id,email,password,client,token:login.data.session.access_token,artPath:null});
  }
  const [u,other]=users;
  const api=async(action,body,who=u)=>{const r=await fetch('http://127.0.0.1:80/api/beast/store/'+action,{method:body?'POST':'GET',headers:{authorization:'Bearer '+who.token,...(body?{'content-type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});return{status:r.status,data:await r.json()}};
  const state=await api('state');assert(state.status===200&&state.data.connected,'Live Whop catalog unavailable');
    assert(state.data.offers.some(x=>x.sku==='coins-20000'&&x.quantity===10),'Full-price multi-pack offers were not listed');
    assert(state.data.offers.some(x=>x.sku==='cloudflare-art-retries'&&x.quantity===10),'Cloudflare artwork retry pack quantities were not listed');
    assert(state.data.randomized_enabled===true,'Reviewed paid Daily Spinner offer must be enabled');
   assert(state.data.offers.find(x=>x.sku==='coins-20000'&&x.quantity===2)?.price_cents===1000&&state.data.offers.find(x=>x.sku==='coins-20000'&&x.quantity===2)?.bonus_percent===5,'Two coin packs must retain full price and grant a 5% coin bonus');
   assert(state.data.offers.find(x=>x.sku==='fusion-cells-5'&&x.quantity===6)?.price_cents===600&&state.data.offers.find(x=>x.sku==='fusion-cells-5'&&x.quantity===6)?.bonus_quantity===3,'Six Fusion Cell packs must retain full price and add three cells');
   assert(state.data.offers.find(x=>x.sku==='coin-shield-10'&&x.quantity===1)?.price_cents===500,'Ten-shield pack price is incorrect');
   assert(state.data.offers.find(x=>x.sku==='coin-shield-3'&&x.quantity===7)?.price_cents===1400&&state.data.offers.find(x=>x.sku==='coin-shield-3'&&x.quantity===7)?.bonus_quantity===5,'Seven Coin Shield packs must add five shields at full price');
   assert(state.data.offers.find(x=>x.sku==='cloudflare-art-retries'&&x.quantity===10)?.price_cents===1000&&state.data.offers.find(x=>x.sku==='cloudflare-art-retries'&&x.quantity===10)?.bonus_quantity===0,'Ten artwork retry packs must be $10 with no bonus');
    assert(state.data.offers.find(x=>x.sku==='supporter-30'&&x.quantity===1)?.price_cents===500,'Supporter Pack must be listed when its reward pools are available');
    assert(state.data.offers.find(x=>x.sku==='mythic-fusion'&&x.quantity===1)?.price_cents===200,'Random Undiscovered Triple-Element Mythic Fusion must be listed when its reward pool is available');
    const paidSpinPrices=[100,200,300,400,500,600,700,800,900,1000];
    for(let quantity=1;quantity<=10;quantity++)assert(
     state.data.offers.find(x=>x.sku==='daily-spin-paid'&&x.quantity===quantity)?.price_cents===paidSpinPrices[quantity-1],
     `Paid spinner quantity ${quantity} has the wrong price`
    );
   assert(state.data.offers.find(x=>x.sku==='daily-spin-paid'&&x.quantity===5)?.price_cents===500,'Paid spinner bundles must use the full $1-per-spin price');
   const request={sku:'coins-20000',quantity:2,request_id:crypto.randomUUID(),buyer_eligibility_confirmed:true,price:0,plan_id:'plan_forged'};
  const pay=await api('checkout',request);assert(pay.status===200&&pay.data.purchase_url.startsWith('https://whop.com/'),'Hosted checkout not created');
  const again=await api('checkout',request);assert(again.data.order_id===pay.data.order_id&&again.data.purchase_url===pay.data.purchase_url,'Retry created another checkout');
  assert((await api('checkout',{...request,quantity:11,request_id:crypto.randomUUID()})).status===400,'Invalid quantity accepted');
   assert((await api('checkout',{sku:'coins-20000',quantity:1,request_id:crypto.randomUUID()})).status===400,'Checkout did not require age/country eligibility confirmation');
  assert((await api('verify',{order_id:pay.data.order_id,success:true,payment_id:'pay_forged',paid:true})).data.status==='pending','Unpaid return or forged request granted rewards');
  assert((await api('verify',{order_id:pay.data.order_id},other)).status===404,'Another account read a purchase');
  const hidden=await other.client.from('bf_store_orders').select('id').eq('id',pay.data.order_id);assert(!hidden.error&&hidden.data.length===0,'Order RLS leaked another account');
  const denied=await u.client.rpc('bf_store_server',{p_action:'fulfill',p_data:{id:pay.data.order_id,payment_id:'pay_forged'}});
  assert(!!denied.error,'A player could call the delivery function');
  const url=new URL(process.env.SUPABASE_DATABASE_URL);for(const k of['sslmode','sslrootcert','sslcert','sslkey'])url.searchParams.delete(k);
  db=new Client({connectionString:url.toString(),ssl:{rejectUnauthorized:true,ca:fs.readFileSync('/tmp/supabase-ca.crt','utf8')}});await db.connect();
  await db.query('begin');tx=true;
  await db.query("select set_config('request.jwt.claim.role','service_role',true),set_config('request.jwt.claim.sub',$1,true)",[u.id]);
  const rpc=async(action,data)=>(await db.query('select public.bf_store_server($1,$2) result',[action,data])).rows[0].result;
   const fixture=async(sku,quantity,price_cents)=>{
    const o=await rpc('create',{user_id:u.id,request_id:crypto.randomUUID(),sku,quantity,price_cents,buyer_eligibility_confirmed:true,plan_id:'plan_fixture'});
   await rpc('attach',{id:o.id,checkout_id:'ch_'+crypto.randomBytes(12).toString('hex'),checkout_url:'https://whop.com/checkout/fixture'});
   return await rpc('get',{id:o.id});
  };
    const f=await fixture('coins-20000',3,1500),pid='pay_'+crypto.randomBytes(12).toString('hex');
  const initial=Number((await db.query('select balance from public.bf_wallets where user_id=$1',[u.id])).rows[0]?.balance||0);
  await rpc('fulfill',{id:f.id,checkout_id:f.checkout_id,payment_id:pid,buyer_id:'user_fixture'});
  const repeated=await rpc('fulfill',{id:f.id,checkout_id:f.checkout_id,payment_id:pid,buyer_id:'user_fixture'});
  assert(repeated.already_applied,'Repeated receipt was not idempotent');
  const bal=Number((await db.query('select balance from public.bf_wallets where user_id=$1',[u.id])).rows[0].balance);
   assert(bal===initial+66000&&repeated.base_coins===60000&&repeated.bonus_coins===6000,'Coin bonus delivery was wrong or duplicated');
   const second=await fixture('coins-20000',1,500);await db.query('savepoint duplicate');
  let reused=false;try{await rpc('fulfill',{id:second.id,checkout_id:second.checkout_id,payment_id:pid})}catch{reused=true;await db.query('rollback to savepoint duplicate')}
  assert(reused,'One payment delivered two orders');
    const voucher=await fixture('custom-voucher',1,500);
  const grant=await rpc('fulfill',{id:voucher.id,checkout_id:voucher.checkout_id,payment_id:'pay_'+crypto.randomBytes(12).toString('hex')});
   u.artPath='custom-cards/'+u.id+'/'+crypto.randomUUID()+'.png';
   const artUpload=await service.storage.from('catalog-art').upload(u.artPath,Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p8sAAAAASUVORK5CYII=','base64'),{contentType:'image/png',upsert:false});
   if(artUpload.error)throw artUpload.error;
   await db.query("update storage.objects set owner_id=$1 where bucket_id='catalog-art' and name=$2",[u.id,u.artPath]);
   await db.query('select public.bf_ranked_action($1,$2)',['submit_custom',{id:grant.voucher_id,name:'PG Orb',description:'An original friendly magical orb.',power:0,element:'Air',image_path:u.artPath,request_id:crypto.randomUUID()}]);
  const proposal=(await db.query('select status,power,source from public.bf_ranked_custom_requests where id=$1',[grant.voucher_id])).rows[0];
  assert(proposal.status==='pending'&&proposal.power===0&&proposal.source==='paid','Paid voucher did not reuse PG moderation or preserve Power 0');
    const voucherBundle=await fixture('custom-voucher',2,1000),voucherBundleGrant=await rpc('fulfill',{id:voucherBundle.id,checkout_id:voucherBundle.checkout_id,payment_id:'pay_'+crypto.randomBytes(12).toString('hex'),buyer_id:'user_fixture'});
   const deliveredVouchers=Number((await db.query('select count(*) from public.bf_ranked_custom_requests where order_id=$1 and source=$2',[voucherBundle.id,'paid'])).rows[0].count);
   assert(deliveredVouchers===2&&voucherBundleGrant.voucher_ids?.length===2,'Two-voucher full-price bundle did not deliver two distinct vouchers');
    const cellsOrder=await fixture('fusion-cells-20',2,600),cellsReceipt='pay_'+crypto.randomBytes(12).toString('hex');
   const cellsGrant=await rpc('fulfill',{id:cellsOrder.id,checkout_id:cellsOrder.checkout_id,payment_id:cellsReceipt,buyer_id:'user_fixture'});
    assert(cellsGrant.fusion_cells===41&&cellsGrant.bonus_fusion_cells===1,'Fusion Cell bonus was not delivered');
   const shieldOrder=await fixture('coin-shield-3',1,200),shieldReceipt='pay_'+crypto.randomBytes(12).toString('hex');
   const shieldGrant=await rpc('fulfill',{id:shieldOrder.id,checkout_id:shieldOrder.checkout_id,payment_id:shieldReceipt,buyer_id:'user_fixture'});
   assert(shieldGrant.coin_shields===3,'Three-shield pack was not delivered');
    const shieldBonusOrder=await fixture('coin-shield-3',4,800);
    const shieldBonusGrant=await rpc('fulfill',{id:shieldBonusOrder.id,checkout_id:shieldBonusOrder.checkout_id,payment_id:'pay_'+crypto.randomBytes(12).toString('hex'),buyer_id:'user_fixture'});
    assert(shieldBonusGrant.coin_shields===15&&shieldBonusGrant.bonus_coin_shields===3,'Coin Shield tier bonus was not delivered');
    const retryOrder=await fixture('cloudflare-art-retries',2,200);
    const retryGrant=await rpc('fulfill',{id:retryOrder.id,checkout_id:retryOrder.checkout_id,payment_id:'pay_'+crypto.randomBytes(12).toString('hex'),buyer_id:'user_fixture'});
    const retryWallet=Number((await db.query('select credits from public.bf_fusion_art_retry_wallet where user_id=$1',[u.id])).rows[0].credits);
    assert(retryGrant.artwork_retry_credits===10&&retryWallet===10,'Artwork retry credits were not delivered');
   const beforeConsume=Number((await db.query('select balance from public.bf_coin_shields where user_id=$1',[u.id])).rows[0].balance);
   const useKey='test-use:'+crypto.randomUUID();
   assert((await db.query('select public.bf_coin_shield_consume($1,$2,$3) used',[u.id,useKey,{test:true}])).rows[0].used,'Shield was not consumed');
   assert((await db.query('select public.bf_coin_shield_consume($1,$2,$3) used',[u.id,useKey,{test:true}])).rows[0].used,'Shield consumption retry was not idempotent');
   const afterConsume=Number((await db.query('select balance from public.bf_coin_shields where user_id=$1',[u.id])).rows[0].balance);
   assert(afterConsume===beforeConsume-1,'A retried shield loss consumed more than one shield');
   const rollKey='test-drop:'+crypto.randomUUID();
   const rolled=await db.query('select public.bf_coin_shield_roll($1,$2,$3,$4) won',[u.id,'test_drop',rollKey,{test:true}]);
   const rollRetry=await db.query('select public.bf_coin_shield_roll($1,$2,$3,$4) won',[u.id,'test_drop',rollKey,{test:true}]);
   assert(typeof rolled.rows[0].won==='boolean'&&rolled.rows[0].won===rollRetry.rows[0].won,'Shield reward roll was not repeat-safe');
  await db.query('rollback');tx=false;
   let pages;try{pages=await(await fetch('http://127.0.0.1:9230/json/list')).json()}catch{console.log('SKIP: browser-only checks; DevTools port 9230 is unavailable. API, pricing, and delivery checks passed.');return;}
   const page=pages.find(p=>p.type==='page');if(!page){console.log('SKIP: browser-only checks; no DevTools page is open. API, pricing, and delivery checks passed.');return;}
   b=await browserTab(page.id,9230);
  await b.cmd('Storage.clearDataForOrigin',{origin:'http://127.0.0.1',storageTypes:'all'});
  await b.navigate('/store?order='+pay.data.order_id+'&success=true');await b.wait("!!document.querySelector('input[type=email]')");
  await b.fill('input[type=email]',u.email);await b.fill('input[type=password]',u.password);await b.click('[data-testid=button-auth-submit]');
  await b.wait("document.body?.innerText.includes('Whop connected')",40000);
  await b.wait("document.body?.innerText.includes('Whop has not confirmed')",40000);
  await b.click('[data-testid=checkbox-store-terms]');
   await b.click('[data-testid=checkbox-store-eligibility]');
   await b.wait("!document.querySelector('[data-testid=button-buy-coins-20000]')?.disabled&&!document.querySelector('[data-testid=button-buy-custom-voucher]')?.disabled",20000);
     assert(await b.evaluate("!document.querySelector('[data-testid=button-buy-supporter-30]').disabled&&!document.querySelector('[data-testid=button-buy-mythic-fusion]').disabled&&!document.querySelector('[data-testid=button-buy-daily-spin-paid]').disabled&&document.querySelector('[data-testid=status-odds]')?.innerText.includes('Published offer active')&&document.querySelector('[data-testid=status-mythic-fusion]')?.innerText.includes('Available')"),'All randomized offers should be available only with configured plans and active reward pools');
  await sleep(400);assert(!await b.evaluate('document.documentElement.scrollWidth>innerWidth+1'),'Mobile store overflows');
   fs.writeFileSync('/tmp/beast-whop-store.png',Buffer.from((await b.cmd('Page.captureScreenshot',{format:'png',captureBeyondViewport:false})).data,'base64'));
    console.log('PASS: hosted checkout creation and retry; full-price bundles and bonus items; Cloudflare retry pack listing; paid-spinner odds, ten prices and published status; eligibility confirmation; unpaid/forged returns; cross-account protection; delivery RPC denial; coin/voucher/cell/shield delivery; exactly-once shield use; Power 0 PG proposal; mobile controls and layout. No real charge made.');
 }finally{
  b?.close();if(db){if(tx)await db.query('rollback');await db.end();}
   for(const u of users){if(u.artPath){const removed=await service.storage.from('catalog-art').remove([u.artPath]);if(removed.error)console.error('Temporary voucher test art cleanup failed.')}const d=await service.auth.admin.deleteUser(u.id);if(d.error)throw d.error;}
  console.log('Synthetic accounts removed; simulated delivery fixtures rolled back. Test hosted checkout was not paid.');
 }
}
main().catch(e=>{console.error(e?.stack||e?.message||e);process.exitCode=1});
