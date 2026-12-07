import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronRight, Coins, Crown, Gem, Layers, RotateCw, Skull, Sparkles, X, Zap } from 'lucide-react';
import { cardImageUrl } from '@/lib/beast-db';
import { PlayerAvatar } from '@/components/player-avatar';
import { RogueliteItemVisual } from '@/components/roguelite-item-visual';
import { RogueCardArtPreview, type RogueliteEditorCard } from '@/components/roguelite-card-art-preview';
import { RewardCardPreview } from '@/components/reward-card-preview';
import { normalizeRarity } from '@/components/card-traits';
import { toRogueliteDraftCardRecord } from '@/lib/roguelite-draft-pack';
import { lockPageScroll } from '@/lib/page-scroll-lock';
import { RogueliteTreasureReward, type RogueliteTreasureRewardData } from '@/components/roguelite-treasure-reward';
import './roguelite-encounter-choices.css';

export type RogueEncounterRelic = { id: string; name: string; description: string };
export type RogueEncounter = {
  id: string;
  name: string;
  avatar_path: string;
  archetype: string;
  difficulty: string;
  boss: boolean;
  optional: boolean;
  rp_boost: number;
  bonus_coins?: number;
  relics: RogueEncounterRelic[];
  cursed_relics: RogueEncounterRelic[];
  pack_reward: null | { id: string; name: string; kind: string; visual_id: string };
  treasure_reward?: RogueliteTreasureRewardData | null;
  card_reward: RogueliteEditorCard | null;
  event: null | { id: string; title: string; description: string };
  fusion_count: number;
  power_bonus: number;
  mythic_count: number;
};
export type RogueEncounterSet = { run_id: string; level: number; choices: RogueEncounter[] };

function EncounterAvatar({ encounter }: { encounter: RogueEncounter }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    setUrl(null);
    if (!encounter.avatar_path) return () => { active = false; };
    void cardImageUrl(encounter.avatar_path.startsWith('shared:') ? encounter.avatar_path : `shared:${encounter.avatar_path}`)
      .then((value) => { if (active) setUrl(value ?? null); })
      .catch(() => { if (active) setUrl(null); });
    return () => { active = false; };
  }, [encounter.avatar_path]);
  return <PlayerAvatar name={encounter.name} imageUrl={url} size={58} decorative previewable={false} eagerImage />;
}

function label(value: string) {
  return value.replaceAll('_', ' ').replace(/\b\w/g, (l) => l.toUpperCase());
}

function EncounterCardReward({ encounterId, card, ownerId, disabled }: {
  encounterId: string; card: RogueliteEditorCard; ownerId: string; disabled: boolean;
}) {
  const specimen = useMemo(() => toRogueliteDraftCardRecord({
    ...card,
    power: card.fixed_power ?? card.power,
    category: 'Animal',
  }, ownerId), [card, ownerId]);
  const rarity = normalizeRarity(card.rarity);
  return <div className="rec-reward rec-reward-card" data-testid={`reward-card-${encounterId}`}>
    <RewardCardPreview
      item={specimen}
      className="rec-card-reward-trigger"
      testId={`button-preview-rogue-card-reward-${encounterId}`}
      disabled={disabled}
      showComplexAbilityFooter
    >
      <div className={`rec-card-reward-art rec-card-rarity-${rarity}${card.is_golden ? ' is-golden' : ''}${card.is_monochrome ? ' is-monochrome' : ''}`} aria-hidden="true">
        <RogueCardArtPreview card={card} />
        <b>{card.fixed_power ?? card.power}</b>
      </div>
    </RewardCardPreview>
    <div className="rec-card-reward-copy">
      <small>{card.fixed_power != null ? `Modified · fixed at ${card.fixed_power} Power` : 'Unowned card on win'}</small>
      <strong>{card.name}</strong>
      <em>{label(card.rarity)} · {card.elements.map(label).join(' / ')}</em>
      {card.complex_ability_id && <em>{label(card.complex_ability_id)}</em>}
    </div>
  </div>;
}

const difficultyLevels: Record<string, number> = {
  gentle: 1,
  easy: 1,
  standard: 2,
  normal: 2,
  challenging: 3,
  hard: 4,
  elite: 5,
  boss: 5,
  brutal: 5,
  extreme: 5,
  deadly: 5,
};

