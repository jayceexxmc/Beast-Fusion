import { Link } from 'wouter';
import { useState, type ReactNode } from 'react';
import { Egg, Sparkles } from 'lucide-react';
import type { CareAction, CareState } from '@/lib/care-db';
import { RARITIES, RARITY_LABEL } from '@/components/card-traits';
import { CarePossibleRewards } from './care-possible-rewards';
import { CareActivityPet } from './care-activity-pet';
import { CareRewardBonus } from './care-reward-bonus';

export function CareActivities({ state, activeNickname, busy, serverNow, act, reward, includeCleaning = true, includeBreeding = true, playpenPresentation = false }: {
  state: CareState; activeNickname?: string | null; busy: boolean; serverNow: number;
  act: (action: CareAction, payload?: Record<string, unknown>) => Promise<void>;
  reward: (location: 'clean' | 'breed') => ReactNode;
  includeCleaning?: boolean; includeBreeding?: boolean; playpenPresentation?: boolean;
}) {
  const odds = state.activity_odds;
  if (!odds) return <div className="notice error">Care activity settings are unavailable. Refresh the page to try again.</div>;
  const { breeding: rules } = odds;
  const b = state.breeding;
  const goldenCards = state.golden_cards ?? [];
  const [goldenCardId, setGoldenCardId] = useState('');
  const [goldenFood, setGoldenFood] = useState(10);
  const cleanLeft = state.next_clean_at ? Math.max(0, new Date(state.next_clean_at).getTime() - serverNow) : 0;
  const breedLeft = b?.ends_at ? Math.max(0, new Date(b.ends_at).getTime() - serverNow) : 0;
  const canBreed = state.active?.category === 'Animal';
  const activeExploring = !!state.exploration;
  const rarityCosts = RARITIES.filter(r => (rules.rarity_food_bonus?.[r] ?? 0) > 0)
    .map(r => `${RARITY_LABEL[r]} +${rules.rarity_food_bonus![r]} food`).join(' · ');
  const goldenBreedingContent = <>
    <p>Breed any Golden Animal or Fusion for coins. The Golden card stays in your collection and can be bred again. Each breeding takes {rules.hours} hours.</p>
    <p className="row-sub">Choose 1–100 food: 1–10 guarantees 1,000 coins; each 10-food milestone guarantees another 1,000, with the chance of the next tier rising by 10% per food between milestones.</p>
    {goldenCards.length ? <>
      <label className="golden-breed-field">Golden card
        <select className="select" value={goldenCardId || goldenCards[0].id} onChange={event => setGoldenCardId(event.target.value)} data-testid="select-golden-breed-card">
          {goldenCards.map(card => <option key={card.id} value={card.id}>{card.name} · {card.category} · ×{card.copies}</option>)}
        </select>
      </label>
      <label className="golden-breed-field">Food to spend
        <input className="input" type="number" min={1} max={100} step={1} value={goldenFood} onChange={event => setGoldenFood(Math.max(1, Math.min(100, Number(event.target.value) || 1)))} data-testid="input-golden-breed-food" />
      </label>
      <button className="btn care-activity-button" disabled={busy || state.food < goldenFood} onClick={() => void act('prepare_golden_breed', { card_id: goldenCardId || goldenCards[0].id, food_required: goldenFood })} data-testid="button-prepare-golden-breed">
        <Egg size={18} />{state.food < goldenFood ? `Need ${goldenFood} food · you have ${state.food}` : 'Prepare Golden breeding'}
      </button>
    </> : <p className="row-sub">Golden cards you earn will appear here. Golden Fusions are eligible too.</p>}
  </>;
  return <div className="care-extra-activities">
    {includeCleaning && state.active && <section className="care-act a-cleaning care-wash-tub" data-testid="panel-cleaning">
      <div className="care-act-top"><Sparkles size={20} /><h3>Cleaning</h3><span className="care-act-mark" aria-hidden="true">Wash tub</span></div>
      <CareActivityPet card={state.active} nickname={activeNickname} />
      <p>{state.cleaning_cooldown_scope === 'pet' ? 'A fresh start, once an hour for each pet. Every pet has its own cleaning timer.' : 'A fresh start, once an hour.'} An exploring pet must return before it can be cleaned.</p>
      {state.activity_reward_bonus_percent != null && <CareRewardBonus level={state.progress?.level ?? 1} />}
      <CarePossibleRewards rewards={['Account XP', 'Pet XP', 'Coins', 'Fusion Cells']} />
      <p className="row-sub">Cleaning XP carries over level thresholds; claim ready levels whenever you choose. {state.cleaning_cooldown_scope === 'pet' ? 'Switching pets or changing their slots does not reset their cleaning timers.' : 'The hourly limit applies across all your companions.'}</p>
      <button className="btn care-activity-button" disabled={busy || cleanLeft > 0 || activeExploring} onClick={() => void act('clean')} data-testid="button-clean">
        <Sparkles size={18} />{activeExploring ? 'Out exploring' : cleanLeft > 0 ? `Ready in ${remaining(cleanLeft)}` : 'Clean companion'}
      </button>
      {reward('clean')}
    </section>}
    {includeBreeding && (state.active || b || goldenCards.length) && <section className={`care-act a-breeding${playpenPresentation ? ' playpen-breeding-compact' : ''}`} data-testid="panel-breeding">
      <div className="care-act-top"><Egg size={20} /><h3>Breeding</h3><span className="care-act-mark" aria-hidden="true">Nest</span></div>
      {playpenPresentation && b?.started_at && breedLeft > 0
        ? <div className="playpen-breed-pet-wrap">
            <CareActivityPet card={state.active} nickname={activeNickname} />
            <span className="playpen-breed-heart playpen-breed-heart-one" aria-hidden="true">♥</span>
            <span className="playpen-breed-heart playpen-breed-heart-two" aria-hidden="true">♥</span>
            <span className="playpen-breed-heart playpen-breed-heart-three" aria-hidden="true">♥</span>
          </div>
        : <CareActivityPet card={state.active} nickname={activeNickname} />}
      {playpenPresentation
        ? <p className="playpen-breed-quick-rule">{rules.hours} hours per task · food costs are shown before starting.</p>
        : <p>{rules.hours} hours, including time offline. Legendary companions require {rules.legendary_food_required ?? 100} food and return {rules.legendary_duplicate_min ?? 1}–{rules.legendary_duplicate_max ?? 4} duplicates of that same Legendary card. Mythic companions require {rules.mythic_food_required ?? 500} food and return {rules.mythic_duplicate_min ?? 1}–{rules.mythic_duplicate_max ?? 4} duplicates of that same Mythic card. Standalone variant cards require 500 food and return 1–4 duplicates of that same variant.</p>}
      <CarePossibleRewards rewards={['Creature card', 'Duplicate creature cards', 'Variant Tokens']} />
      {playpenPresentation
        ? <details className="playpen-breeding-help">
            <summary>Rules and food costs</summary>
            <p>{rules.hours} hours, including time offline. Legendary companions require {rules.legendary_food_required ?? 100} food and return {rules.legendary_duplicate_min ?? 1}–{rules.legendary_duplicate_max ?? 4} duplicates of that same Legendary card. Mythic companions require {rules.mythic_food_required ?? 500} food and return {rules.mythic_duplicate_min ?? 1}–{rules.mythic_duplicate_max ?? 4} duplicates of that same Mythic card. Standalone variant cards require 500 food and return 1–4 duplicates of that same variant.</p>
            <p className="row-sub">{rules.food_min}–{rules.food_max} base food required for non-Legendary, non-Mythic companions{rarityCosts ? ', plus the rarity cost below' : ''}. Legendary breeding has a fixed {rules.legendary_food_required ?? 100}-food cost; Mythic breeding has a fixed {rules.mythic_food_required ?? 500}-food cost. See the full quote before spending. One breeding task at a time; switching companions does not reset it.</p>
            {rarityCosts && <p className="row-sub" data-testid="text-breeding-rarity-costs">{rarityCosts}. Common and Uncommon have no extra food cost; Legendary and Mythic breeding use their fixed costs.</p>}
             <p className="row-sub">Each card copy awarded by breeding has the same finish chance as a crate pull: 1% Golden or 1% Monochrome, never both on one copy.</p>
          </details>
        : <>
            <p className="row-sub">{rules.food_min}–{rules.food_max} base food required for non-Legendary, non-Mythic companions{rarityCosts ? ', plus the rarity cost below' : ''}. Legendary breeding has a fixed {rules.legendary_food_required ?? 100}-food cost; Mythic breeding has a fixed {rules.mythic_food_required ?? 500}-food cost. See the full quote before spending. One breeding task at a time; switching companions does not reset it.</p>
            {rarityCosts && <p className="row-sub" data-testid="text-breeding-rarity-costs">{rarityCosts}. Common and Uncommon have no extra food cost; Legendary and Mythic breeding use their fixed costs.</p>}
          </>}
      {!b ? <>
        {state.active && <>
          {!canBreed && <p className="row-sub">Only Animal cards can use standard breeding. Fakimals and Fusions cannot be bred.</p>}
          <button className="btn care-activity-button" disabled={busy || !canBreed} onClick={() => void act('prepare_breed')} data-testid="button-prepare-breed"><Egg size={18} />Check food needed</button>
        </>}
        {playpenPresentation
          ? <details className="golden-breeding playpen-golden-breeding">
              <summary>Golden card breeding{goldenCards.length ? ` · ${goldenCards.length} available` : ''}</summary>
              {goldenBreedingContent}
            </details>
          : <div className="golden-breeding">
              <h4>Golden card breeding</h4>
              {goldenBreedingContent}
            </div>}
      </> : <>
        <div className="care-breed-summary" data-testid="text-breeding-summary"><strong>{b.is_golden ? 'Golden breeding: ' : 'Breeding pet: '}{b.card_name}</strong><span>{b.food_required} food required</span></div>
        {!b.started_at ? <button className="btn care-activity-button" disabled={busy || state.food < b.food_required} onClick={() => void act(b.is_golden ? 'start_golden_breed' : 'start_breed', { task_id: b.id })} data-testid="button-start-breed">
          {state.food < b.food_required ? `Need ${b.food_required} food · you have ${state.food}` : `Feed ${b.food_required} food & start breeding`}
        </button> : <button className="btn care-activity-button" disabled={busy || breedLeft > 0} onClick={() => void act(b.is_golden ? 'claim_golden_breed' : 'claim_breed', { task_id: b.id })} data-testid="button-claim-breed">
          {breedLeft > 0 ? `Breeding · ${remaining(breedLeft)} left` : b.is_golden ? 'Claim Golden coin reward' : 'Claim breeding rewards'}
        </button>}
      </>}
      <p className="row-sub">Variant tokens: {state.variant_tokens ?? 0} · <Link href="/ranked" className="text-link">Redeem when variants are available</Link></p>
      {reward('breed')}
    </section>}
  </div>;
}

function remaining(ms: number) {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(seconds / 3600), m = Math.floor(seconds % 3600 / 60), s = seconds % 60;
  return `${h ? `${h}h ` : ''}${m}m ${s}s`;
}
