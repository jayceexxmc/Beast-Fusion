import { useEffect, useMemo, useState } from 'react';
import { ChessPieceSvg } from '@/components/chess-piece';
import type { BoardRoomMove, PublicRoomState } from '@/lib/minigames-db';
import './minigame-board-room.css';

type Props = { s: PublicRoomState; busy: boolean; onMove: (move: BoardRoomMove) => void };
const files = 'abcdefgh';
const pieceName: Record<string, string> = { k: 'king', q: 'queen', r: 'rook', b: 'bishop', n: 'knight', p: 'pawn' };
const promotionName: Record<string, string> = { q: 'Queen', r: 'Rook', b: 'Bishop', n: 'Knight' };

function useMoveCountdown(deadline?: string) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!deadline) return;
    const timer = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, [deadline]);
  const target = Date.parse(deadline ?? '');
  if (!Number.isFinite(target)) return { text: '3:00', seconds: 180 };
  const remaining = Math.max(0, Math.ceil((target - now) / 1000));
  return { text: `${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, '0')}`, seconds: remaining };
}

function ChessRoomBoard({ s, busy, onMove }: Props) {
  const position = s.state?.chess_position;
  const [selected, setSelected] = useState<string | null>(null);
  const [promotion, setPromotion] = useState<{ from: string; to: string } | null>(null);
  const moveCountdown = useMoveCountdown(s.state?.deadline);
  const board = useMemo(() => {
    const rows = position?.fen.split(' ')[0]?.split('/') ?? [];
    return rows.flatMap(row => [...row].flatMap(symbol => /^\d$/.test(symbol)
      ? Array.from({ length: Number(symbol) }, () => null)
      : [symbol]));
  }, [position?.fen]);
  if (!position || board.length !== 64) return <div className="notice error" role="alert">The Chess board is unavailable. Refresh the room.</div>;

  const players = [...(s.state?.players ?? [])].sort((a, b) => a.seat - b.seat);
  const color = s.self_seat === players[0]?.seat ? 'w' : 'b';
  const myTurn = s.state?.current_seat === s.self_seat && position.turn === color;
  const finished = Boolean(s.state?.results);
  const legalMoves = position.legal_moves ?? [];
  const availableMoves = selected ? legalMoves.filter(move => move.from === selected) : [];
  const targets = new Set(availableMoves.map(move => move.to));

  const squareClick = (square: string, piece: string | null) => {
    if (busy || !myTurn) return;
    if (selected) {
      const candidates = availableMoves.filter(move => move.to === square);
      if (candidates.length) {
        if (candidates.some(move => move.promotion)) setPromotion({ from: selected, to: square });
        else {
          onMove({ from: selected, to: square });
          setSelected(null);
        }
        return;
      }
    }
    const belongsToMe = piece !== null && (color === 'w' ? piece === piece.toUpperCase() : piece === piece.toLowerCase());
    const canMove = belongsToMe && legalMoves.some(move => move.from === square);
    setSelected(canMove ? square : null);
    setPromotion(null);
  };

  return <section className="mbr-board-panel" aria-label="Chess match">
    <div className="mbr-board-heading">
      <span className="pill">You are {color === 'w' ? 'White' : 'Black'}</span>
      <span className="row-sub">{position.turn === 'w' ? 'White' : 'Black'} to move{position.check ? ' · check' : ''}</span>
      <span className="mbr-turn-clock" role="timer" aria-live="off" aria-label={finished ? 'Match finished' : `${myTurn ? 'Your move' : 'Opponent move'}, ${moveCountdown.text} remaining`}>
        {finished ? 'Match finished' : `${myTurn ? 'Your move' : 'Opponent move'} · ${moveCountdown.text}`}
      </span>
    </div>
    <div className="mbr-chess-grid" role="group" aria-label="Chess board">
      {Array.from({ length: 64 }, (_, viewIndex) => {
        const viewRow = Math.floor(viewIndex / 8), viewCol = viewIndex % 8;
        const index = color === 'b' ? (7 - viewRow) * 8 + (7 - viewCol) : viewIndex;
        const row = Math.floor(index / 8), col = index % 8;
        const square = `${files[col]}${8 - row}`;
        const piece = board[index] as string | null;
        const target = targets.has(square);
        return <button type="button" key={square}
          className={`mbr-chess-square ${(row + col) % 2 ? 'dark' : 'light'} ${selected === square ? 'selected' : ''} ${target ? 'target' : ''}`}
          aria-label={`${square}${piece ? `, ${pieceName[piece.toLowerCase()]}` : ''}${target ? ', legal destination' : ''}`}
          aria-pressed={selected === square}
          disabled={busy || !myTurn}
          onClick={() => squareClick(square, piece)}>
          {piece && <ChessPieceSvg code={piece} />}
        </button>;
      })}
    </div>
    {promotion && <div className="mbr-promotion" role="group" aria-label="Choose promotion piece">
      <span>Promote pawn to:</span>
      {Object.entries(promotionName).map(([code, name]) => <button className="btn secondary" key={code}
          type="button" disabled={busy} onClick={() => {
          onMove({ from: promotion.from, to: promotion.to, promotion: code as 'q' | 'r' | 'b' | 'n' });
          setPromotion(null);
          setSelected(null);
        }}>{name}</button>)}
    </div>}
    {!finished && moveCountdown.seconds <= 30 && <div className="mbr-turn-warning" role="status">
      {myTurn ? '30 seconds left to move. If time runs out, this match counts as a resignation.' : 'Your opponent has 30 seconds left to move.'}
    </div>}
    <p className="row-sub mbr-instructions">Each turn has a 3-minute limit. Running out of time counts as a resignation.</p>
    <p className="row-sub mbr-instructions">{myTurn ? 'Tap one of your pieces, then a highlighted square.' : 'The board updates when the other player moves.'}</p>
  </section>;
}