function EncounterRow({ encounter, ownerId, index, disabled, choosing, selected, onSelect }: {
  encounter: RogueEncounter; ownerId: string; index: number; disabled: boolean; choosing: boolean;
  selected: boolean; onSelect: () => void;
}) {
  const difficulty = encounter.difficulty.toLowerCase();
  const difficultyLevel = encounter.boss ? 5 : (difficultyLevels[difficulty] ?? 0);
  return <article
    className={`rec-row${encounter.boss ? ' is-boss' : ''}${choosing ? ' is-choosing' : ''}${selected ? ' is-selected' : ''}`}
    style={{ animationDelay: `${index * 70}ms` }}
    aria-busy={choosing || undefined}
    data-testid={`card-rogue-encounter-${encounter.id}`}
  >
    <span className="rec-head">
      <span className="rec-avatar"><EncounterAvatar encounter={encounter} /></span>
      <span className="rec-ident">
        <span className="rec-tags">
          {encounter.boss && <span className="rec-tag is-boss"><Crown size={10} />{encounter.optional ? 'Optional Boss' : 'Boss'}</span>}
          <span className={`rec-tag is-diff diff-${difficulty}`}>{label(encounter.difficulty)}</span>
          <span
            className="rec-difficulty-meter"
            data-level={difficultyLevel || 'unknown'}
            role="img"
            aria-label={difficultyLevel ? `Difficulty ${label(encounter.difficulty)}, ${difficultyLevel} of 5` : `Difficulty ${label(encounter.difficulty)}, rating unavailable`}
            title={difficultyLevel ? `Bot difficulty: ${difficultyLevel} of 5` : `Difficulty: ${label(encounter.difficulty)}`}
          >
            {Array.from({ length: 5 }, (_, bar) => <i key={bar} className={bar < difficultyLevel ? 'is-filled' : undefined} />)}
          </span>
        </span>
        <strong data-testid={`text-rogue-encounter-name-${encounter.id}`}>{encounter.name}</strong>
        <small>{label(encounter.archetype)}</small>
      </span>
      {encounter.rp_boost > 0 && <span className="rec-rp" data-testid={`text-rogue-encounter-rp-${encounter.id}`}>
        <b>+{encounter.rp_boost}</b><em>RP bonus on win</em>
      </span>}
    </span>

    <span className="rec-strength" aria-label="Opponent deck strength">
      <span title="Fused cards in deck"><Layers size={11} />{encounter.fusion_count} fusion{encounter.fusion_count === 1 ? '' : 's'}</span>
      <span title="Mythical cards in deck"><Gem size={11} />{encounter.mythic_count} mythic{encounter.mythic_count === 1 ? '' : 's'}</span>
      <span title={encounter.boss ? 'Total bonus Power distributed across the Boss deck' : 'Each card receives a random upgrade from +1 up to this amount'}><Zap size={11} />{encounter.boss ? '+' : 'Up to +'}{encounter.power_bonus} Power{encounter.boss ? ' total' : '/card'}</span>
    </span>

    {encounter.pack_reward && <span className="rec-reward rec-reward-pack" data-testid={`reward-pack-${encounter.id}`}>
      <RogueliteItemVisual id={encounter.pack_reward.id} visualId={encounter.pack_reward.visual_id} name={encounter.pack_reward.name} kind="shop" compact />
      <span><small>Guaranteed on win</small><strong>{encounter.pack_reward.name}</strong></span>
    </span>}
    {encounter.treasure_reward && <span className="rec-reward rec-reward-treasure" data-testid={`reward-treasure-${encounter.id}`}>
      <RogueliteTreasureReward reward={encounter.treasure_reward} compact testId={`treasure-reward-preview-${encounter.id}`} />
      <span><small>Guaranteed bonus on win</small><strong>{encounter.treasure_reward.name}</strong></span>
    </span>}
    {(encounter.bonus_coins ?? 0) > 0 && <span className="rec-reward rec-reward-coins" data-testid={`reward-coins-${encounter.id}`}>
      <span className="rec-coin-mark"><Coins size={15} /></span>
      <span><small>Bonus coins on win</small><strong>+{encounter.bonus_coins} coins</strong></span>
    </span>}
    {encounter.card_reward && <EncounterCardReward encounterId={encounter.id} card={encounter.card_reward} ownerId={ownerId} disabled={disabled} />}
    {encounter.event && <span className="rec-reward rec-reward-event" data-testid={`reward-event-${encounter.id}`}>
      <span className="rec-event-mark"><Sparkles size={14} /></span>
      <span><small>Event on win</small><strong>{encounter.event.title}</strong><em>{encounter.event.description}</em></span>
    </span>}

    {(encounter.relics.length > 0 || encounter.cursed_relics.length > 0) && <span className="rec-relics">
      {encounter.relics.length > 0 && <span className="rec-relics-label">Opponent relics · active for them, not a reward</span>}
      {encounter.relics.map((relic) => <span key={`r-${relic.id}`} className="rec-relic">
        <RogueliteItemVisual id={relic.id} name={relic.name} kind="relic" compact />
        <span><strong>{relic.name}</strong><em>{relic.description}</em></span>
      </span>)}
      {encounter.cursed_relics.length > 0 && <span className="rec-relics-label is-cursed">Boss curses · effects for this battle</span>}
      {encounter.cursed_relics.map((relic) => <span key={`c-${relic.id}`} className="rec-relic is-cursed">
        <RogueliteItemVisual id={relic.id} name={relic.name} kind="relic" cursed compact />
        <span><strong><Skull size={10} /> {relic.name}</strong><em>{relic.description}</em></span>
      </span>)}
    </span>}

    {selected ? <span className="rec-selected-label"><Check size={13} /> Selected opponent</span> : <button
        type="button"
        className="rec-cta rec-select-button"
        disabled={disabled}
        onClick={onSelect}
        aria-pressed={false}
        data-testid={`button-select-rogue-encounter-${encounter.id}`}
      >
        Select opponent<ChevronRight size={14} />
      </button>}
  </article>;
}

