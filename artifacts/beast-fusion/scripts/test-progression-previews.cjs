const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const pkgs=path.resolve(__dirname,'../../../node_modules/.pnpm');
const ts=require(pkgs+'/'+fs.readdirSync(pkgs).find(n=>n.startsWith('typescript@'))+'/node_modules/typescript');
function load(name){
 const module={exports:{}};
 vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(__dirname,'../src/lib/'+name+'.ts'),'utf8'),
  {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,
  {module,exports:module.exports,require:()=>({})});
 return module.exports;
}
const {careFeedPreview:preview,careFeedXp:xp}=load('care-db');
for(const [n,total,bonus] of [[1,20,0],[5,110,10],[10,240,40],[20,520,120]]){
 const p=preview(n,100,1000);assert.equal(p.xp,total);assert.equal(p.bonusXp,bonus);
}
for(const food of [0,1,4,5,9,10,13,19,20,40])for(let remaining=0;remaining<=800;remaining++){
 let expected=0;
 if(remaining>0)for(let n=1;n<=food;n++){expected=n;if(xp(n)>=remaining)break;}
 const p=preview('max',food,remaining);
 assert.equal(p.quantity,expected,`Max at food ${food}, remaining ${remaining}`);
 assert.equal(p.xp,Math.min(remaining,xp(expected)));
 assert.equal(p.bonusXp,Math.max(0,p.xp-expected*20));
}
assert.equal(preview(5,100,105).bonusXp,5);
assert.equal(preview(5,100,90).bonusXp,0);
assert.equal(preview('max',100,-10).xp,0);
const coins=load('account-level-coins');
for(const [level,reward,total] of [[1,0,0],[2,100,100],[3,200,300],[4,300,600],[10,900,4500],[11,1000,5500],[12,1000,6500],[7000,1000,6994500]]){
 assert.equal(coins.accountLevelCoinReward(level),reward);assert.equal(coins.accountLevelCoinTotal(level),total);
}
assert.equal(coins.accountLevelCoinsGained(1,4),600);
assert.equal(coins.accountLevelCoinsGained(4,7),1500);
assert.equal(coins.accountLevelCoinsGained(10,12),2000);
assert.equal(coins.accountLevelCoinsGained(7,4),0);
console.log('PASS: all feed quantities, every Max threshold/food limit through 800 XP, partial/capped bonuses, banked XP; progressive coin sequence, multi-level totals and large cumulative sums.');
