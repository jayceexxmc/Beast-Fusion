import type { ComplexCard, ComplexGameState, ComplexLaneId, ComplexPowerChange } from "./complex-mode-engine";

type CardRef = Pick<ComplexCard, "instanceId" | "ownerId" | "name" | "abilityId" | "revealed" | "basePower" | "currentPower" | "lane" | "slot" | "concealedAfterMatch" | "powerRolls" | "fusionBonus" | "fixedPower"> & {
  runPowerUpgrade?: number;
};
type PowerRecord = { card: CardRef; before: number; after: number; sources: ComplexPowerChange[] };
type LocationRecord = { card: CardRef; action: string; from: string; to: string };
type HistoryEntry = {
  kind: string;
  actor: string | null;
  focus?: CardRef;
  events: string[];
  powers: PowerRecord[];
  locations: LocationRecord[];
  scores?: Record<string, Record<string, number>>;
  hiddenLanes?: ComplexLaneId[];
  scoreCards?: CardRef[];
  counts?: Record<string, { hand: number; remaining: number }>;
  factors?: Record<string, string>;
};
export type ComplexTurnHistory = { turn: number; firstRevealPlayerId: string | null; entries: HistoryEntry[] };
export type ComplexMatchLogGroup = { turn: number; title: string; entries: { id: string; text: string; details: string[] }[] };

const cardRef = (card: ComplexCard): CardRef => ({
  instanceId: card.instanceId, ownerId: card.ownerId, name: card.name, abilityId: card.abilityId,
  revealed: card.revealed, basePower: card.basePower, currentPower: card.currentPower,
  lane: card.lane, slot: card.slot, concealedAfterMatch: card.concealedAfterMatch,
  powerRolls: card.powerRolls ? [...card.powerRolls] : undefined, fusionBonus: card.fusionBonus,
  fixedPower: card.fixedPower,
  runPowerUpgrade: card.powerChanges?.filter(change => change.sourceId === "run_power_upgrade")
    .reduce((total, change) => total + change.amount, 0) ?? 0,
});
const allCards = (state: ComplexGameState) => [...state.board, ...state.destroyed, ...state.players.flatMap(player => player.deck)];
const indexCards = (cards: ComplexCard[]) => {
  const result = new Map<string, ComplexCard>();
  for (const card of cards) if (!result.has(card.instanceId)) result.set(card.instanceId, card);
  return result;
};
const location = (card: Pick<ComplexCard, "lane" | "slot">) =>
  card.lane === null ? "hand" : `${label(card.lane)} lane`;
const signed = (value: number) => `${value >= 0 ? "+" : ""}${value}`;
function label(value: string) {
  if (/[0-9a-f]{8}-[0-9a-f]{4}/i.test(value)) return "Card effect";
  if (value === "equalizer") return "Splitter";
  if (value === "ambusher") return "Bulker";
  return value.replaceAll("_", " ").replace(/\b[a-z]/g, char => char.toUpperCase());
}