function CheckersRoomBoard({ s, busy, onMove }: Props) {
  const position = s.state?.checkers_position;
  const [selected, setSelected] = useState<number | null>(null);
  const moveCountdown = useMoveCountdown(s.state?.deadline);
  if (!position || position.board.length !== 64) return <div className="notice error" role="alert">The Checkers board is unavailable. Refresh the room.</div>;

  const players = [...(s.state?.players ?? [])].sort((a, b) => a.seat - b.seat);
  const color = s.self_seat === players[0]?.seat ? 'r' : 'b';
  const myTurn = s.state?.current_seat === s.self_seat && position.turn === color;
  const finished = Boolean(s.state?.results);
  const availableMoves = selected === null ? [] : position.legal_moves.filter(move => move.path[0] === selected);
  const targets = new Set(availableMoves.map(move => move.path.at(-1)!));
  const clickSquare = (square: number) => {
    if (busy || !myTurn) return;
    if (targets.has(square)) {
      const move = availableMoves.find(candidate => candidate.path.at(-1) === square);
      if (move) onMove({ path: move.path });
      setSelected(null);
      return;
    }
    const piece = position.board[square] ?? 0;
    const ownPiece = color === 'r' ? piece === 1 || piece === 3 : piece === 2 || piece === 4;
    const canMove = ownPiece && position.legal_moves.some(move => move.path[0] === square);
    setSelected(canMove ? square : null);
  };

  return <section className="mbr-board-panel" aria-label="Checkers match">
    <div className="mbr-board-heading">
      <span className="pill">You are {color === 'r' ? 'Red' : 'Black'}</span>
      <span className="row-sub">{position.turn === 'r' ? 'Red' : 'Black'} to move</span>
      <span className="mbr-turn-clock" role="timer" aria-live="off" aria-label={finished ? 'Match finished' : `${myTurn ? 'Your move' : 'Opponent move'}, ${moveCountdown.text} remaining`}>
        {finished ? 'Match finished' : `${myTurn ? 'Your move' : 'Opponent move'} · ${moveCountdown.text}`}
      </span>
    </div>
    <div className="mbr-checkers-grid" role="group" aria-label="Checkers board">
      {Array.from({ length: 64 }, (_, viewIndex) => {
        const viewRow = Math.floor(viewIndex / 8), viewCol = viewIndex % 8;
        const index = color === 'b' ? (7 - viewRow) * 8 + (7 - viewCol) : viewIndex;
        const row = Math.floor(index / 8), col = index % 8;
        const piece = position.board[index] ?? 0;
        const dark = (row + col) % 2 === 1;
        return <button type="button" key={index}
          className={`mbr-checkers-square ${dark ? 'dark' : 'light'} ${selected === index ? 'selected' : ''} ${targets.has(index) ? 'target' : ''}`}
          aria-label={`Row ${8 - row}, ${files[col]}${piece ? `, ${piece === 1 || piece === 3 ? 'red' : 'black'}${piece >= 3 ? ' king' : ''} piece` : ''}${targets.has(index) ? ', legal destination' : ''}`}
          aria-pressed={selected === index}
          disabled={busy || !myTurn}
          onClick={() => clickSquare(index)}>
          {!!piece && <span className={`mbr-checker-piece ${piece === 1 || piece === 3 ? 'red' : 'black'} ${piece >= 3 ? 'king' : ''}`}>{piece >= 3 ? '♛' : ''}</span>}
        </button>;
      })}
    </div>
    {!finished && moveCountdown.seconds <= 30 && <div className="mbr-turn-warning" role="status">
      {myTurn ? '30 seconds left to move. If time runs out, this match counts as a resignation.' : 'Your opponent has 30 seconds left to move.'}
    </div>}
    <p className="row-sub mbr-instructions">Each turn has a 3-minute limit. Running out of time counts as a resignation.</p>
    <p className="row-sub mbr-instructions">{myTurn ? 'Tap one of your pieces, then a highlighted square. Multi-jumps complete in one move.' : 'The board updates when the other player moves.'}</p>
  </section>;
}

export function MinigameBoardRoom(props: Props) {
  if (props.s.room.game === 'chess') return <ChessRoomBoard {...props} />;
  if (props.s.room.game === 'checkers') return <CheckersRoomBoard {...props} />;
  return null;
}
