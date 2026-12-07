const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
function loadEngines() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'checkers-captures-'));
  const esbuild = require('../../api-server/node_modules/esbuild');
  for (const [name, entry] of Object.entries({
    server: '../../api-server/src/lib/checkers-engine.ts',
    local: '../src/lib/offline-checkers-engine.ts',
  })) esbuild.buildSync({ entryPoints: [path.resolve(__dirname, entry)], outfile: `${dir}/${name}.cjs`, bundle: true, platform: 'node', format: 'cjs', logLevel: 'silent' });
  return { server: require(`${dir}/server.cjs`), local: require(`${dir}/local.cjs`), close: () => fs.rmSync(dir, { recursive: true, force: true }) };
}
function position(server, pieces, turn = 'r') {
  const board = Array(64).fill(0);
  for (const [at, piece] of Object.entries(pieces)) board[Number(at)] = piece;
  return { board, turn, moves: [], quiet: 0, repetitions: {}, outcome: 'playing', reason: '', legal_moves: server.legalMoves(board, turn) };
}
function run() {
  const engines = loadEngines(), { server, local } = engines;
  try {
    const crownRace = position(server, { 58: 1, 49: 2, 51: 2, 33: 2, 26: 2, 60: 4 });
    const next = local.advanceOfflineCheckers(crownRace, [58, 40], 'normal', 'r');
    assert.equal(next.outcome, 'loss');
    assert.equal(next.board[49], 0, 'jumped black man must be gone');
    assert.equal(next.board[40], 1, 'the jumping red man must not turn into the bot king');
    assert.equal(next.board[58], 4, 'a DIFFERENT bot piece legitimately crowns on the vacated starting square');
    assert.equal(next.board[51], 0);
    assert.deepEqual(server.advanceCheckers(crownRace, [58, 40], 'normal', 'r').board, next.board);
    assert.deepEqual(next.moves.map(m => m.path), [[58, 40], [51, 58]]);

    const fixtures = [
      [position(server, { 42: 1, 33: 4, 17: 2 }), [42, 24, 10]],
      [position(server, { 17: 2, 26: 3, 44: 1 }, 'b'), [17, 35, 53]],
      [position(server, { 17: 1, 10: 4, 12: 2 }), [17, 3]],
      [position(server, { 42: 2, 51: 3, 49: 1 }, 'b'), [42, 60]],
    ];
    const verify = (board, move) => {
      const original = [...board], piece = board[move.path[0]], end = move.path.at(-1);
      const result = local.applyOfflineCheckersMove(board, { ...move, captures: [] });
      assert.deepEqual(result, server.applyCheckersMove(board, move));
      assert.deepEqual(board, original, 'previews must not mutate the saved board');
      for (const at of move.captures) assert.equal(result[at], 0, 'every captured man or king must be removed');
      const owns = (v, color) => v !== 0 && v % 2 === color;
      const count = (b, color) => b.filter(v => owns(v, color)).length;
      assert.equal(count(result, piece % 2), count(board, piece % 2));
      assert.equal(count(result, 1 - piece % 2), count(board, 1 - piece % 2) - move.captures.length);
      assert.equal(result[end], piece === 1 && end < 8 || piece === 2 && end >= 56 ? piece + 2 : piece);
    };
    for (const [p, chosen] of fixtures) {
      const move = p.legal_moves.find(m => JSON.stringify(m.path) === JSON.stringify(chosen));
      assert(move, `expected legal capture ${chosen}`);
      verify(p.board, move);
      if (chosen.length > 2) {
        const preview = local.applyOfflineCheckersMove(p.board, { path: chosen.slice(0, 2), captures: [] });
        assert.equal(preview[move.captures[0]], 0);
        assert.equal(preview[move.captures[1]], p.board[move.captures[1]], 'future victims stay until jumped');
      }
    }
    let seed = 13458, checked = 0;
    const random = n => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return (seed >>> 16) % n; };
    for (let sample = 0; sample < 1200; sample++) {
      const board = Array(64).fill(0);
      for (let n = 0; n < 14; n++) {
        const row = random(8), col = random(4) * 2 + (1 - row % 2);
        board[row * 8 + col] = 1 + random(4);
      }
      for (const color of ['r', 'b']) for (const move of server.legalMoves(board, color)) {
        verify(board, move); checked++;
      }
    }
    console.log(`PASS Checkers capture invariants: ${checked} legal moves, both colors, men/kings, multi-jumps, partial previews, crowning, no board mutation, and the bot-promotion display-race fixture.`);
  } finally { engines.close(); }
}
module.exports = { loadEngines, position };
if (require.main === module) run();