/** Persist compact records, not copies of every hand/deck/board on every frame. */
export function recordComplexTurnHistory(before: ComplexGameState, after: ComplexGameState, firstRevealPlayerId: string) {
  const history: ComplexTurnHistory[] = [...(after.matchHistory ?? before.matchHistory ?? [])];
  if (!history.length && before.events.length) {
    history.push({ turn: 0, firstRevealPlayerId: null, entries: [{
      kind: before.turn === 1 ? "setup" : "legacy", actor: null,
      events: [...before.events], powers: [], locations: [],
      factors: Object.fromEntries(before.lanes.map(lane => [lane.id, lane.factor])),
    }] });
  }
  let previous = indexCards(allCards(before));
  const entries: HistoryEntry[] = [];
  for (const step of after.resolutionSteps ?? []) {
    const current = indexCards([...step.board, ...step.cards]);
    const powers: PowerRecord[] = [];
    const locations: LocationRecord[] = [];
    for (const card of current.values()) {
      const old = previous.get(card.instanceId);
      const delta = step.powerChanges.find(change => change.instanceId === card.instanceId);
      const addedSources = card.powerChanges?.slice(old?.powerChanges?.length ?? 0) ?? [];
      if (delta || addedSources.length) {
        powers.push({
          card: cardRef(card),
          before: delta?.beforePower ?? (old?.currentPower ?? card.currentPower),
          after: delta?.afterPower ?? card.currentPower,
          sources: (delta?.sources ?? addedSources).map(source => ({ ...source })),
        });
      }
      if (old && old.ownerId !== card.ownerId) {
        locations.push({ card: cardRef(card), action: "changed sides", from: location(old), to: location(card) });
      } else if (old && !old.destroyed && card.destroyed) {
        locations.push({ card: cardRef(card), action: "was destroyed", from: location(old), to: "" });
      } else if (old?.destroyed && !card.destroyed && card.lane !== null) {
        locations.push({ card: cardRef(card), action: "was revived", from: "", to: location(card) });
      } else if (old?.lane && !card.destroyed && (old.lane !== card.lane || old.slot !== card.slot)) {
        locations.push({ card: cardRef(card), action: card.lane ? "moved" : "returned", from: location(old), to: location(card) });
      } else if (!old && !card.destroyed && card.lane !== null) {
        locations.push({ card: cardRef(card), action: "was created", from: "", to: location(card) });
      }
    }
    const focus = step.cardInstanceId ? current.get(step.cardInstanceId) : undefined;
    entries.push({
      kind: step.kind, actor: step.actorUserId, focus: focus ? cardRef(focus) : undefined,
      events: [...step.events], powers, locations,
      ...(step.kind === "turn_end" ? {
        factors: Object.fromEntries(step.lanes.map(lane => [lane.id, lane.factor])),
        scores: Object.fromEntries(after.players.map(player => [player.userId,
          Object.fromEntries(step.lanes.map(lane => [lane.id, lane.factor === "stampede"
            ? step.board.filter(card => !card.destroyed && !card.staged && card.ownerId === player.userId && card.lane === lane.id).length
            : step.laneTotals[player.userId]?.[lane.id] ?? 0])),
        ])),
        hiddenLanes: step.lanes.filter(lane => lane.factor === "hidden_lane").map(lane => lane.id),
        scoreCards: step.board.filter(card => !card.destroyed).map(cardRef),
        counts: Object.fromEntries(after.players.map(player => [player.userId, {
          hand: (step.hands[player.userId] ?? []).length, remaining: step.drawCounts[player.userId] ?? 0,
        }])),
      } : {}),
    });
    previous = current;
  }
  // Keep post-step draws/turn notices too, including records from older engines.
  const captured = entries.flatMap(entry => entry.events);
  const remaining = [...after.events.slice(before.events.length)];
  for (const event of captured) {
    const index = remaining.indexOf(event);
    if (index >= 0) remaining.splice(index, 1);
  }
  if (remaining.length) entries.push({ kind: "turn_notes", actor: null, events: remaining, powers: [], locations: [] });
  // A retry starting from the same persisted turn replaces, rather than appends.
  after.matchHistory = [...history.filter(group => group.turn !== before.turn), {
    turn: before.turn, firstRevealPlayerId, entries,
  }];
}

/** Add a post-resolution choice/effect to the turn that created it. */
export function appendComplexDeferredTurnEntry(
  before: ComplexGameState,
  after: ComplexGameState,
  turn: number,
  actor: string,
  events: string[],
) {
  const group = after.matchHistory?.find(entry => entry.turn === turn);
  if (!group) return;
  const previous = indexCards(allCards(before));
  const current = indexCards(allCards(after));
  const powers: PowerRecord[] = [];
  const locations: LocationRecord[] = [];
  for (const card of current.values()) {
    const old = previous.get(card.instanceId);
    const delta = card.currentPower - (old?.currentPower ?? card.currentPower);
    const addedSources = card.powerChanges?.slice(old?.powerChanges?.length ?? 0) ?? [];
    if (delta || addedSources.length) {
      powers.push({
        card: cardRef(card),
        before: old?.currentPower ?? card.currentPower,
        after: card.currentPower,
        sources: addedSources.map(source => ({ ...source })),
      });
    }
    if (old && old.ownerId !== card.ownerId) {
      locations.push({ card: cardRef(card), action: "changed sides", from: location(old), to: location(card) });
    } else if (old && !old.destroyed && card.destroyed) {
      locations.push({ card: cardRef(card), action: "was destroyed", from: location(old), to: "" });
    } else if (old?.destroyed && !card.destroyed && card.lane !== null) {
      locations.push({ card: cardRef(card), action: "was revived", from: "", to: location(card) });
    } else if (old?.lane && !card.destroyed && (old.lane !== card.lane || old.slot !== card.slot)) {
      locations.push({ card: cardRef(card), action: card.lane ? "moved" : "returned", from: location(old), to: location(card) });
    } else if (!old && !card.destroyed && card.lane !== null) {
      locations.push({ card: cardRef(card), action: "was created", from: "", to: location(card) });
    }
  }
  group.entries.push({ kind: "catalyst", actor, events: [...events], powers, locations });
}

