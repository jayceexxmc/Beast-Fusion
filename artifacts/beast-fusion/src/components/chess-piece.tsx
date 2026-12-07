import type { ReactElement } from "react";
export type PieceCode = 'K' | 'Q' | 'R' | 'B' | 'N' | 'P' | 'k' | 'q' | 'r' | 'b' | 'n' | 'p';

export const PIECE_NAME: Record<string, string> = { k: 'king', q: 'queen', r: 'rook', b: 'bishop', n: 'knight', p: 'pawn' };

/** Original geometric silhouettes drawn on a 100x100 grid. */
const SHAPES: Record<string, ReactElement> = {
  p: <><circle cx="50" cy="30" r="12" /><path d="M41 42h18l6 28H35z" /><path d="M26 86c0-10 8-16 24-16s24 6 24 16z" /></>,
  r: <><path d="M28 16h10v8h7v-8h10v8h7v-8h10v20l-8 6v28H36V42l-8-6z" /><path d="M24 86c0-9 6-14 26-14s26 5 26 14z" /></>,
  n: <><path d="M36 72c0-14 6-22 14-30l-14 6-8-8 14-18 6-8 4 8c16 2 26 16 24 50z" /><circle cx="44" cy="30" r="3" className="cp-eye" /><path d="M24 86c0-9 6-14 26-14s26 5 26 14z" /></>,
  b: <><circle cx="50" cy="14" r="6" /><path d="M50 20c12 8 18 20 14 32-2 6-6 10-6 18H42c0-8-4-12-6-18-4-12 2-24 14-32z" /><path d="M52 30l-8 14" className="cp-cut" /><path d="M24 86c0-9 6-14 26-14s26 5 26 14z" /></>,
  q: <><circle cx="20" cy="26" r="6" /><circle cx="35" cy="18" r="6" /><circle cx="50" cy="14" r="6" /><circle cx="65" cy="18" r="6" /><circle cx="80" cy="26" r="6" /><path d="M20 30l12 40h36l12-40-14 18-6-28-10 26-10-26-6 28z" /><path d="M24 86c0-9 6-14 26-14s26 5 26 14z" /></>,
  k: <><path d="M46 6h8v8h8v8h-8v10h-8V22h-8v-8h8z" /><path d="M50 32c-20 0-30 10-26 22 2 6 8 10 10 16h32c2-6 8-10 10-16 4-12-6-22-26-22z" /><path d="M24 86c0-9 6-14 26-14s26 5 26 14z" /></>,
};

export function ChessPieceSvg({ code, className = '' }: { code: string; className?: string }) {
  const white = code === code.toUpperCase();
  const t = code.toLowerCase();
  return <svg viewBox="0 0 100 100" className={`cp ${white ? 'cp-w' : 'cp-b'} ${className}`} aria-hidden focusable="false">
    <g strokeLinejoin="round" strokeLinecap="round">{SHAPES[t]}</g>
  </svg>;
}
