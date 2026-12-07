const assert = require('node:assert/strict');
function solve(givens, size = 9) {
  const board = [...givens], height = size === 6 ? 2 : 3;
  function visit() {
    let cell = -1, options = [];
    for (let i = 0; i < board.length; i++) if (!board[i]) {
      const row = Math.floor(i / size), col = i % size;
      const candidates = Array.from({ length: size }, (_, n) => n + 1).filter(n => board.every((v, j) => v !== n ||
        (Math.floor(j / size) !== row && j % size !== col &&
          (Math.floor(Math.floor(j / size) / height) !== Math.floor(row / height) || Math.floor((j % size) / 3) !== Math.floor(col / 3)))));
      if (!candidates.length) return false;
      if (cell < 0 || candidates.length < options.length) { cell = i; options = candidates; }
      if (options.length === 1) break;
    }
    if (cell < 0) return true;
    for (const n of options) { board[cell] = n; if (visit()) return true; }
    board[cell] = 0; return false;
  }
  assert(visit(), 'Fixture must have a valid solution'); return board;
}
module.exports = async function verifyHints(browser) {
  const readBoard = () => browser.evaluate("[...document.querySelectorAll('.bdk-cell')].map(e=>e.querySelector('.bdk-cell-notes')?0:Number(e.textContent))");
  const click = async selector => {
    await browser.evaluate(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({block:'center'})`);
    await browser.click(selector);
  };
  const givens = await readBoard(), solution = solve(givens);
  const empty = givens.flatMap((v, i) => v ? [] : [i]);
  assert(empty.length >= 4);
  const entries = [...givens];
  for (let n = 0; n < 3; n++) {
    const index = empty[n];
    const value = n === 2 ? solution[index] : Array.from({ length: 9 }, (_, j) => j + 1)
      .find(v => v !== solution[index] && entries.filter(x => x === v).length < 9);
    await click(`[data-testid=beastdoku-cell-${index}]`);
    await click(`[data-testid=beastdoku-number-${value}]`);
    entries[index] = value;
  }
  await click(`[data-testid=beastdoku-cell-${empty[3]}]`);
  await click('[data-testid=button-beastdoku-notes]');
  for (const n of [1, 3, 9]) await click(`[data-testid=beastdoku-number-${n}]`);
  const notes = await browser.evaluate("document.querySelector('.bdk-cell-notes').textContent");
  await click('[data-testid=button-beastdoku-hint]');
  await browser.wait("document.querySelector('[data-testid=button-beastdoku-hint]').textContent.includes('9 left')");
  assert.deepEqual(await readBoard(), entries, 'Checking must not clear or replace any entered digit');
  assert.equal(await browser.evaluate("document.querySelector('.bdk-cell-notes').textContent"), notes);
  assert.equal(await browser.evaluate("document.querySelector('[data-testid=button-beastdoku-notes]').getAttribute('aria-pressed')"), 'true');
  for (const index of empty.slice(0, 2)) {
    const color = await browser.evaluate(`(()=>{
      const e=document.querySelector('[data-testid=beastdoku-cell-${index}]');
      return {hinted:e.classList.contains('hinted'),color:getComputedStyle(e).color};
    })()`);
    assert(color.hinted);
    const [r, g, b] = color.color.match(/[\d.]+/g).map(Number);
    assert(r > g && r > b, 'Wrong entries must be red');
  }
  assert.equal(await browser.evaluate(`document.querySelector('[data-testid=beastdoku-cell-${empty[2]}]').classList.contains('hinted')`), false);
  // Correct one marked cell. The other mark must survive editing and reload.
  await click('[data-testid=button-beastdoku-notes]');
  await click(`[data-testid=beastdoku-cell-${empty[0]}]`);
  await click('[data-testid=button-beastdoku-erase]');
  await click(`[data-testid=beastdoku-number-${solution[empty[0]]}]`);
  entries[empty[0]] = solution[empty[0]];
  assert(await browser.evaluate(`document.querySelector('[data-testid=beastdoku-cell-${empty[1]}]').classList.contains('hinted')`));
  await browser.wait("!!document.querySelector('.bdk-save.s-saved')");
  await browser.navigate('/minigames/beastdoku');
  await browser.wait("document.querySelectorAll('.bdk-cell').length===81&&document.querySelector('[data-testid=button-beastdoku-hint]').textContent.includes('9 left')");
  assert.deepEqual(await readBoard(), entries);
  assert.equal(await browser.evaluate(`document.querySelector('[data-testid=beastdoku-cell-${empty[0]}]').classList.contains('hinted')`), false);
  assert(await browser.evaluate(`document.querySelector('[data-testid=beastdoku-cell-${empty[1]}]').classList.contains('hinted')`));
  assert.equal(await browser.evaluate("document.querySelector('.bdk-cell-notes').textContent"), notes);
  await click('[data-testid=button-beastdoku-hint]');
  await browser.wait("document.querySelector('[data-testid=button-beastdoku-hint]').textContent.includes('8 left')");
  assert.deepEqual(await readBoard(), entries);
  console.log('PASS Beastdoku: current local entries checked against server solution, wrong numbers red without erasing correct/incorrect digits, notes and note mode preserved, one hint consumed, editing preserves other red marks, refresh restores entries/notes without marking corrected digits, repeated checks preserve the board.');
};
module.exports.checkNoteSizing = async (browser, minimum) => {
  const sizing = await browser.evaluate(`(()=>{
    const notes=document.querySelector('.bdk-cell-notes'),style=getComputedStyle(notes);
    const cells=[...notes.children].map(e=>e.getBoundingClientRect());
    return {font:parseFloat(style.fontSize),weight:Number(style.fontWeight),height:Math.min(...cells.map(r=>r.height)),width:Math.min(...cells.map(r=>r.width))};
  })()`);
  assert(sizing.font >= minimum, `Notes should be at least ${minimum}px: ${JSON.stringify(sizing)}`);
  assert(sizing.weight >= 600, 'Pencil marks should have a readable weight');
  assert(sizing.font <= sizing.height + 1 && sizing.width > 0, 'Larger notes must still fit their rows');
};