export function RogueliteEncounterChoices({ open, level, encounters, loading, error, choosingId, ownerId, onChoose, onRetry, onClose }: {
  open: boolean;
  level: number | null;
  encounters: RogueEncounter[];
  loading: boolean;
  error: string;
  choosingId: string | null;
  ownerId: string;
  onChoose: (encounter: RogueEncounter) => void;
  onRetry: () => void;
  onClose: () => void;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const busy = Boolean(choosingId);
  const busyRef = useRef(busy);
  busyRef.current = busy;
  const selectedEncounter = encounters.find((encounter) => encounter.id === selectedId) ?? null;
  useEffect(() => { setSelectedId(null); }, [level, open]);
  useEffect(() => {
    if (!open) return;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const release = lockPageScroll();
    const frame = window.requestAnimationFrame(() => closeRef.current?.focus());
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busyRef.current) { event.preventDefault(); onCloseRef.current(); }
      if (event.key === 'Tab') {
        const controls = dialogRef.current?.querySelectorAll<HTMLElement>('button:not(:disabled),[href],[tabindex="0"]');
        if (!controls?.length) { event.preventDefault(); return; }
        const first = controls[0];
        const last = controls[controls.length - 1];
        if (event.shiftKey && (document.activeElement === first || !dialogRef.current?.contains(document.activeElement))) {
          event.preventDefault(); last.focus();
        } else if (!event.shiftKey && (document.activeElement === last || !dialogRef.current?.contains(document.activeElement))) {
          event.preventDefault(); first.focus();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => { window.cancelAnimationFrame(frame); release(); window.removeEventListener('keydown', onKey); previousFocus?.focus(); };
  }, [open]);
  if (!open) return null;
  const single = encounters.length === 1;
  return createPortal(<div className="rec-backdrop" onClick={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
    <section ref={dialogRef} className="rec-dialog" role="dialog" aria-modal="true" aria-labelledby="rec-title" data-testid="dialog-rogue-encounters">
      <header className="rec-header">
        <div>
          <span className="rogue-kicker">Floor {level ?? '—'} · Choose your opponent</span>
          <h2 id="rec-title">{single && encounters[0]?.boss ? 'The Boss awaits' : 'Pick a fight'}</h2>
          <p>Select an opponent, then confirm before the battle starts. Rewards are paid only on victory.</p>
        </div>
        <button ref={closeRef} type="button" className="rogue-upgrade-confirm-close" onClick={onClose} disabled={busy} aria-label="Back to shop" data-testid="button-rogue-encounters-close"><X size={16} /></button>
      </header>
      <div className="rec-body">
        {loading && encounters.length === 0
          ? <div className="rec-skeletons" aria-label="Loading opponents">{[0, 1, 2].map((i) => <span key={i} className="rogue-skeleton rec-skeleton" />)}</div>
          : error && encounters.length === 0
            ? <div className="rogue-error" role="alert" data-testid="status-rogue-encounters-error">
                <strong>Opponents could not be loaded</strong>
                <p>{error}</p>
                <button type="button" className="rogue-btn small" onClick={onRetry} data-testid="button-rogue-encounters-retry"><RotateCw />Try again</button>
              </div>
            : encounters.length === 0
              ? <div className="rogue-empty-inline">No opponents are available on this floor right now.<button type="button" className="rogue-btn small secondary" onClick={onRetry}><RotateCw />Reload</button></div>
              : <div className="rec-list">
                  {encounters.map((encounter, index) => <EncounterRow
                    key={encounter.id}
                    encounter={encounter}
                    ownerId={ownerId}
                    index={index}
                    disabled={busy}
                    choosing={choosingId === encounter.id}
                    selected={selectedId === encounter.id}
                    onSelect={() => setSelectedId(encounter.id)}
                  />)}
                </div>}
        {error && encounters.length > 0 && <p className="rogue-feedback is-error" role="alert" data-testid="status-rogue-encounter-choose-error">{error}</p>}
      </div>
      <footer className="rec-footer">
        <button type="button" className="rogue-btn secondary small" onClick={onClose} disabled={busy} data-testid="button-rogue-encounters-back">Back to shop</button>
        {selectedEncounter && <div className="rec-confirm-choice">
          <span><small>Selected opponent</small><strong>{selectedEncounter.name}</strong></span>
          <button
            type="button"
            className="rogue-btn small rec-sticky-confirm"
            onClick={() => onChoose(selectedEncounter)}
            disabled={busy}
            data-testid="button-rogue-encounter-confirm"
          >
            {choosingId === selectedEncounter.id ? 'Preparing…' : 'Confirm fight'}<ChevronRight size={14} />
          </button>
        </div>}
      </footer>
    </section>
  </div>, document.body);
}
