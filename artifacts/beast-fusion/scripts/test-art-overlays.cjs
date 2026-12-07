// Checks the application's loaded styles without changing accounts or saved art.
const {browserTab}=require('./browser-test-tools.cjs');
async function main(){
 const pages=await(await fetch('http://127.0.0.1:9230/json/list')).json();
 const b=await browserTab(pages.find(p=>p.type==='page').id,9230);
 try {
  await b.navigate('/');await b.wait("!!document.querySelector('input[type=email]')");
  const result=await b.evaluate(`(()=>{
    const root=document.createElement('section');root.id='art-overlay-test';
    root.innerHTML=['air','water','earth'].map(element=>'<div class="creature-art '+element+'"><img alt="Test uploaded artwork" src="data:image/svg+xml,%3Csvg xmlns=\\'http://www.w3.org/2000/svg\\' width=\\'300\\' height=\\'200\\'%3E%3Crect width=\\'300\\' height=\\'200\\' fill=\\'%231b6b4f\\'/%3E%3C/svg%3E"></div><div class="creature-art '+element+'"><svg aria-label="Placeholder"></svg></div>').join('');
    document.body.append(root);
    const check=()=>[...root.children].map(el=>({image:!!el.querySelector('img'),before:getComputedStyle(el,'::before').content,after:getComputedStyle(el,'::after').content}));
    const light=check();document.documentElement.dataset.theme='dark';const dark=check();
    root.remove();document.documentElement.removeAttribute('data-theme');return {light,dark};
  })()`);
  for(const [theme,rows] of Object.entries(result))for(const row of rows){
   if(row.image?(row.before!=='none'||row.after!=='none'):(row.before==='none'||row.after==='none'))throw Error('Art overlay regression in '+theme);
  }
  console.log('PASS: Air, Water and Earth uploaded-image overlays hidden in light/dark mode; all procedural placeholder decorations preserved. No stored artwork changed.');
 }finally{b.close()}
}
main().catch(e=>{console.error(e.message);process.exitCode=1});
