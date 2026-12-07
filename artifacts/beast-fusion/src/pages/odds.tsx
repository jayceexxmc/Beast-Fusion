import { useCallback, useEffect, useRef, useState } from 'react';
import { playerErrorMessage } from '@/lib/player-message';
import { Link } from 'wouter';
import { ArrowLeft, Dices, ExternalLink, RefreshCw } from 'lucide-react';
import { loadRewardOdds, type RewardOdds } from '@/lib/reward-odds';
import { RarityBadge } from '@/components/card-traits';
import { FusionCellIcon } from '@/components/fusion-cell-icon';
import { explorationTierLabel } from '@/components/care-exploration-choice';
import './care.css';
import './economy.css';

const pct = (n: number) => `${n.toLocaleString(undefined, { maximumFractionDigits: 3 })}%`;
const rng = (a: number, b: number) => (a === b ? `${a}` : `${a}–${b}`);
const errText = playerErrorMessage;
const LVL: Record<string, string> = { fusion_cell: 'Fusion Cell', crate: 'Free crate', account_xp: 'Account XP', coins: 'Coins', card: 'Creature card' };
const EU = 'https://commission.europa.eu/topics/consumers/consumer-rights-and-complaints/enforcement-consumer-protection/coordinated-actions/social-media-online-games-and-search-engines_en';

