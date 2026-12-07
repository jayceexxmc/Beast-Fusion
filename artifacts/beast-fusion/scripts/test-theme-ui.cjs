// Real Supabase account, browser/device theme behavior and mobile screen checks.
const fs=require('node:fs'),crypto=require('node:crypto');
const {createClient}=require('../node_modules/@supabase/supabase-js');
const {browserTab,sleep}=require('./browser-test-tools.cjs');
async function main(){
 const service=createClient(process.env.VITE_SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false}});
 let uid,b,other,otherId;
 try{
  const pages=await(await fetch('http://127.0.0.1:9230/json/list')).json();b=await browserTab(pages.find(p=>p.type==='page').id,9230);
  await b.cmd('Storage.clearDataForOrigin',{origin:'http://127.0.0.1',storageTypes:'all'});
  await b.cmd('Emulation.setEmulatedMedia',{features:[{name:'prefers-color-scheme',value:'dark'}]});
  await b.navigate('/');await b.wait("!!document.querySelector('[data-testid=button-theme-toggle]')");
  await b.wait("document.documentElement.dataset.theme==='dark'");
  await b.click('.auth-theme-toggle');await b.wait("document.documentElement.dataset.theme==='light'");
  await b.navigate('/');await b.wait("!!document.querySelector('.auth-theme-toggle')");
  if(await b.evaluate('document.documentElement.dataset.theme')!=='light')throw Error('Explicit preference lost on reload');
  await b.click('.auth-theme-toggle');await b.wait("document.documentElement.dataset.theme==='dark'");
  fs.writeFileSync('/tmp/beast-dark-login.png',Buffer.from((await b.cmd('Page.captureScreenshot',{format:'png'})).data,'base64'));
  const email=`theme-${crypto.randomBytes(5).toString('hex')}@example.test`,password=crypto.randomBytes(24).toString('base64url');
  const created=await service.auth.admin.createUser({email,password,email_confirm:true,user_metadata:{username:'ThemeQA'+crypto.randomBytes(3).toString('hex')}});
  if(created.error)throw created.error;uid=created.data.user.id;
  await b.fill('input[type=email]',email);await b.fill('input[type=password]',password);await b.click('[data-testid=button-auth-submit]');
  await b.wait("!!document.querySelector('[data-testid=link-home-shop]')",40000);
  const issues=[];
  for(const path of['/','/collection','/fusion','/decks','/shop','/store','/ranked','/care','/minigames','/online','/profile','/history','/odds','/settings']){
   await b.navigate(path);await b.wait("!!document.querySelector('.page-wrap')");await sleep(900);
   if(await b.evaluate("document.documentElement.dataset.theme!=='dark'||getComputedStyle(document.body).filter!=='none'"))issues.push(path+': wrong theme or image inversion');
   if(await b.evaluate('document.documentElement.scrollWidth>innerWidth+1'))issues.push(path+': horizontal overflow');
    for(const theme of ['dark','light']){
      console.log('Checking',path,theme);
     await b.evaluate(`document.documentElement.dataset.theme=${JSON.stringify(theme)};document.documentElement.classList.toggle('dark',${theme==='dark'})`);
     await sleep(120);
     if(await b.evaluate("document.documentElement.scrollWidth>innerWidth+1"))issues.push(path+': '+theme+' horizontal overflow');
     const contrast=await b.evaluate(`(() => {
      const rgb=v=>{const srgb=v.match(/color\\(srgb\\s+([^)]+)\\)/i);const values=(srgb?srgb[1]:v).match(/[\\d.]+/g)||[];return values.slice(0,3).map(n=>Number(n)*(srgb?255:1))};
      const lum=v=>rgb(v).map(n=>{n/=255;return n<=.04045?n/12.92:((n+.055)/1.055)**2.4}).reduce((s,n,i)=>s+n*[.2126,.7152,.0722][i],0);
      const solidStops=image=>{
       const layers=[];let depth=0,start=0;
       for(let i=0;i<image.length;i++){if(image[i]==='(')depth++;else if(image[i]===')')depth--;else if(image[i]===','&&depth===0){layers.push(image.slice(start,i));start=i+1}}
       layers.push(image.slice(start));
       for(const layer of layers){if(!/gradient\\(/i.test(layer))continue;const colors=[...layer.matchAll(/rgba?\\(([^)]+)\\)|color\\(srgb\\s+([^)]+)\\)/gi)].map(m=>{const isSrgb=!!m[2],a=(m[1]||m[2]).match(/[\\d.]+/g)||[];if(a.length>3&&Number(a[3])<.95)return null;return 'rgb('+a.slice(0,3).map(n=>Math.round(Number(n)*(isSrgb?255:1))).join(', ')+')'}).filter(Boolean);if(colors.length)return colors}
       return [];
      };
      const bgs=el=>{for(let p=el;p;p=p.parentElement){const s=getComputedStyle(p);if(s.backgroundImage&&s.backgroundImage!=='none'){const stops=solidStops(s.backgroundImage);if(stops.length)return stops}const c=s.backgroundColor,values=c.match(/[\\d.]+/g)||[];if(values.length>3&&Number(values[3])<.95)continue;if(c!=='rgba(0, 0, 0, 0)'&&c!=='transparent')return [c]}return [getComputedStyle(document.body).backgroundColor]};
      return [...document.querySelectorAll('.subhead,.field>span,.input,.row-sub')].filter(e=>e.getBoundingClientRect().width&&e.innerText?.trim()).map(e=>{const s=getComputedStyle(e),backgrounds=bgs(e),a=lum(s.color),ratios=backgrounds.map(background=>{const c=lum(background);return (Math.max(a,c)+.05)/(Math.min(a,c)+.05)});return {text:e.innerText.slice(0,35),selector:e.tagName.toLowerCase()+'.'+String(e.className).trim().replace(/\\s+/g,'.'),color:s.color,backgrounds,ratio:Math.min(...ratios)}}).filter(x=>x.ratio<4.5);
     })()`);
     if(contrast.length)issues.push(path+': '+theme+' low contrast '+JSON.stringify(contrast));
    }
    await b.evaluate("document.documentElement.dataset.theme='dark';document.documentElement.classList.add('dark')");
    await sleep(120);
   if(path==='/'||path==='/collection'||path==='/settings')fs.writeFileSync('/tmp/beast-dark-'+(path==='/'?'home':path.slice(1))+'.png',Buffer.from((await b.cmd('Page.captureScreenshot',{format:'png'})).data,'base64'));
  }
  if(issues.length)throw Error(issues.join('\n'));
  await b.click('[data-testid=button-theme-system]');
  await b.cmd('Emulation.setEmulatedMedia',{features:[{name:'prefers-color-scheme',value:'light'}]});
  await b.wait("document.documentElement.dataset.theme==='light'");
  await b.cmd('Emulation.setEmulatedMedia',{features:[{name:'prefers-color-scheme',value:'dark'}]});
  await b.wait("document.documentElement.dataset.theme==='dark'");
  const tab=await b.cmd('Target.createTarget',{url:'http://127.0.0.1:80/settings'});otherId=tab.targetId;other=await browserTab(otherId,9230);
  await other.wait("!!document.querySelector('[data-testid=button-theme-dark]')",40000);
  await b.click('[data-testid=button-theme-light]');await other.wait("document.documentElement.dataset.theme==='light'");
  await b.click('[data-testid=button-theme-dark]');await other.wait("document.documentElement.dataset.theme==='dark'");
  const client=createClient(process.env.VITE_SUPABASE_URL,process.env.VITE_SUPABASE_ANON_KEY,{auth:{persistSession:false}});
  const auth=await client.auth.signInWithPassword({email,password});if(auth.error)throw auth.error;
  const cards=await client.from('cards').select('id').eq('owner_id',uid).limit(12);if(cards.error)throw cards.error;
  const deck=await client.rpc('save_deck',{p_name:'Theme test',p_card_ids:cards.data.map(c=>c.id),p_deck_id:null});if(deck.error)throw deck.error;
  const match=await client.rpc('start_match',{p_mode:'1v1',p_difficulty:'easy',p_deck_id:deck.data.id});if(match.error)throw match.error;
  await b.navigate('/battle?match='+match.data.id);await b.wait("document.querySelectorAll('[data-testid^=button-hand-]').length===5",40000);
  await sleep(500);
   const battleText=await b.evaluate("['.aobj-val b','.bt-score b','.bt-score-state'].map(s=>{const e=document.querySelector(s);return e?getComputedStyle(e).color:'missing:'+s})");
  if(battleText.some(c=>Math.max(...c.match(/\d+/g).slice(0,3).map(Number))<140))throw Error('Unreadable battle objectives or scores');
  if(await b.evaluate('document.documentElement.scrollWidth>innerWidth+1'))throw Error('Battle overflow');
  fs.writeFileSync('/tmp/beast-dark-battle.png',Buffer.from((await b.cmd('Page.captureScreenshot',{format:'png'})).data,'base64'));
  await b.cmd('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
  await b.navigate('/settings');await b.wait("!!document.querySelector('[data-testid=button-theme-dark]')");
  await sleep(400);
  if(await b.evaluate('document.documentElement.scrollWidth>innerWidth+1'))throw Error('Desktop overflow');
  await b.click('.sidebar [data-testid=button-theme-toggle]');await b.wait("document.documentElement.dataset.theme==='light'");
  await b.click('[data-testid=button-theme-dark]');await b.wait("document.documentElement.dataset.theme==='dark'");
  fs.writeFileSync('/tmp/beast-dark-desktop.png',Buffer.from((await b.cmd('Page.captureScreenshot',{format:'png'})).data,'base64'));
  console.log('PASS: login toggle, system default, saved explicit preference/reload, 14 signed-in mobile screens, sampled text contrast >=4.5:1, Device changes, cross-tab sync, loaded five-card bot-battle layout and desktop theme controls.');
 }finally{
  other?.close();if(otherId&&b)await b.cmd('Target.closeTarget',{targetId:otherId}).catch(()=>{});
  b?.close();if(uid){const d=await service.auth.admin.deleteUser(uid);if(d.error)throw d.error;}
  console.log('Synthetic account and its unfinished test match removed. No match reward was claimed.');
 }
}
main().catch(e=>{console.error(e.stack||e.message);process.exitCode=1});
