export type PowerStatChange = { amount: number; sourceId: string; hoardMultiplier?: number };
export type PowerChangeSummary = {
  sourceId: string;
  direction: 'up' | 'down';
  amount: number;
  hoardMultiplier?: number;
};

export function summarizePowerChanges(changes: readonly PowerStatChange[] = []): PowerChangeSummary[] {
  const totals = new Map<string, PowerChangeSummary>();
  for (const change of changes) {
    if (!change.amount) continue;
    const direction = change.amount > 0 ? 'up' : 'down';
    const hoardMultiplier = change.hoardMultiplier ?? 1;
    const key = `${change.sourceId}:${direction}:${hoardMultiplier}`;
    const entry = totals.get(key) ?? {
      sourceId: change.sourceId,
      direction,
      amount: 0,
      ...(hoardMultiplier > 1 ? { hoardMultiplier } : {}),
    };
    entry.amount += change.amount;
    totals.set(key, entry);
  }
  return [...totals.values()].filter((entry) => entry.amount !== 0);
}

export type RunPowerUpgradeDisplayInput = {
  changes?: readonly PowerStatChange[] | null;
  basePower?: number | null;
  powerRolls?: readonly number[] | null;
  fusionBonus?: number | null;
  fixedPower?: number | null;
};

export type OpeningPowerStatsInput = RunPowerUpgradeDisplayInput & {
  currentPower: number;
  maximumRolledPower: number;
};

export function runPowerUpgradeAmount(input: RunPowerUpgradeDisplayInput | readonly PowerStatChange[] = []) {
  const card = Array.isArray(input) ? null : input as RunPowerUpgradeDisplayInput;
  const changes = Array.isArray(input) ? input : card?.changes ?? [];
  const recordedAmount = changes.reduce(
    (total, change) => total + (change.sourceId === 'run_power_upgrade' ? change.amount : 0),
    0,
  );
  if (recordedAmount || !card || card.fixedPower != null || card.basePower == null || !card.powerRolls?.length) {
    return recordedAmount;
  }

  // The opening deck keeps run upgrades in basePower even if a projected or
  // rerolled match snapshot omits their source entry from powerChanges.
  const rolledPower = card.powerRolls.reduce((total, roll) => total + roll, 0);
  return Math.max(0, card.basePower - rolledPower - (card.fusionBonus ?? 0));
}

export function openingPowerStatsLabel(card: OpeningPowerStatsInput) {
  const runUpgrade = runPowerUpgradeAmount(card);
  if (card.fixedPower != null) {
    return `Fixed Power ${card.fixedPower}${runUpgrade ? ` +${runUpgrade} Run` : ''} · Current ${card.currentPower}`;
  }

  const basePower = Math.max(0, (card.basePower ?? 0) - runUpgrade);
  const modifiers = [
    card.fusionBonus ? `+${card.fusionBonus} Fusion` : '',
    runUpgrade ? `+${runUpgrade}` : '',
  ].filter(Boolean).join(' ');
  return `Base Power ${basePower}${runUpgrade ? ` +${runUpgrade} Run` : ''} · Current ${card.currentPower} · Max ${card.maximumRolledPower}${modifiers ? ` ${modifiers}` : ''}`;
}
