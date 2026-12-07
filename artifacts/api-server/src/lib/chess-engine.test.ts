import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { CHESS_HARD_BOT_SEARCH } from '@workspace/game-engines';
import { addChessCaptures, advanceChess, botWouldForfeit, chooseBot, describeChessPosition, startChess, type Position, type Color } from './chess-engine';
assert.deepEqual(CHESS_HARD_BOT_SEARCH, { timeMs: 520, maxNodes: 9_600, maxDepth: 3 }, 'Hard Chess search budget is reduced by 20%');
function fixture(moves: string[], color: Color): Position {
  const c = new Chess(); for (const m of moves) c.move(m);
  return { fen: c.fen(), moves, turn: c.turn(), check: c.isCheck(), outcome: 'playing', reason: '',
    last_move: null, legal_moves: c.moves({verbose:true}).map(m=>({from:m.from,to:m.to,...(m.promotion?{promotion:m.promotion}:{})})) };
}
for(let i=0;i<30;i++){
  const c=new Chess(),legal=c.moves({verbose:true}),before=c.fen();
  const picked=chooseBot(c,'easy');assert(legal.some(m=>m.from===picked.from&&m.to===picked.to));
  assert.equal(c.fen(),before);
}
const captureGame = fixture(['e4','d5','exd5','Qxd5'], 'w');
const captureSummary = addChessCaptures({ ...captureGame, captures: undefined });
assert.deepEqual(captureSummary.captures, [{ by: 'w', piece: 'p' }, { by: 'b', piece: 'p' }], 'capture history retains which side took each piece, including legacy saved positions');
const enPassantCapture = advanceChess(fixture(['e4','a6','e5','d5'], 'w'), 'easy', 'w', { from: 'e5', to: 'd6' });
assert.equal(enPassantCapture.moves[4], 'exd6', 'the test move is en passant');
assert.ok(enPassantCapture.captures?.some((capture) => capture.by === 'w' && capture.piece === 'p'), 'en passant appears in the capture history even if the bot captures on its reply');
const botDownToTwo = new Chess('k7/8/8/8/8/8/1r6/KR3BB1 b - - 0 1');
assert.equal(botWouldForfeit(botDownToTwo, 'w'), true, 'the bot gives up a hopeless two-piece endgame when the player has a clear material lead');
const balancedRooks = new Chess('k7/8/8/8/8/8/1r6/KR6 b - - 0 1');
assert.equal(botWouldForfeit(balancedRooks, 'w'), false, 'the bot does not resign an equal rook endgame');
assert.equal(botWouldForfeit(new Chess(), 'w'), false, 'the bot does not resign from the opening');
const oldFiftyMovePosition = new Chess('7k/8/8/8/8/8/8/R5K1 w - - 100 51');
assert.equal(describeChessPosition(oldFiftyMovePosition, 'w').outcome, 'playing', 'reaching 50 moves without capture or pawn movement no longer ends a live game');
const easy=startChess('easy','b');assert.equal(easy.moves.length,1);assert.equal(easy.turn,'b');
for (const difficulty of ['normal','hard'] as const) {
  const white = startChess(difficulty,'w'), black = startChess(difficulty,'b');
  assert.equal(white.moves.length,0);assert.equal(white.legal_moves.length,20);
  assert.equal(black.moves.length,1);assert.equal(black.turn,'b');
  const after = advanceChess(white,difficulty,'w',{from:'e2',to:'e4'});
  assert.equal(after.moves.length,2);assert.equal(after.turn,'w');assert.equal(white.moves.length,0);
  assert.throws(()=>advanceChess(white,difficulty,'w',{from:'e2',to:'e5'}),/not legal/);
  assert.throws(()=>advanceChess(white,difficulty,'b',{from:'e2',to:'e4'}),/your turn/);
  const tactical = new Chess('7k/5Q2/6K1/8/8/8/8/8 w - - 0 1'), before = tactical.fen();
  const botMove=chooseBot(tactical,difficulty);assert.equal(tactical.fen(),before);
  tactical.move(botMove);assert.equal(tactical.isCheckmate(),true,'Bot finds an immediate mate');
  const won=advanceChess(fixture(['e4','e5','Bc4','Nc6','Qh5','Nf6'],'w'),difficulty,'w',{from:'h5',to:'f7'});
  assert.equal(won.outcome,'win');assert.equal(won.moves.length,7);assert.equal(won.legal_moves.length,0);
  const lost=advanceChess(fixture(['f3','e5','g4'],'b'),difficulty,'b',{from:'d8',to:'h4'});
  assert.equal(lost.outcome,'win'); // Human is Black in this fixture.
  const humanLoss=advanceChess(fixture(['f3','e5'],'w'),difficulty,'w',{from:'g2',to:'g4'});
  assert.equal(humanLoss.outcome,'loss');assert.equal(humanLoss.reason,'Checkmate');
  const draw=advanceChess(fixture(['Nf3','Nf6','Ng1','Ng8','Nf3','Nf6','Ng1'],'b'),difficulty,'b',{from:'f6',to:'g8'});
  assert.equal(draw.outcome,'draw');assert.equal(draw.reason,'Threefold repetition');
  const castle=advanceChess(fixture(['e4','e5','Nf3','Nc6','Bc4','Nf6'],'w'),difficulty,'w',{from:'e1',to:'g1'});
  const cc=new Chess(castle.fen);assert.equal(cc.get('g1')?.type,'k');assert.equal(cc.get('f1')?.type,'r');assert.equal(cc.get('e1'),undefined);
  const ep=advanceChess(fixture(['e4','a6','e5','d5'],'w'),difficulty,'w',{from:'e5',to:'d6'});
  assert.equal(ep.moves[4],'exd6');assert.equal(new Chess(ep.fen).get('d5'),undefined);
  for(const promotion of ['q','r','b','n']) {
    const promoted=advanceChess(fixture(['a4','h5','a5','h4','a6','h3','axb7','hxg2'],'w'),difficulty,'w',{from:'b7',to:'a8',promotion});
    assert.equal(new Chess(promoted.fen).get('a8')?.type,promotion);
  }
  const resigned=advanceChess(white,difficulty,'w',undefined,true);
  assert.equal(resigned.outcome,'resigned');assert.equal(resigned.moves.length,0);
  assert.throws(()=>advanceChess(resigned,difficulty,'w',{from:'e2',to:'e4'}),/finished/);
}
console.log('PASS Chess: both bots/legal turns; input immutability; immediate mate; terminal wins; castling; en passant; all promotions; repetition draw; resignation and illegal moves.');
