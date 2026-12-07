import { complexRevealEffectFor, newlyRevealedComplexCards, type ComplexRevealEffectKind } from './reveal-effects';

type FieldCard = {
  instanceId: string;
  abilityId: string;
  revealed: boolean;
  lane: string | null;
  slot?: number | null;
  destroyed?: boolean;
  abilityActive?: boolean;
};
type Step = {
  kind: 'stage' | 'play' | 'move' | 'turn_end';
  board: readonly FieldCard[];
  lanes: readonly { id: string; factor: string }[];
  focus_card?: FieldCard | null;
  power_changes: readonly {
    instanceId: string;
    sources: readonly { sourceId: string; amount: number }[];
  }[];
};
export type ComplexBattleEffectCue = {
  instanceId: string;
  abilityId: string;
  kind: ComplexRevealEffectKind;
};

/** Only use projected, visible evidence. Never evaluate speculative turns or hidden abilities. */
export function complexBattleEffectCues(previous: readonly FieldCard[], step: Step): ComplexBattleEffectCue[] {
  if (step.kind === 'stage') return [];
  const blockedLanes = new Set(step.lanes.filter(lane => lane.factor === 'no_abilities').map(lane => lane.id));
  const visible = (card: FieldCard) => card.revealed && !card.destroyed && card.lane !== null;
  const active = (card: FieldCard) => visible(card) && card.abilityActive !== false && !blockedLanes.has(card.lane!);
  const current = new Map(step.board.filter(visible).map(card => [card.instanceId, card]));
  const cues = new Map<string, ComplexBattleEffectCue>();
  const add = (card: FieldCard, abilityId = card.abilityId) => {
    const kind = complexRevealEffectFor(abilityId);
    if (kind && current.has(card.instanceId) && !cues.has(card.instanceId)) {
      cues.set(card.instanceId, { instanceId: card.instanceId, abilityId, kind });
    }
  };

  for (const card of newlyRevealedComplexCards(previous, step.board)) {
    if (active(card)) add(card);
  }
  if (step.kind === 'move' && step.focus_card && active(step.focus_card)) add(step.focus_card);

  // Projected power-change sources are real resolved activations, not predicted modifiers.
  // Show an impact on the recipient and, when unambiguous, its visible source.
  const knownSources = [...previous, ...step.board].filter(active);
  for (const change of step.power_changes) {
    const target = current.get(change.instanceId);
    if (!target) continue;
    for (const source of change.sources) {
      if (!source.amount || !complexRevealEffectFor(source.sourceId)) continue;
      if (!knownSources.some(card => card.abilityId === source.sourceId)) continue;
      add(target, source.sourceId);
      const emitters = step.board.filter(card => active(card) && card.abilityId === source.sourceId);
      if (emitters.length === 1) add(emitters[0], source.sourceId);
    }
  }

  // Movement without a Power change is still visible feedback for self-moving abilities.
  const selfMovers = new Set(['traveler', 'migratory', 'escape_artist', 'pronking', 'pursuit', 'soar']);
  for (const card of step.board) {
    const before = previous.find(item => item.instanceId === card.instanceId);
    if (before && active(card) && selfMovers.has(card.abilityId)
      && before.lane !== null && (before.lane !== card.lane || before.slot !== card.slot)) add(card);
  }
  return [...cues.values()];
}