/** Only safe display strings cross the online projection boundary. */
export function projectComplexMatchLog(state: ComplexGameState, userId: string): ComplexMatchLogGroup[] {
  const current = indexCards(allCards(state));
  const history = state.matchHistory ?? [];
  const refs = history.flatMap(group => group.entries.flatMap(entry => [
    ...(entry.focus ? [entry.focus] : []), ...entry.powers.map(power => power.card),
    ...entry.locations.map(change => change.card), ...(entry.scoreCards ?? []),
  ]));
  const everRevealed = new Set(refs.filter(card => card.revealed && !card.concealedAfterMatch).map(card => card.instanceId));
  const visible = (ref: CardRef) => {
    if (ref.ownerId === userId) return true;
    const now = current.get(ref.instanceId);
    if (now?.concealedAfterMatch || ref.concealedAfterMatch) return false;
    return Boolean(now?.revealed || ref.revealed || everRevealed.has(ref.instanceId));
  };
  // Never vary masking by matching a string against secret hand/deck names or
  // abilities: that would let an attacker probe which unseen cards are held.
  const opaqueBoard = [...state.board, ...state.destroyed].some(card => card.ownerId !== userId && (
    !visible(card) || card.status === "mirage"
      || (card.abilityId === "kamoflauge" && !card.kamoflaugeRevealed)
  ));
  const hasUnseenCards = [...current.values()].some(card => card.ownerId !== userId && !visible(card));
  const side = (owner: string) => owner === userId ? "Your" : "Opponent’s";
  const actor = (owner: string) => owner === userId ? "You" : "Opponent";
  const isDisguised = (ref: CardRef) => ref.ownerId !== userId && current.get(ref.instanceId)?.status === "mirage";
  const cardName = (ref: CardRef) => {
    if (!visible(ref)) return "Hidden card";
    const now = current.get(ref.instanceId);
    return now?.status === "mirage" && now.ownerId !== userId ? now.disguise?.name ?? "Hidden card" : ref.name;
  };
  const name = (ref: CardRef) => `${side(ref.ownerId)} ${cardName(ref)}`;
  const basePowerReason = (card: CardRef) => {
    const origin = card.fixedPower !== undefined
      ? card.fixedPower
      : card.powerRolls?.length ? card.powerRolls.reduce((total, value) => total + value, 0) : null;
    if (origin === null) return `Base ${card.basePower}`;
    const parts = [`${origin} ${card.fixedPower !== undefined ? "fixed" : "rolled"}`];
    const fusionBonus = card.fusionBonus ?? 0;
    if (fusionBonus) parts.push(`${signed(fusionBonus)} Fusion bonus`);
    const runPowerUpgrade = card.runPowerUpgrade ?? 0;
    if (runPowerUpgrade) parts.push(`${signed(runPowerUpgrade)} Rogue Run upgrades`);
    const otherBasePower = card.basePower - origin - fusionBonus - runPowerUpgrade;
    if (otherBasePower) parts.push(`${signed(otherBasePower)} other base Power`);
    return `Base ${card.basePower} (${parts.join(" ")})`;
  };
  const groups = history.length ? history : [{
    turn: 0, firstRevealPlayerId: null,
    entries: [{ kind: state.turn > 1 ? "legacy" : "setup", actor: null, events: state.events, powers: [], locations: [] }] satisfies HistoryEntry[],
  }];
  const result = groups.map(group => {
    const rows: ComplexMatchLogGroup["entries"] = [];
    for (const [index, entry] of group.entries.entries()) {
      if (entry.kind === "stage") continue;
      const details: string[] = [];
      const entryRefs = [...(entry.focus ? [entry.focus] : []), ...entry.powers.map(power => power.card), ...entry.locations.map(change => change.card)];
      const opaque = opaqueBoard || entryRefs.some(ref => !visible(ref));
      const sourceLabel = (source: string) =>
        opaque && !state.lanes.some(lane => lane.factor === source) ? "Hidden effect" : label(source);
      const safeEvent = (event: string) => {
        if (opaque || (group.turn === 0 && hasUnseenCards)) {
          return "Effect details are withheld while enemy information remains hidden.";
        }
        return state.players.reduce((text, player) =>
          text.replaceAll(player.userId, actor(player.userId)), event)
          .replaceAll("Player 1", actor(state.players[0]!.userId))
          .replaceAll("Player 2", actor(state.players[1]!.userId));
      };
      const factors = entry.factors ?? (entry.kind === "setup" ? Object.fromEntries(state.lanes.map(lane => [lane.id, lane.factor])) : undefined);
      if (factors) details.push(`Lanes · ${Object.entries(factors).map(([lane, factor]) => `${label(lane)}: ${label(factor)}`).join(" · ")}`);
      for (const power of entry.powers) {
        if (!visible(power.card) || isDisguised(power.card)) continue;
        if (entry.focus?.instanceId === power.card.instanceId) continue;
        const changes = power.sources.map(source => `${signed(source.amount)} ${sourceLabel(source.sourceId)}`);
        const delta = power.after - power.before;
        const sourceSummary = changes.length ? changes.join(", ") : `${signed(delta)} other effect`;
        details.push(`Effect · ${name(power.card)} ${power.before} → ${power.after} Power (${sourceSummary})`);
      }
      for (const change of entry.locations) {
        const action = change.action.replace(/^was /, "");
        const locationChange = change.from && change.to
          ? `${change.from} → ${change.to}`
          : change.from || change.to;
        details.push(`Effect · ${name(change.card)} ${action}${locationChange ? ` · ${locationChange}` : ""}`);
      }
      const genericEvent = (event: string) =>
        / was played to (left|middle|right)\.?$/i.test(event)
        || /^An unrevealed card was played to (left|middle|right)\.?$/i.test(event)
        || /^Turn \d+ ended\.?$/i.test(event)
        || /^Match started\. Lane factors:/i.test(event)
        || /^Player [12] drew \d+ card\(s\)\.?$/i.test(event);
      for (const event of new Set(entry.events.filter(event => !genericEvent(event)).map(safeEvent))) {
        details.push(`Effect · ${event}`);
      }
      if (entry.scores) {
        const opponentId = state.players.find(player => player.userId !== userId)!.userId;
        const laneScores = state.lanes.map(lane => {
          const hide = (entry.hiddenLanes?.includes(lane.id) && state.phase !== "complete")
            || entry.scoreCards?.some(card => card.lane === lane.id && !visible(card));
          return hide ? `${label(lane.id)} Hidden`
            : `${label(lane.id)} ${entry.scores![userId]?.[lane.id] ?? 0}–${entry.scores![opponentId]?.[lane.id] ?? 0}`;
        });
        details.push(`Lanes · ${laneScores.join(" · ")}`);
      }
      let text = entry.kind === "turn_end" ? "Turn ended"
        : entry.kind === "turn_notes" ? "Turn notes"
        : entry.kind === "legacy" ? "Earlier events"
        : entry.kind === "setup" ? "Match started"
        : entry.kind === "catalyst" ? "Catalyst resolved"
        : "Battle effects";
      if (entry.focus) {
        const isVisible = visible(entry.focus);
        const disguised = isDisguised(entry.focus);
        const action = entry.kind === "move" ? "moved" : entry.kind === "catalyst" ? "triggered" : "played";
        const focusPowerRecord = entry.powers.find(item => item.card.instanceId === entry.focus!.instanceId);
        const focusPower = focusPowerRecord?.after ?? entry.focus.currentPower;
        text = `${actor(entry.focus.ownerId)} ${action} ${cardName(entry.focus)}${entry.focus.lane ? ` · ${location(entry.focus)}` : ""}${isVisible && !disguised ? ` · ${focusPower} Power` : ""}`;
        if (isVisible && !disguised) {
          const changes = focusPowerRecord?.sources.map(source => `${signed(source.amount)} ${sourceLabel(source.sourceId)}`) ?? [];
          const delta = focusPowerRecord ? focusPowerRecord.after - focusPowerRecord.before : 0;
          const sourceSummary = changes.length ? changes.join(", ") : delta ? `${signed(delta)} other effect` : "";
          details.unshift(`Power · ${focusPower} · ${basePowerReason(entry.focus)}${sourceSummary ? ` · ${sourceSummary}` : ""}`);
          const actual = current.get(entry.focus.instanceId);
          if (actual?.status !== "mirage" && !(actual?.abilityId === "kamoflauge" && actual.ownerId !== userId && !actual.kamoflaugeRevealed)) {
            if (entry.focus.abilityId !== "none") details.unshift(`Ability · ${label(entry.focus.abilityId)}`);
          }
        }
      }
      rows.push({ id: `turn-${group.turn}-${index}`, text, details });
    }
    return {
      turn: group.turn,
      title: group.turn === 0
        ? group.entries.some(entry => entry.kind === "legacy") ? "Earlier match events" : "Match setup"
        : group.firstRevealPlayerId ? `${group.firstRevealPlayerId === userId ? "You" : "Opponent"} revealed first` : "",
      entries: rows,
    };
  });
  if (state.phase === "complete" && result.length) {
    result.at(-1)!.entries.push({
      id: `turn-${state.turn}-result`,
      text: state.winnerUserId === null ? "Match ended in a draw." : state.winnerUserId === userId ? "You won the match." : "Opponent won the match.",
      details: [],
    });
  }
  return result;
}
