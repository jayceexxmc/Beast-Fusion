import type { TrophyWarsLastEvent, TrophyWarsPiece, TrophyWarsSide } from './trophy-wars-engine';

export type TrophyWarsAnnouncementPart = { text: string; pieceId?: string };
export type TrophyWarsActionNotice = { id: string; text: string; side: TrophyWarsSide };
export type TrophyWarsActionNotices = Record<TrophyWarsSide, TrophyWarsActionNotice | null>;
export type TrophyWarsActionAnnouncement = {
  id: string;
  text: string;
  actions: Array<{ label: string; text: string }>;
};

export function trophyWarsEventActorSide(
  event: TrophyWarsLastEvent | null | undefined,
  pieces: TrophyWarsPiece[],
): TrophyWarsSide | null {
  if (!event) return null;
  if (!['move', 'bot_move', 'coop_bot_move', 'powerup', 'base_attack', 'trophy_attack', 'trophy_attacks_forest_bear'].includes(event.kind)) {
    return null;
  }

  const actorId = ['move', 'bot_move', 'coop_bot_move', 'powerup'].includes(event.kind)
    ? event.piece_id
    : event.attacker_id;
  if (typeof actorId === 'string') {
    const actor = pieces.find((piece) => piece.id === actorId);
    if (actor) return actor.side;
  }
  if (event.side === 'north' || event.side === 'south') return event.side;
  if (event.kind === 'base_attack' && (event.base_side === 'north' || event.base_side === 'south')) {
    return event.base_side === 'north' ? 'south' : 'north';
  }
  return null;
}

export function updateTrophyWarsActionNotices(
  current: TrophyWarsActionNotices,
  incoming: TrophyWarsActionNotice,
): TrophyWarsActionNotices {
  const previous = current[incoming.side];
  if (previous?.id === incoming.id && previous.text === incoming.text) return current;
  return { ...current, [incoming.side]: incoming };
}

export function combineTrophyWarsActionNotices(
  notices: TrophyWarsActionNotices,
): TrophyWarsActionAnnouncement | null {
  const actions = [
    notices.south ? { label: 'Your side', ...notices.south } : null,
    notices.north ? { label: 'Opponent', ...notices.north } : null,
  ].filter((action): action is { label: string; id: string; side: TrophyWarsSide; text: string } => action !== null);
  if (actions.length === 0) return null;
  return {
    id: actions.map((action) => `${action.side}:${action.id}`).join('|'),
    text: actions.map((action) => `${action.label}: ${action.text}`).join('\n'),
    actions: actions.map(({ label, text }) => ({ label, text })),
  };
}

export function forestBearAttackAnnouncementParts({
  targetId,
  targetName,
  outcome,
  damage,
  knockedOut,
}: {
  targetId?: string;
  targetName: string;
  outcome: 'hit' | 'miss';
  damage?: number;
  knockedOut?: boolean;
}): TrophyWarsAnnouncementPart[] {
  const parts: TrophyWarsAnnouncementPart[] = [
    { text: 'Grizzly Bear' },
    { text: outcome === 'hit' ? ' hit ' : ' missed ' },
    { text: targetName, ...(targetId ? { pieceId: targetId } : {}) },
  ];

  if (outcome === 'hit' && Number(damage) > 0) parts.push({ text: ` for ${damage} damage` });
  if (knockedOut) parts.push({ text: ' and knocked it out' });
  parts.push({ text: '.' });
  return parts;
}
