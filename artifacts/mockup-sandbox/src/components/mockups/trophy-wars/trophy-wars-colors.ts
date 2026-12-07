import type { TrophyWarsPiece, TrophyWarsSide } from './trophy-wars-engine';

export const TROPHY_WARS_PLAYER_OUTLINES = [
  { name: 'red', color: '#ff7777', glow: 'rgba(255, 78, 78, .62)' },
  { name: 'blue', color: '#75c9ff', glow: 'rgba(65, 172, 255, .64)' },
  { name: 'purple', color: '#ce9aff', glow: 'rgba(177, 101, 255, .62)' },
  { name: 'green', color: '#8ce9a5', glow: 'rgba(85, 221, 122, .60)' },
] as const;

export type TrophyWarsPlayerOutline = (typeof TROPHY_WARS_PLAYER_OUTLINES)[number];

export function trophyWarsPlayerOutlinesByPieceId(
  pieces: readonly Pick<TrophyWarsPiece, 'id' | 'side' | 'owner_user_id'>[],
) {
  const players = new Map<string, TrophyWarsSide>();
  const playerKeyByPieceId = new Map<string, string>();

  for (const piece of pieces) {
    const key = piece.owner_user_id ? `player:${piece.owner_user_id}` : `side:${piece.side}`;
    playerKeyByPieceId.set(piece.id, key);
    if (!players.has(key)) players.set(key, piece.side);
  }

  const sideOrder: Record<TrophyWarsSide, number> = { north: 0, south: 1 };
  const orderedPlayers = [...players.entries()].sort(([keyA, sideA], [keyB, sideB]) =>
    sideOrder[sideA] - sideOrder[sideB] || keyA.localeCompare(keyB));
  const outlineByPlayer = new Map(orderedPlayers.map(([key], index) => [
    key,
    TROPHY_WARS_PLAYER_OUTLINES[index % TROPHY_WARS_PLAYER_OUTLINES.length]!,
  ]));

  return new Map(pieces.map((piece) => [
    piece.id,
    outlineByPlayer.get(playerKeyByPieceId.get(piece.id)!) ?? TROPHY_WARS_PLAYER_OUTLINES[0],
  ]));
}
