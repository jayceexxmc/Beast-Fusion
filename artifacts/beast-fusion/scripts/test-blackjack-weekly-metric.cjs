const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const source = fs.readFileSync(path.join(__dirname, '../src/lib/minigame-weekly-db.ts'), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const api = {};
new Function('exports', 'require', compiled)(api, name => {
  if (name === './beast-db') return { requireDb() { throw new Error('Not called in metric test'); } };
  if (name === './youknow-weekly-db') return {};
  throw new Error(`Unexpected module: ${name}`);
});
assert.equal(api.WEEKLY_MINIGAMES.blackjack.metric, 'Coins won');
assert.equal(api.WEEKLY_MINIGAMES.blackjack.rule, 'Positive coins paid out for completed Blackjack wins are added together. Wagers and losses do not count.');
for (const game of ['chess', 'checkers']) assert.equal(api.WEEKLY_MINIGAMES[game].metric, 'Wins');
assert.equal(api.WEEKLY_MINIGAMES.beastdoku.metric, 'Puzzles cleared');

const migration = fs.readFileSync(path.join(__dirname, '../supabase/migrations/094_other_minigame_weekly_leaderboards.sql'), 'utf8');
assert.match(migration, /create trigger bf_minigame_weekly_blackjack_coin_receipt after insert on public\.bf_coin_events/);
assert.match(migration, /new\.kind='minigame' and new\.amount>0 and new\.details->>'game'='blackjack'/);
assert.match(migration, /new\.details->>'outcome'='win' and new\.event_key like 'mini-result:%'/);
assert.match(migration, /case when game='blackjack' then won_coins else wins::bigint end desc/);
assert.match(migration, /'score',case when p_game='blackjack' then r\.won_coins else r\.wins end/);

const page = fs.readFileSync(path.join(__dirname, '../src/pages/minigame-leaderboard.tsx'), 'utf8');
assert.match(page, /game === 'blackjack' \? row\.won_coins \?\? 0 : row\.wins \?\? 0/);
console.log('PASS weekly leaderboard metrics: Blackjack totals positive server-recorded win payouts; Chess and Checkers still rank by wins and Beastdoku by puzzles cleared.');