function Sec({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return <section className="panel" style={{ marginTop: 16 }} data-testid={`section-odds-${id}`} id={id}>
    <div className="section-head" style={{ marginTop: 0 }}><h2>{title}</h2></div>{children}</section>;
}

export function OddsPage() {
  const [d, setD] = useState<RewardOdds | null>(null);
  const [err, setErr] = useState('');
  const [loading, setLoading] = useState(true);
  const alive = useRef(true);
  const load = useCallback(async () => {
    try { const r = await loadRewardOdds(); if (alive.current) { setD(r); setErr(''); } }
    catch (e) { if (alive.current) setErr(errText(e)); }
    finally { if (alive.current) setLoading(false); }
  }, []);
  useEffect(() => {
    alive.current = true; void load();
    const t = window.setInterval(() => { if (document.visibilityState === 'visible') void load(); }, 30000);
    return () => { alive.current = false; window.clearInterval(t); };
  }, [load]);

  const head = <div className="care-head">
    <Link href="/minigames" className="icon-btn" aria-label="Back" data-testid="link-odds-back"><ArrowLeft size={16} /></Link>
    <div className="row-main"><div className="eyebrow">Reward guide · server odds</div><h1>Every chance, <span>written down.</span></h1></div>
    <button className="btn secondary" onClick={() => { setLoading(true); void load(); }} data-testid="button-refresh-odds"><RefreshCw size={15} /> Refresh</button>
  </div>;

  if (loading && !d) return <div className="page-wrap care">{head}<div className="loading-shimmer" style={{ height: 220 }} /><div className="loading-shimmer" style={{ height: 160, marginTop: 12 }} /></div>;
  if (!d) return <div className="page-wrap care">{head}<div className="notice error" role="alert" data-testid="error-odds"><strong>Odds unavailable</strong><br />{err}<div style={{ marginTop: 12 }}><button className="btn secondary" onClick={() => { setLoading(true); void load(); }}><RefreshCw size={15} /> Try again</button></div></div></div>;

  const lvlTotal = d.level_rewards.reduce((n, r) => n + r.chance, 0);
  const expl = d.exploration.slice().sort((a, b) => a.minutes - b.minutes);
  return <div className="page-wrap care" data-testid="page-odds">
    {d.care_activities && <Sec id="care-activities" title="Cleaning & breeding">
      <p>Cleaning is available once per account per hour. Every clean awards {d.care_activities.cleaning.account_xp} Account XP and {d.care_activities.cleaning.animal_xp} Pet XP, plus exactly one bonus:</p>
      <ul><li>{d.care_activities.cleaning.coins.chance}%: {rng(d.care_activities.cleaning.coins.min,d.care_activities.cleaning.coins.max)} Coins, uniform amounts.</li>
        <li><FusionCellIcon size={14} /> {d.care_activities.cleaning.fusion_cell.chance}%: {d.care_activities.cleaning.fusion_cell.amount} Fusion Cell.</li>
        <li>{d.care_activities.cleaning.extra_xp.chance}%: another {d.care_activities.cleaning.extra_xp.account_xp} Account XP and {d.care_activities.cleaning.extra_xp.animal_xp} Pet XP.</li></ul>
      <p>Pet XP continues accumulating past level thresholds. Claim ready pet level-ups whenever you choose. Account leveling may award its existing extra rewards.</p>
      <p>Breeding Creature cards takes {d.care_activities.breeding.hours} hours, including offline time. For non-Legendary, non-Mythic cards, base food is uniformly {rng(d.care_activities.breeding.food_min,d.care_activities.breeding.food_max)}; each base amount has {pct(d.care_activities.breeding.food_cost_percentage)} chance, plus the card’s rarity surcharge. Legendary breeding has a fixed {d.care_activities.breeding.legendary_food_required ?? 100}-food cost and awards a uniformly random {d.care_activities.breeding.legendary_duplicate_min ?? 1}–{d.care_activities.breeding.legendary_duplicate_max ?? 4} duplicate copies of the selected Legendary. Mythic breeding has a fixed {d.care_activities.breeding.mythic_food_required ?? 500}-food cost and awards a uniformly random {d.care_activities.breeding.mythic_duplicate_min ?? 1}–{d.care_activities.breeding.mythic_duplicate_max ?? 4} duplicate copies of the selected Mythic. The quote persists until completion.</p>
      {d.care_activities.breeding.rarity_food_bonus && <p>{Object.entries(d.care_activities.breeding.rarity_food_bonus).filter(([, bonus]) => bonus > 0).map(([rarity, bonus]) => `${rarity.charAt(0).toUpperCase() + rarity.slice(1)}: +${bonus} food`).join(' · ')}. Common and Uncommon have no surcharge.</p>}
      <p>Non-Legendary, non-Mythic breeding guarantees one copy, then each food adds independent {d.care_activities.breeding.duplicate_per_food_percentage}% extra-copy and {d.care_activities.breeding.variant_token_per_food_percentage}% variant-token rolls. Legendary and Mythic breeding use their 1–4-copy rewards instead of the per-food extra-copy rolls; separate variant-token rolls remain active. Duplicate rewards stop at the 99-copy limit.</p>
       <p>Every card copy awarded by breeding also gets the same finish roll as a crate pull: 1% Golden or 1% Monochrome. The outcomes are mutually exclusive, so a copy cannot have both finishes.</p>
      <p>For each food spent, the variant-token roll is separate: for N food, the chance of any token is 1 − 0.99^N ({pct(100*(1-Math.pow(.99,3)))} at 3 food; {pct(100*(1-Math.pow(.99,15)))} at 15 food). Non-Mythic bonus-copy chance is 1 − 0.67^N.</p>
    </Sec>}
    <Sec id="ranked" title="Simple Mode reward odds">
      <p>Every 20 Simple Mode wins guarantees one Mythic+ crate, including wins after Eternal. Its base rarity weights are Common 23.81%, Uncommon 27.78%, Rare 18.26%, Epic 7.15%, Mythical 23%. These are weighted draws, not a guarantee that any one card is Mythical; unavailable rarities are removed and eligible weights renormalized.</p>
      <p>Each Mythic+ crate guarantees its first new animal. The other two slots roll 10% duplicate / 90% new. If a requested duplicate pool is empty it falls back to new; once the new pool runs out during an opening, remaining slots use eligible duplicates. A crate cannot open without an eligible first new card. Separate bonuses: 5% extra copy, 5% Fusion Cell, 2% ordinary variant, and guaranteed 1–10 food (each amount equally likely).</p>
      <p>Each Unique Crate guarantees one triple-element Mythic fusion, one permanent username effect, and one globally undiscovered ordinary variant. Eligible variants are equally likely; when none is available, a variant token is kept for later redemption. Effects choose uniformly from your unowned starter effects first; after all ten are owned, a new uniquely identified effect is generated (Shimmer, Pulse or Wave, each 1/3). Fusion Power is uniformly random from 0–10. Simple Mode prize variants are excluded from ordinary variant drops.</p>
      <Link href="/ranked">See guaranteed weekly top-100 payouts, Sunday Eastern closing times and standings</Link>
    </Sec>
    <Sec id="supporter-pack" title="30-day Supporter Pack odds">
      <p>The Supporter Pack is a one-time $5 purchase, not a subscription. Its listed benefits are granted when checkout is enabled; the randomized outcomes are selected as follows:</p>
      <ul data-testid="list-supporter-pack-odds">
        <li><b>Triple-element Mythic Fusion:</b> the server chooses uniformly from the M currently undiscovered combinations of active Mythic Air, Earth, and Water animals. Each eligible recipe has a 1/M chance. The pool changes as recipes are globally discovered; checkout is unavailable when M is zero. The resulting fusion always has all three elements and Mythic rarity.</li>
        <li><b>Fusion Power:</b> an independent random integer from 0 through 10, approximately 9.09% for each value.</li>
        <li><b>Animated avatar border:</b> one of 25 eligible styles. If you have unowned styles, each unowned style has equal odds (1 divided by the number you still lack); owned styles are excluded. If you own all 25, each style has a 4% chance and the reward may repeat one you own.</li>
        <li><b>Animated username effect:</b> one of the N effects currently in the Simple Mode rewards catalog, selected uniformly (1/N per effect). The catalog can grow, and the result may match an effect you already own.</li>
      </ul>
      <p>The Pack also grants 30 days of Supporter status: a manually claimed fixed 2,000 coins once per Eastern day, with missed amounts sent as claimable Inbox gifts after the day ends; the regular 2× weekend coins-and-XP bonus applies every day during the paid period, along with separate doubling of hourly and regular daily stipends. The daily claim is not doubled. Temporary username effects last through the Supporter period; permanent Simple Mode reward effects are retained.</p>
    </Sec>
    <Sec id="paid-mythic-fusion" title="Random Undiscovered Triple-Element Mythic Fusion">
      <p>This one-time $2 store offer awards one triple-element Mythic Fusion. The server selects uniformly from the M globally undiscovered combinations of active Mythic Air, Earth, and Water animals, so each eligible recipe has a 1/M chance. The available pool changes as fusions are discovered; checkout is unavailable when M is zero. Fusion Power is independently selected as an integer from 0 through 10, with approximately 9.09% chance for each value.</p>
    </Sec>
    <Sec id="daily-spinner" title="Daily Spinner">
      <p>The Daily Spinner can be claimed once every 12 hours. Every spin has exactly one of six equally likely outcomes: one eligible Common, Rare, Epic, Legendary or Mythic animal card, or one random eligible unowned variant. Each outcome is 1 in 6 (16.67%).</p>
      <p>The card is chosen uniformly from that rarity’s eligible public card pool; duplicates add one copy up to the copy cap. If no eligible unowned variant remains, the Variant result grants one Variant Token instead. A missing card rarity pauses the spinner rather than changing the odds.</p>
    </Sec>
    <Sec id="paid-daily-spinner" title="Paid Daily Spinner spins">
      <p>Each purchased extra spin has six equally likely categories: Common, Rare, Epic, Legendary, Mythic, or Variant (1 in 6 each). Every fifth paid spin across all purchases grants one additional random Mythic card, in addition to that spin’s usual result. The bonus Mythic may be a duplicate.</p>
      <p>The card is selected uniformly from the eligible public pool for its rarity. If no eligible unowned Variant remains, the Variant result grants one Variant Token. Paid-spin bundle discounts are 5% per additional spin with no 25% cap; offers are one-time USD purchases and appear in the paid store only while enabled.</p>
    </Sec>
    <Sec id="coin-shields" title="Coin Shield drops">
      <p>Each crate opening has a 2% chance to award a Coin Shield from Wild, Air, Earth, Water, and Fusion crates; 3% from Epic crates; and 5% from Mythic and Mythic+ crates. Completed Care Den explorations and raid awards remain at 5%.</p>
    </Sec>
    {head}
    {err && <div className="notice error" role="alert">Last refresh failed: {err}</div>}
    <p className="row-sub">Loaded from the server at {new Date(d.generated_at).toLocaleString()}. Refreshes every 30 seconds while visible, so catalog changes appear here. Coins are earned only through play; there is no paid currency.</p>

    {d.completion_card && <Sec id="completion-card" title="Game completion · bonus animal card">
      <p>{pct(d.completion_card.chance)} chance of exactly {d.completion_card.amount} random animal; {pct(d.completion_card.no_card_chance)} chance of no bonus card. The roll does not replace your normal XP or coins.</p>
      <p className="row-sub">{d.completion_card.note}</p>
      <p className="row-sub">{d.completion_card.eligible_cards.toLocaleString()} animals currently eligible for your account.
        {d.completion_card.per_card_conditional_percentage != null && <> Each animal has {pct(d.completion_card.per_card_conditional_percentage)} conditional odds after a successful roll, or {pct(d.completion_card.per_card_marginal_percentage!)} per completed game.</>}</p>
      <ul className="care-odds-rows">{d.completion_card.rarities.map((r) => <li key={r.rarity}><span><RarityBadge rarity={r.rarity} compact /></span><b>{pct(r.conditional_percentage)}</b><em>{pct(r.marginal_percentage)} per game</em></li>)}</ul>
    </Sec>}
    <Sec id="minigame-win-card" title="Five-win minigame cards">
      <p>Every fifth new win in each game grants one random card reward in Beastdoku, Chess, and Checkers. Beastdoku solved puzzles count as wins; Chess and Checkers difficulty levels share a counter within their own game. Results recorded before this reward launched do not count.</p>
      <div className="eco-odds">
        {[
          ['Uncommon', '40%'], ['Rare', '25%'], ['Epic', '20%'],
          ['Legendary', '10%'], ['Mythic', '2.5%'], ['Variant', '2.5%'],
        ].map(([rarity, chance]) => <span className="eco-odd" key={rarity}><span className="pill">{rarity}</span><b>{chance}</b></span>)}
      </div>
      <p className="row-sub">The rarity is rolled once when the milestone is reached. If that card pool has no eligible card, the reward remains saved until one is available. A Variant reward gives a random unowned eligible variant; if none is available, it gives one Variant Token. Rarity odds do not change when a pool is temporarily empty.</p>
    </Sec>
    <Sec id="crates" title="Crates">
      <p className="row-sub">Card guarantees and bonus rewards are configured separately for each crate below. Every food, Fusion Cell, bonus-coin, and extra-copy rule shown there is applied per opening and is independent of its card draws.</p>
       {d.crate_variant && <div className="soft-panel" style={{ marginTop: 10 }} data-testid="odds-crate-variant"><div className="row-title">Bonus variants on standard crates · {pct(d.crate_variant.chance)} per crate</div><p className="row-sub">Standard crates roll this independently, only when the active variant pool is not empty. If it hits, one of {d.crate_variant.eligible_types} eligible variants is chosen uniformly, each {pct(d.crate_variant.conditional_percentage)}. The Variant Pack instead guarantees one random non-exclusive variant. When the art-only gate is on, variants without approved art are excluded. If you already own a drawn variant, you keep it and nothing is lost. Variants change appearance only. {d.crate_variant.note}</p></div>}
      {d.crates.map((c) => <div key={c.key} className="soft-panel" style={{ marginTop: 10 }} data-testid={`odds-crate-${c.key}`}>
         <div className="row-title">{c.name} · {c.cost.toLocaleString()} coins · {c.card_count === 0 ? c.key === 'variant_pack' ? '1 guaranteed variant' : 'cardless reward' : `${c.card_count} cards`} · {c.catalog_size} eligible{c.enabled === false ? ' · archived' : c.available ? '' : ' · unavailable'}</div>
        <p className="row-sub" data-testid={`odds-card-mix-${c.key}`}>{c.draw_rule}</p>
         {c.card_count > 0 && <>
         <p className="row-sub">{(c.guaranteed_duplicate_cards ?? 0) > 0 && (c.guaranteed_new_cards ?? 0) === 0 ? 'Current owned-pool rarity probabilities (selection is uniform by owned card type).' : 'Catalog rarity weights before new/duplicate filtering:'}</p>
         <div className="eco-odds">{c.odds.map((o) => <span key={o.rarity} className="eco-odd"><RarityBadge rarity={o.rarity} /><b>{pct(o.percentage)}</b></span>)}
           <span className="eco-odd"><span className="pill"><FusionCellIcon size={14} /> Fusion Cell</span><b>{pct(c.fusion_cell_chance)}</b></span>
          {c.bonus_copy_chance != null && <span className="eco-odd"><span className="pill">Bonus copy · under copy cap</span><b>{pct(c.bonus_copy_chance)}</b></span>}
         </div>
         </>}
         <div className="eco-odds">
           {c.card_count === 0 && c.key === 'variant_pack' && <span className="eco-odd"><span className="pill"><FusionCellIcon size={14} /> Fusion Cell</span><b>{pct(c.fusion_cell_chance)}</b></span>}
           <span className="eco-odd"><span className="pill">Food {rng(c.food_min ?? d.crate_food.min, c.food_max ?? d.crate_food.max)}</span><b>{pct(100 / ((c.food_max ?? d.crate_food.max) - (c.food_min ?? d.crate_food.min) + 1))} each</b></span>
           {(c.coins_max ?? 0) > 0 && <span className="eco-odd"><span className="pill">Bonus coins {rng(c.coins_min ?? 0, c.coins_max ?? 0)}</span><b>{pct(100 / ((c.coins_max ?? 0) - (c.coins_min ?? 0) + 1))} each</b></span>}
         </div>
         {c.card_count > 0 && c.guaranteed_duplicate_cards === 0 && <details style={{ marginTop: 10 }}><summary>Rarity odds for your current eligible pools</summary><p className="row-sub">These are conditional on drawing new or duplicate, before opening. Awarded cards change the pools; exact probabilities are recalculated for each slot. Zero-weight rarities cannot be selected.</p>{(['new_rarity_odds','duplicate_rarity_odds'] as const).map((key) => <div key={key}><p className="row-sub">{key === 'new_rarity_odds' ? 'New-card pool' : 'Duplicate pool'}{!c[key]?.length ? ' · empty' : ''}</p><div className="eco-odds">{c[key]?.map((o) => <span key={o.rarity} className="eco-odd"><RarityBadge rarity={o.rarity} /><b>{pct(o.percentage)}</b></span>)}</div></div>)}</details>}
      </div>)}
    </Sec>

    <Sec id="care-level" title="Care level rewards">
      <p className="row-sub">Each level claim gives exactly one random reward. Total {pct(lvlTotal)}.</p>
      <ul className="care-odds-rows">{d.level_rewards.map((r) => <li key={r.kind}><span>{LVL[r.kind] ?? r.kind}</span><b>{pct(r.chance)}</b><em>{r.kind === 'crate' ? 'random available type' : `x${r.amount}`}</em></li>)}</ul>
      {d.level_rewards.find((r) => r.fallback)?.fallback && <p className="care-odds-note">{d.level_rewards.find((r) => r.fallback)?.fallback}</p>}
      <p className="row-sub">Free crate: {d.free_crate.available_types} available types, each {pct(d.free_crate.conditional_percentage)} if the crate reward is rolled. A free crate then uses that crate type's full odds above. {d.free_crate.note}</p>
    </Sec>

    <Sec id="catalog" title="Animal catalog">
      <p className="row-sub">{d.catalog.size} animals. When a uniform catalog pick happens, each animal has {pct(d.catalog.per_animal_percentage)}.</p>
      <div className="eco-odds">{d.catalog.rarities.map((r) => <span key={r.rarity} className="eco-odd"><RarityBadge rarity={r.rarity as never} /><b>{r.count} · {pct(r.percentage)}</b></span>)}</div>
    </Sec>

    <Sec id="exploration" title="Exploration">
      <p className="row-sub">Choose Short (1–10 minutes), Long at pet level 10 (10–30), Deep at level 30 (30–60), then a new tier every ten levels from level 40 through 100: 60–120, 120–180, 180–240, 240–300, 300–360, 360–420, and 420–480 minutes. No longer tier unlocks after level 100. Each whole-minute duration within a chosen range is equally likely. A card-find outcome grants one card on Short trips, two on Long trips, and three on Deep or higher trips. Older untiered trips retain their original single-card rewards. Main outcomes total 100%, including a 5% injury chance that gives no rewards or guaranteed trip XP. The listed find chances are the marginal odds across all trips. Bonus style is a separate roll on non-injury trips.</p>
      <div className="care-odds-tiers">{expl.map((o) => <div key={`${o.tier ?? 'legacy'}-${o.minutes}`}><strong>{o.tier ? `${explorationTierLabel(o.tier)} · ` : ''}{o.minutes} min</strong><ul className="care-odds-rows">
        <li><span>Coins</span><b>{pct(o.coins.chance)}</b><em>{rng(o.coins.min, o.coins.max)}</em></li>
        <li><span>Food</span><b>{pct(o.food.chance)}</b><em>{rng(o.food.min, o.food.max)}</em></li>
        <li><span>Pet XP</span><b>{pct(o.xp_gain.chance)}</b><em>+{rng(o.xp_gain.min, o.xp_gain.max)} Pet XP</em></li>
        <li><span>Creature card</span><b>{pct(o.card.chance)}</b><em>x{o.card.amount}</em></li>
        {!!o.injury && <li className="injury"><span>Injury · no rewards</span><b>{pct(o.injury.chance)}</b><em>2h or 20 food</em></li>}
        <li className="bonus"><span>Bonus style</span><b>{pct(o.cosmetic.marginal_chance ?? o.cosmetic.chance)}</b><em>non-injury trip</em></li>
      </ul></div>)}</div>
      <p className="row-sub" style={{ marginTop: 10 }}>If a bonus style drops: {d.cosmetics.count} styles, each {pct(d.cosmetics.per_style_conditional_percentage)} conditional.</p>
      <div className="eco-odds">{d.cosmetics.kinds.map((k) => <span key={k.kind} className="eco-odd"><span className="pill">{k.kind} · {k.count}</span><b>{pct(k.conditional_percentage)}</b></span>)}</div>
    </Sec>

    <Sec id="battle" title="Care spar and fusion">
      <ul className="care-odds-rows">
        <li><span>Spar win</span><b>{pct(d.care_battle.win_percentage)}</b><em>+{Math.abs(d.care_battle.win_card_xp)} Pet XP</em></li>
        <li className="neg"><span>Spar loss</span><b>{pct(d.care_battle.loss_percentage)}</b><em>−{Math.abs(d.care_battle.loss_card_xp)} Pet XP</em></li>
        <li><span>Fusion random Power</span><b>{pct(d.fusion_random_power.each_value_percentage)}</b><em>each of {d.fusion_random_power.min}–{d.fusion_random_power.max}</em></li>
      </ul>
    </Sec>

    <Sec id="notes" title="How to read these numbers">
      <ul className="row-sub" style={{ paddingLeft: 18 }}>
        <li>Conditional percentages apply only after the parent reward is rolled; marginal odds multiply by the parent chance.</li>
        <li>Cards within one crate are drawn without replacement where noted by the server; premium crates draw with replacement.</li>
        <li>There is no pity system: past results never change future odds.</li>
        {d.notes.map((n, i) => <li key={i}>{n}</li>)}
      </ul>
      <p className="row-sub" style={{ marginTop: 10 }}><Dices size={13} /> This guide is informational and is not a legal guarantee or compliance statement. Learn about EU consumer rules for online games: <a className="text-link" href={EU} target="_blank" rel="noreferrer" data-testid="link-eu-commission">European Commission <ExternalLink size={12} /></a></p>
    </Sec>
  </div>;
}
