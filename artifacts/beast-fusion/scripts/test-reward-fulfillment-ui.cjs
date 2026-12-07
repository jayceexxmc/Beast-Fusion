// Real presentation components, isolated browser fixtures; no live reward grants.
const assert=require('node:assert/strict'),fs=require('node:fs');
const {browserTab}=require('./browser-test-tools.cjs');
const port=Number(process.env.BROWSER_PORT||9235);
(async()=>{
 let b,target;
 try{
  target=await(await fetch(`http://127.0.0.1:${port}/json/new?about:blank`,{method:'PUT'})).json();
  b=await browserTab(target.id,port);
  const errors=[];b.onEvent(e=>{if(e.method==='Runtime.exceptionThrown')errors.push(e.params.exceptionDetails.text)});
  await b.navigate('/login');
  await b.evaluate(`(async()=>{
   const React=(await import('/node_modules/.vite/deps/react.js')).default;
   const dom=await import('/node_modules/.vite/deps/react-dom_client.js'),{createRoot}=dom.default??dom;
   const {CrateReceipt}=await import('/src/pages/bible.tsx'),{Rules}=await import('/src/pages/raid-rooms.tsx');
   const host=document.createElement('main');host.style.cssText='max-width:960px;margin:auto;padding:16px';
   document.body.replaceChildren(host);const root=createRoot(host);
   const card={id:'fixture',name:'Mythic Triad',power:6,rarity:'mythical',element:'Air',secondary_element:'Earth',tertiary_element:'Water'};
   const receipts={
    all:{outcome:'all_rewards',card,coins:3000,variant_tokens:10},
    oldCoins:{outcome:'coins',coins:3000},oldTokens:{outcome:'variant_token',variant_tokens:1},
    oldFusion:{outcome:'triple_fusion',card},unavailable:{outcome:'unavailable',message:'Your unopened crate and all three rewards are reserved.'}
   };
   window.showRewardFixture=key=>root.render(React.createElement('div',null,
    React.createElement('section',{className:'bible-page'},React.createElement(CrateReceipt,{outcome:{...receipts[key],request_id:'fixture',sealed_crates:0}})),
    React.createElement('div',{className:'raid-page room-raids'},React.createElement(Rules,{t:{injury_odds:{fatigued:3,injured:1.5,wounded:.5}}}))
   ));
   window.showRewardFixture('all');
  })()`);
  await b.wait("!!document.querySelector('[data-testid=status-bible-crate-outcome]')");
  fs.mkdirSync('generated-artifacts/reward-fulfillment',{recursive:true});
  for(const width of [390,1280])for(const theme of ['light','dark']){
   await b.cmd('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:width<600});
   await b.evaluate(`document.documentElement.dataset.theme=${JSON.stringify(theme)}`);
   const actual=await b.evaluate(`(()=>{
    const receipt=document.querySelector('[data-testid=status-bible-crate-outcome]'),rules=document.querySelector('.raid-rules');
    return{receipt:receipt.innerText,count:receipt.querySelectorAll('li').length,rules:rules.innerText,
     rulesGap:parseFloat(getComputedStyle(rules.querySelector('ol')).rowGap),
     oddsGap:parseFloat(getComputedStyle(document.querySelector('.rr-odds')).gap),
     overflow:document.documentElement.scrollWidth>innerWidth};
   })()`);
   assert(actual.receipt.includes('All three rewards awarded')&&actual.receipt.includes('3,000')&&actual.receipt.includes('10 Variant Tokens')&&actual.receipt.includes('Mythic Triad'));
   assert.equal(actual.count,3);assert(actual.rules.includes('Pet XP from raids is not capped'));
   assert(actual.rulesGap>=14&&actual.oddsGap>=12);assert.equal(actual.overflow,false);
   const image=await b.cmd('Page.captureScreenshot',{format:'jpeg',quality:85});
   fs.writeFileSync(`generated-artifacts/reward-fulfillment/rewards-rules-${width}-${theme}.jpg`,Buffer.from(image.data,'base64'));
  }
  for(const[key,label]of [['oldCoins','Coins awarded'],['oldTokens','1 variant tokens awarded'],['oldFusion','Triple-element Mythic Fusion awarded'],['unavailable','Entitlement preserved']]){
   await b.evaluate(`showRewardFixture(${JSON.stringify(key)})`);
   await b.wait(`document.querySelector('[data-testid=status-bible-crate-outcome]').innerText.includes(${JSON.stringify(label)})`);
  }
  assert.deepEqual(errors,[]);
  console.log('PASS real Blessed Crate all-three receipt and historical/unavailable receipts, uncapped raid rules, spaced rule/odds entries, phone/desktop and light/dark bounds.');
 }finally{
  b?.close();if(target)await fetch(`http://127.0.0.1:${port}/json/close/${target.id}`).catch(()=>{});
 }
})().catch(e=>{console.error(e.message);process.exitCode=1});
