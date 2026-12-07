import type { MiniState } from './minigames-db';
import type { GameSound } from './game-audio';
import type { AnimalQuizState } from './animal-art-quiz-db';
import { trophyWarsAttacksUsed, type TrophyWarsBoardState, type TrophyWarsForestBearEvent } from './trophy-wars-engine';
export type SoundEvent = { id: string; sound: GameSound; delay?: number };
export function soundRevision(snapshot: unknown): number {
  if (Array.isArray(snapshot)) return snapshot.length;
  if (snapshot && typeof snapshot === 'object') {
    const value = snapshot as { step?: number; score?: number; wrong_answers?: number };
    return value.step ?? ((value.score ?? 0) + (value.wrong_answers ?? 0));
  }
  return 0;
}
export function quizSoundEvents(before: AnimalQuizState, after: AnimalQuizState): SoundEvent[] {
  return after.feedback && (before.question?.id !== after.question?.id || !before.feedback)
    ? [{ id: `${after.question?.id}:${after.score}:${after.wrong_answers}`, sound: after.feedback.is_correct ? 'correct' : 'incorrect' }] : [];
}
export function cardSoundEvents(before: MiniState, after: MiniState): SoundEvent[] {
  if (after.step < before.step) return [];
  const events: SoundEvent[] = [];
  const cardSound: GameSound = 'soft-card';
  const oldTop = before.discard?.at(-1)?.id, top = after.discard?.at(-1)?.id;
  if (top && top !== oldTop) events.push({ id: `play:${after.step}:${top}`, sound: cardSound });
  const dealt = Math.max(0, before.deck_count - after.deck_count,
    ...after.players.map(p => Math.max(0, p.count - (before.players.find(old => old.seat === p.seat)?.count ?? p.count))));
  const oldDealer = new Set(before.dealer?.map(c => c.id));
  const dealer = after.dealer?.filter(c => !oldDealer.has(c.id)).length ?? 0;
  for (let i = 0; i < Math.min(6, Math.max(dealt, dealer)); i++) events.push({ id: `draw:${after.step}:${after.deck_count}:${after.dealer?.map(c => c.id).join(',')}:${i}`, sound: cardSound, delay: (i + (events.length ? 1 : 0)) * .1 });
  return events;
}
export function chessSoundEvents(before: string[], after: string[]): SoundEvent[] {
  if (after.length <= before.length) return [];
  const moves = after.slice(before.length).slice(-4);
  return moves.flatMap((san, n) => [
    { id: `${after.length - moves.length + n}:slide:${san}`, sound: 'slide' as const, delay: n * .4 },
    { id: `${after.length - moves.length + n}:place:${san}`, sound: 'place' as const, delay: n * .4 + .14 },
    ...(san.includes('x') ? [{ id: `${after.length - moves.length + n}:capture:${san}`, sound: 'capture' as const, delay: n * .4 + .18 }] : []),
  ]);
}
type CheckerMove = { path: number[]; captures: number[] };
export function checkersSoundEvents(before: CheckerMove[], after: CheckerMove[]): SoundEvent[] {
  if (after.length <= before.length) return [];
  const moves = after.slice(before.length).slice(-4);
  return moves.flatMap((move, n) => {
    const count = Math.max(1, move.captures.length);
    const events: SoundEvent[] = Array.from({ length: Math.min(12, count) }, (_, jump) => ({
      id: `${after.length - moves.length + n}:${move.path.join('-')}:${jump}`, sound: move.captures.length ? 'jump' : 'slide', delay: n * .6 + jump * .15,
    }));
    events.push({ id: `${after.length - moves.length + n}:${move.path.join('-')}:placed`, sound: 'place', delay: n * .6 + count * .15 });
    return events;
  });
}

type TrophyWarsSoundState = TrophyWarsBoardState;

function trophyOutcomeSound(outcome: unknown): GameSound | null {
  if (outcome === 'hit') return 'trophy-hit';
  if (outcome === 'miss') return 'trophy-miss';
  if (outcome === 'protect') return 'trophy-protect';
  if (outcome === 'counter') return 'trophy-counter';
  return null;
}

/** Detects confirmed board changes only; polling an unchanged board remains silent. */
export function trophyWarsSoundEvents(before: TrophyWarsSoundState, after: TrophyWarsSoundState): SoundEvent[] {
  const events: SoundEvent[] = [];
  const previousNodes = new Map(before.pieces.map((piece) => [piece.id, piece.node_id]));
  const movedPieces = after.pieces.filter((piece) => previousNodes.has(piece.id) && previousNodes.get(piece.id) !== piece.node_id && piece.node_id);

  movedPieces.forEach((piece, index) => {
    events.push({
      id: `move:${after.turn_number}:${after.active_side}:${after.moves_used}:${piece.id}:${previousNodes.get(piece.id) ?? 'base'}:${piece.node_id}`,
      sound: 'trophy-move',
      delay: index * .12,
    });
  });

  const oldEvent = before.last_event;
  const currentEvent = after.last_event;
  const sameEvent = JSON.stringify(oldEvent) === JSON.stringify(currentEvent);
  const repeatedAttack = sameEvent
    && before.turn_number === after.turn_number
    && before.active_side === after.active_side
    && trophyWarsAttacksUsed(after) > trophyWarsAttacksUsed(before);
  if (currentEvent && (!sameEvent || repeatedAttack)) {
    const eventId = `${after.turn_number}:${after.active_side}:${after.moves_used}:${trophyWarsAttacksUsed(after)}:${JSON.stringify(currentEvent)}`;
    if (currentEvent.kind === 'powerup') {
      events.push({ id: `powerup:${eventId}`, sound: 'trophy-powerup' });
    } else if (currentEvent.kind === 'base_attack' || currentEvent.kind === 'trophy_attack' || currentEvent.kind === 'trophy_attacks_forest_bear') {
      if (currentEvent.attacker_outcome === 'explosion' || currentEvent.target_outcome === 'explosion') {
        events.push({ id: `explosion:${eventId}`, sound: 'trophy-explosion' });
      } else {
        const attackerSound = trophyOutcomeSound(currentEvent.attacker_outcome);
        if (attackerSound) events.push({ id: `attack:${eventId}`, sound: attackerSound });
        const targetSound = trophyOutcomeSound(currentEvent.target_outcome);
        if (targetSound) events.push({ id: `defense:${eventId}`, sound: targetSound, delay: .18 });
        if (currentEvent.target_knocked_out || currentEvent.attacker_knocked_out || currentEvent.grizzly_killed) {
          events.push({ id: `knockout:${eventId}`, sound: 'capture', delay: .32 });
        }
      }
    }
  }

  const previousBearEvents = new Set((before.forest_bear_events ?? []).map((event) => event.id));
  for (const event of after.forest_bear_events ?? []) {
    if (previousBearEvents.has(event.id)) continue;
    const sound = forestBearEventSound(event);
    if (sound) events.push({ id: `bear:${event.id}`, sound, delay: events.length ? .12 : 0 });
  }

  return events;
}

function forestBearEventSound(event: TrophyWarsForestBearEvent): GameSound | null {
  if (event.kind === 'forest_bear_spawn') return 'place';
  if (event.kind === 'forest_bear_move') return 'trophy-move';
  if (event.kind === 'forest_bear_attack') return trophyOutcomeSound(event.outcome);
  return null;
}
