import type { ExplorationTier } from '@/lib/care-db';

const TIERS: Array<{ value: ExplorationTier; unlock: number; label: string; duration: string }> = [
  { value: 'short', unlock: 1, label: 'Short', duration: '1–10 minutes' },
  { value: 'long', unlock: 10, label: 'Long', duration: '10–30 minutes' },
  { value: 'deep', unlock: 30, label: 'Deep', duration: '30–60 minutes' },
  { value: 'level_40', unlock: 40, label: 'Level 40', duration: '60–120 minutes' },
  { value: 'level_50', unlock: 50, label: 'Level 50', duration: '120–180 minutes' },
  { value: 'level_60', unlock: 60, label: 'Level 60', duration: '180–240 minutes' },
  { value: 'level_70', unlock: 70, label: 'Level 70', duration: '240–300 minutes' },
  { value: 'level_80', unlock: 80, label: 'Level 80', duration: '300–360 minutes' },
  { value: 'level_90', unlock: 90, label: 'Level 90', duration: '360–420 minutes' },
  { value: 'level_100', unlock: 100, label: 'Level 100', duration: '420–480 minutes' },
];

export function availableExplorationTier(level: number, tier?: ExplorationTier): ExplorationTier {
  return tier && TIERS.some(option => option.value === tier && level >= option.unlock) ? tier : 'short';
}

export function explorationTierLabel(tier?: ExplorationTier): string {
  return TIERS.find(option => option.value === tier)?.label ?? 'Exploration';
}

export function nextExplorationUnlock(level: number): string {
  const next = TIERS.find(option => option.unlock > level);
  return next ? `Reach pet level ${next.unlock} to unlock ${next.duration} trips`
    : 'All exploration lengths unlocked · maximum trips are 420–480 minutes';
}

export function CareExplorationChoice({ level, value, onChange, disabled, id }: {
  level: number; value?: ExplorationTier; onChange: (tier: ExplorationTier) => void; disabled: boolean; id: string;
}) {
  return <label className="care-exploration-choice" htmlFor={id}>
    <span>Exploration length</span>
    <select id={id} className="input" value={availableExplorationTier(level, value)} disabled={disabled}
      data-testid={id} onChange={e => onChange(e.target.value as ExplorationTier)}>
      {TIERS.map(option => <option key={option.value} value={option.value} disabled={level < option.unlock}>
        {option.label} · {option.duration}{level < option.unlock ? ` · pet level ${option.unlock} required` : ''}
      </option>)}
    </select>
  </label>;
}
