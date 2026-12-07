import { useCallback, useEffect, useState, type CSSProperties } from 'react';
import { ShopNavigation } from '@/components/shop-navigation';
import { Link } from 'wouter';
import { playerErrorMessage } from '@/lib/player-message';
import { AlertTriangle, BatteryCharging, BookOpen, ChevronDown, Coins, Crown, Lock, Minus, Package, Plus, Scale, Shield, Sparkles, Ticket, Trophy } from 'lucide-react';
import './paid-store.css';
import { useEconomy } from '@/components/economy-provider';
import { RewardCardPreview } from '@/components/reward-card-preview';
import { FusionCellIcon } from '@/components/fusion-cell-icon';
import { SpecimenCard, type SpecimenLike } from '@/components/specimen-card';
import type { DailySpinnerReward } from '@/lib/daily-spinner-db';
import { dailySpinnerCardOwnershipMessage } from '@/lib/daily-spinner-reward-status';
import { acceptStoreAcknowledgement, loadStore, loadStoreAcknowledgements, startStoreCheckout, verifyStoreOrder, type PaidSpinResult, type StoreAcknowledgementKind, type StoreAcknowledgements, type StoreState } from '@/lib/store-db';
import coinsArt from '@/assets/coin-stack.webp';
import coinShieldArt from '@/assets/coin-shield.webp';
import fusionCellArt from '@/assets/fusion-cell.webp';
import mythicFusionArt from '@/assets/mythic-fusion-placeholder.webp';
import dailySpinnerArt from '@/assets/daily-spinner.webp';
import supporterPackArt from '@/assets/supporter-pack-30.webp';
import { CustomTrophyVoucherSection } from '@/components/custom-trophy-voucher-section';

type Product = { id: string; name: string; unitPriceCents: number; unitLabel: string; tone: '' | 'gold' | 'sky'; icon: typeof Coins; image?: string; bundle?: boolean; contents?: number; featured?: boolean; random?: boolean; ranked?: boolean; summary: string[]; details: string[] };

const PRODUCTS: Product[] = [
  { id: 'coins-20000', name: '20,000 coins', unitPriceCents: 500, unitLabel: '20,000-coin pack', tone: '', icon: Coins, image: coinsArt, bundle: true, contents: 20_000,
    summary: ['Coins for crates and other earned-coin shop items'],
    details: ['Each pack costs $5. Orders of 2–6 packs add a 5% coin bonus per additional pack; orders of 6–10 packs receive a 25% bonus. The price per pack does not change.'] },
  { id: 'custom-voucher', name: 'Custom-card voucher', unitPriceCents: 500, unitLabel: 'voucher', tone: 'sky', icon: Ticket, bundle: true,
    summary: ['Propose one PG custom card', 'Admin approval required'],
    details: ['An admin reviews each proposal. A voucher does not guarantee approval of a specific design. Multi-voucher orders have no price discount or bonus.'] },
  { id: 'custom-trophy-voucher', name: 'Custom-trophy voucher', unitPriceCents: 200, unitLabel: 'voucher', tone: 'gold', icon: Trophy,
    summary: ['Create and upload one trophy design', 'Choose creator-only or public sharing', 'Admin approval required'],
    details: ['One-time $2 purchase. An admin reviews the trophy before delivery. Public trophies join the main Trophy Machine after approval; creator-only trophies stay with your account.'] },
  { id: 'fusion-cells-5', name: '5 Fusion Cells', unitPriceCents: 100, unitLabel: '5-cell pack', tone: 'sky', icon: BatteryCharging, image: fusionCellArt, bundle: true, contents: 5,
    summary: ['Fusion energy for creating new lineages'],
    details: ['Each pack contains 5 Fusion Cells. Orders of 2–3 packs add 1 cell, 4–6 packs add 3 cells, and 7–10 packs add 5 cells. The price per pack does not change.'] },
  { id: 'fusion-cells-20', name: '20 Fusion Cells', unitPriceCents: 300, unitLabel: '20-cell pack', tone: 'sky', icon: BatteryCharging, image: fusionCellArt, bundle: true, contents: 20,
    summary: ['A larger Fusion Cell bundle'],
    details: ['Each pack contains 20 Fusion Cells. Orders of 2–3 packs add 1 cell, 4–6 packs add 3 cells, and 7–10 packs add 5 cells. The price per pack does not change.'] },
  { id: 'fusion-cells-50', name: '50 Fusion Cells', unitPriceCents: 500, unitLabel: '50-cell pack', tone: 'gold', icon: BatteryCharging, image: fusionCellArt, bundle: true, contents: 50,
    summary: ['The largest Fusion Cell bundle'],
    details: ['Each pack contains 50 Fusion Cells. Orders of 2–3 packs add 1 cell, 4–6 packs add 3 cells, and 7–10 packs add 5 cells. The price per pack does not change.'] },
  { id: 'coin-shield-1', name: '1 Coin Shield', unitPriceCents: 100, unitLabel: 'single-shield pack', tone: 'sky', icon: Shield, image: coinShieldArt, bundle: true, contents: 1,
    summary: ['Automatically prevents one minigame coin loss'],
    details: ['One shield returns a lost Blackjack stake or prevents a negative YouKnow payout. Orders of 2–3 packs add 1 shield, 4–6 packs add 3 shields, and 7–10 packs add 5 shields. The price per pack does not change.'] },
  { id: 'coin-shield-3', name: '3 Coin Shields', unitPriceCents: 200, unitLabel: '3-shield pack', tone: '', icon: Shield, image: coinShieldArt, bundle: true, contents: 3,
    summary: ['Three one-use minigame loss protections'],
    details: ['A shield returns a lost Blackjack stake or prevents a negative YouKnow payout. Orders of 2–3 packs add 1 shield, 4–6 packs add 3 shields, and 7–10 packs add 5 shields. The price per pack does not change.'] },
  { id: 'coin-shield-10', name: '10 Coin Shields', unitPriceCents: 500, unitLabel: '10-shield pack', tone: 'gold', icon: Shield, image: coinShieldArt, bundle: true, contents: 10,
    summary: ['Ten one-use minigame loss protections'],
    details: ['A shield returns a lost Blackjack stake or prevents a negative YouKnow payout. Orders of 2–3 packs add 1 shield, 4–6 packs add 3 shields, and 7–10 packs add 5 shields. The price per pack does not change.'] },
  { id: 'supporter-30', name: '30-day Supporter Pack', unitPriceCents: 500, unitLabel: 'pack', tone: 'gold', icon: Crown, image: supporterPackArt, featured: true, random: true, ranked: true,
     summary: ['2,000 coins claimed once per Eastern day while active (fixed amount)', 'Missed daily claims are sent to your Inbox after the Eastern day ends', '2× coins and XP bonus active every day for 30 days', 'One new triple-element Mythic Fusion using one Mythic ingredient of each element', 'One animated border cosmetic; unowned styles are selected first', 'One random animated username effect for 30 days', 'Hourly and normal daily stipends are doubled while active'],
    details: [
       'This is a one-time $5 purchase, not a subscription. The 2,000-coin claim is manual, once per Eastern day while Supporter status is active, and is not doubled. If you miss a day, its 2,000 coins are sent as a claimable Inbox gift after that Eastern day ends. The normal 2× weekend coins-and-XP bonus also stays active every day for the paid 30-day period. This is the same 2× bonus, not an additional weekend multiplier. Hourly and regular daily stipends keep their separate Supporter doubling.',
      'After purchase, the game picks one recipe at random from the undiscovered combinations of active Mythic Air, Earth, and Water animals. Each available recipe has an equal chance, and the odds change as new fusions are discovered. The fusion is always Mythic and has all three elements. Its Power is a separate random number from 0–10. The pack is unavailable when no undiscovered recipe remains. Set its art in Collection; shared art is reviewed.',
      'Avatar cosmetic odds: one animated border is selected from 25 eligible styles. If you still have unowned styles, each unowned style has an equal chance (1 divided by your number of unowned styles), and an owned style cannot be selected. If all 25 are already owned, each style has a 4% chance and the result can be a duplicate.',
      'Username effect odds: one animated effect is selected uniformly from the N effects currently in the Simple Mode rewards catalog (1/N per effect). This catalog can grow, and the selected style may match one you already own.',
       'Admin-granted Supporter status activates the daily claim only; it does not grant the Pack contents. Permanent Simple Mode reward effects remain yours after the temporary effect ends. No automatic renewal is configured.',
    ] },
  { id: 'mythic-fusion', name: 'Random Undiscovered Triple-Element Mythic Fusion', unitPriceCents: 200, unitLabel: 'fusion', tone: '', icon: Sparkles, image: mythicFusionArt, random: true, ranked: true,
    summary: ['One random triple-element Mythic Fusion nobody has discovered yet'],
    details: ['The game picks one recipe at random from the undiscovered combinations of active Mythic Air, Earth, and Water animals. Each available recipe has an equal chance, and the odds change as new fusions are discovered. The reward is always a triple-element Mythic Fusion.'] },
  { id: 'devotional-pack-30', name: '30 Day Devotional Generator Pack', unitPriceCents: 1_000, unitLabel: 'pack', tone: 'sky', icon: BookOpen,
    summary: ['10 devotional generation credits per Eastern day', 'Unused credits carry forward, up to 300 total', 'Unused credits expire after the 30th day'],
    details: ['One-time $10 purchase, not recurring. The purchase date counts as Day 1, and up to 10 generations are credited each Eastern day. Unused credits roll over, but a completed devotional already generated on the purchase date counts toward that day’s 10. The pack allows up to 300 generations; any unused credits expire at midnight Eastern after Day 30.'] },
  { id: 'daily-spin-paid', name: 'Additional daily spinner spin', unitPriceCents: 100, unitLabel: 'spin', tone: 'gold', icon: Sparkles, image: dailySpinnerArt, random: true,
    bundle: true,
    summary: ['One of six equally likely results: Common, Rare, Epic, Legendary, Mythic, or Variant', 'Every fifth paid spin also grants a separate random Mythic card'],
    details: ['Each spin has six equal category odds (1 in 6 each). If no eligible unowned Variant remains, that result grants one Variant Token instead.', 'Paid spins are counted across purchases. Each fifth paid spin gives its usual random result plus one extra random Mythic card.', 'Buy up to 10 spins in one order at $1 per spin. No multi-spin price discount applies.'] },
  { id: 'cloudflare-art-retries', name: 'Cloudflare Art Retry Pack', unitPriceCents: 100, unitLabel: 'five-retry pack', tone: 'sky', icon: Sparkles, bundle: true, contents: 5,
    summary: ['5 fresh Cloudflare artwork generations for Fusion cards', 'Add your own visual prompt for each retry', 'Retries are consumed only when a new image is successfully saved'],
    details: ['Each $1 pack grants 5 artwork retry credits. Buy up to 10 packs at once for up to 50 credits. Each retry creates a fresh image and can be used on any Fusion you own. No multi-pack discount or bonus applies.'] },
];
const HIDDEN_PRODUCT_IDS = new Set(['devotional-pack-30']);

function paidSpinCategoryName(category: string) {
  return category === 'mythic' ? 'Mythic' : category === 'variant' ? 'Variant' : `${category.charAt(0).toUpperCase()}${category.slice(1)}`;
}

function PaidSpinRewardView({ reward, label, testId }: { reward: DailySpinnerReward; label: string; testId: string }) {
  if (reward.kind === 'card') {
    const item = { ...reward.card, name: reward.card.shared_name || reward.card.name } satisfies SpecimenLike;
    return <div className="ps-spin-reward">
      <strong>{label}{reward.category === 'mythic_bonus' ? ' · Mythic bonus' : ''}</strong>
      <small className="ps-spin-ownership" data-testid={`${testId}-ownership-status`}>
        {dailySpinnerCardOwnershipMessage(reward.is_new)}
      </small>
      <RewardCardPreview item={item} className="ps-spin-card-preview" testId={testId}>
        <SpecimenCard item={item} testId={`card-${testId}`} />
      </RewardCardPreview>
    </div>;
  }
  if (reward.kind === 'variant') {
    const stats = reward.variant.effective_stats;
    const item: SpecimenLike = {
      id: reward.variant.id, name: reward.variant.label, element: stats?.element || 'Air',
      secondary_element: stats?.secondary_element, power: stats?.power ?? 0,
      rarity: stats?.rarity, species: reward.variant.parent_name, category: 'Animal',
      image_path: reward.variant.image_path ?? null,
    };
    return <div className="ps-spin-reward">
      <strong>{label} · New variant</strong>
      <small className="ps-spin-ownership" data-testid={`${testId}-ownership-status`}>This variant was not in your collection before the spin.</small>
      <RewardCardPreview item={item} className="ps-spin-card-preview" testId={testId}>
        <SpecimenCard item={item} testId={`card-${testId}`} />
      </RewardCardPreview>
    </div>;
  }
  return <div className="ps-spin-reward ps-spin-token" data-testid={testId}>
    <strong>{label} · Variant</strong><span>1 Variant Token</span>
  </div>;
}

function PaidSpinHistory({ results, orderId, animate }: { results: PaidSpinResult[]; orderId: string; animate: boolean }) {
  return <div className="ps-spin-results" data-testid={`paid-spin-results-${orderId}`}>
    {results.map((spin, index) => {
      const categoryIndex = Math.max(0, ['common', 'rare', 'epic', 'legendary', 'mythic', 'variant'].indexOf(spin.category));
      const spinStyle = {
        '--spin-target': `${360 * 5 - (categoryIndex * 60 + 30)}deg`,
        '--spin-delay': `${index * 110}ms`,
      } as CSSProperties;
      return <article className="ps-spin-result" key={spin.paid_spin_number}>
      <div className="ps-spin-heading">
        <div className={`ps-spin-wheel${animate ? ' is-animated' : ''}`} style={spinStyle} role="img" aria-label={`${paidSpinCategoryName(spin.category)} spinner result`}>
          <span className="ps-spin-wheel-center" aria-hidden="true" />
        </div>
        <div><strong>Spin {spin.paid_spin_number}</strong><span>{paidSpinCategoryName(spin.category)} result</span></div>
      </div>
      <PaidSpinRewardView reward={spin.reward} label="Spin reward" testId={`paid-spin-${spin.paid_spin_number}`} />
      {spin.bonus_mythic && <PaidSpinRewardView reward={spin.bonus_mythic} label="Extra Mythic" testId={`paid-spin-bonus-${spin.paid_spin_number}`} />}
    </article>;
    })}
  </div>;
}

export function PaidStorePage({ isGuest = false }: { isGuest?: boolean }) {
  const [open, setOpen] = useState<string | null>(null);
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [store, setStore] = useState<StoreState | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [revealSpinOrderId, setRevealSpinOrderId] = useState<string | null>(null);
  const [acknowledgements, setAcknowledgements] = useState<StoreAcknowledgements | null>(null);
  const [ackLoading, setAckLoading] = useState(true);
  const [ackBusy, setAckBusy] = useState<StoreAcknowledgementKind | null>(null);
  const [ackError, setAckError] = useState('');
  const agree = acknowledgements?.purchase_terms === true;
  const eligibilityAccepted = acknowledgements?.age_eligibility === true;
  const eco = useEconomy();
  const loadAcknowledgements = useCallback(async () => {
    setAckLoading(true);
    try {
      setAcknowledgements(await loadStoreAcknowledgements());
      setAckError('');
    } catch (e) {
      setAcknowledgements(null);
      setAckError(playerErrorMessage(e, 'Saved purchase confirmations could not be loaded.'));
    } finally {
      setAckLoading(false);
    }
  }, []);
  async function saveAcknowledgement(kind: StoreAcknowledgementKind, checked: boolean) {
    if (!checked || ackLoading || !acknowledgements || ackBusy || acknowledgements[kind]) return;
    setAckBusy(kind);
    setAckError('');
    try {
      setAcknowledgements(await acceptStoreAcknowledgement(kind));
    } catch (e) {
      setAckError(playerErrorMessage(e, 'This confirmation could not be saved. Please retry.'));
    } finally {
      setAckBusy(null);
    }
  }
  const load = useCallback(async () => {
    try { setStore(await loadStore()); setError(''); } catch (e) { setError(playerErrorMessage(e, 'Store unavailable.')); }
  }, []);
  useEffect(() => { void loadAcknowledgements(); }, [loadAcknowledgements]);
  const verify = useCallback(async (id: string) => {
    setBusy(id);
    try {
      const result = await verifyStoreOrder(id);
      setNotice(result.status === 'fulfilled' ? 'Payment confirmed by Whop. Your purchase has been delivered.' : result.message || 'Checkout is not completed yet.');
      if (result.status === 'fulfilled') setRevealSpinOrderId(id);
      await load(); await eco.reload();
    } catch (e) { setError(playerErrorMessage(e, 'Payment check failed.')); }
    finally { setBusy(null); }
  }, [load, eco.reload]);
  useEffect(() => {
    void load();
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') void load(); }, 30_000);
    return () => window.clearInterval(timer);
  }, [load]);
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get('order');
    if (id && /^[0-9a-f-]{36}$/i.test(id)) void verify(id);
  }, [verify]);
  async function buy(sku: string, quantity: number) {
    if (!agree || !eligibilityAccepted || ackLoading || ackBusy || busy) return;
    setBusy(sku); setError('');
    try {
      const result = await startStoreCheckout(sku, quantity, crypto.randomUUID(), eligibilityAccepted);
      window.location.assign(result.purchase_url);
    } catch (e) { setError(playerErrorMessage(e, 'Checkout failed.')); setBusy(null); }
  }
  const clamp = (n: number) => Math.max(1, Math.min(10, Math.floor(n) || 1));
  const quantity = (sku: string) => quantities[sku] ?? 1;
  const changeQuantity = (sku: string, value: number) => setQuantities((current) => ({ ...current, [sku]: clamp(value) }));
  const purchaseName = (sku: string, count: number) => {
    const bonusQuantity = count >= 7 ? 5 : count >= 4 ? 3 : count >= 2 ? 1 : 0;
    if (sku === 'coins-20000') {
      const bonusPercent = count > 1 ? Math.min(25, (count - 1) * 5) : 0;
      return `${Math.round(count * 20_000 * (100 + bonusPercent) / 100).toLocaleString()} coins`;
    }
    if (sku === 'custom-voucher') return `${count} custom-card ${count === 1 ? 'voucher' : 'vouchers'}`;
    if (sku === 'custom-trophy-voucher') return `${count} custom-trophy ${count === 1 ? 'voucher' : 'vouchers'}`;
    if (sku.startsWith('fusion-cells-')) return `${Number(sku.split('-').at(-1)) * count + bonusQuantity} Fusion Cells`;
    if (sku.startsWith('coin-shield-')) return `${Number(sku.split('-').at(-1)) * count + bonusQuantity} Coin Shields`;
    if (sku === 'cloudflare-art-retries') return `${5 * count} Cloudflare artwork retry attempts`;
    if (sku === 'daily-spin-paid') return `${count} paid Daily Spinner ${count === 1 ? 'spin' : 'spins'}`;
    if (sku === 'mythic-fusion') return 'Random Undiscovered Triple-Element Mythic Fusion';
    if (sku === 'devotional-pack-30') return '30 Day Devotional Generator Pack';
    return sku;
  };
  useEffect(() => { const prev = document.title; document.title = 'Store · Beast Fusion'; return () => { document.title = prev; }; }, []);

  return <div className="page-wrap">
    <ShopNavigation isGuest={isGuest} />
    <section className="ps-hero">
      <div>
        <div className="eyebrow" style={{ color: '#b8cbbb' }}>Store · Whop checkout</div>
        <h1>Support the field. <span>Make it yours.</span></h1>
        <p>Buy one-time coin, Fusion Cell, voucher, or Coin Shield packs through Whop’s secure hosted checkout. Randomized items appear only when their checkout and reward pools are available. Items are delivered only after Whop confirms payment.</p>
        <div className="ps-links">
          <Link href="/shop" className="btn secondary" data-testid="link-store-shop"><Package size={15} /> Earned-coin crate shop</Link>
          <Link href="/odds" className="btn secondary" data-testid="link-store-odds"><Scale size={15} /> Reward odds</Link>
        </div>
      </div>
      <div className="ps-status" role="status" data-testid="status-checkout">
        <strong><Lock size={18} /> {store?.connected ? 'Whop connected' : 'Checking checkout…'}</strong>
        <p>One-time purchases in USD. No automatic renewal. Your Coin Shields: <b data-testid="text-coin-shield-balance">{(store?.coin_shields ?? 0).toLocaleString()}</b>. Cloudflare art retry credits: <b data-testid="text-store-artwork-retry-balance">{store?.artwork_retry_credits == null ? 'Setting up' : store.artwork_retry_credits.toLocaleString()}</b>. Whop shows any applicable taxes or fees before you pay.</p>
      </div>
    </section>
    {error && <div className="notice error" role="alert">{error} <button className="text-link" onClick={() => void load()}>Retry</button></div>}
    {notice && <div className="notice success" role="status" data-testid="status-purchase-result">{notice}</div>}
      <section className="panel ps-ack-panel" style={{ marginBottom: 16 }}>
        <p className="row-sub ps-ack-intro">These confirmations are saved to your account when checked.</p>
        {ackLoading && <p className="row-sub" role="status">Loading saved confirmations…</p>}
        {ackError && <div className="notice error" role="alert">{ackError} <button className="text-link" type="button" onClick={() => void loadAcknowledgements()}>Retry</button></div>}
        {ackBusy && <p className="row-sub" role="status">Saving confirmation…</p>}
      <label style={{ display: 'flex', gap: 12, alignItems: 'flex-start', fontSize: 13, cursor: 'pointer' }}>
        <input type="checkbox" checked={agree} disabled={ackLoading || !acknowledgements || !!ackBusy || agree} onChange={(e) => void saveAcknowledgement('purchase_terms', e.target.checked)} data-testid="checkbox-store-terms" style={{ width: 20, height: 20, flexShrink: 0 }} />
         <span>I understand this is a one-time USD purchase for my signed-in account. Custom-card and custom-trophy proposals must be PG and require admin approval. I will review the published odds for randomized purchases, including the Supporter Pack, paid Daily Spinner, and Random Undiscovered Triple-Element Mythic Fusion.{agree && <small className="ps-ack-saved">Saved to your account</small>}</span>
      </label>
      <label style={{ display: 'flex', gap: 12, alignItems: 'flex-start', fontSize: 13, cursor: 'pointer', marginTop: 12 }}>
        <input type="checkbox" checked={eligibilityAccepted} disabled={ackLoading || !acknowledgements || !!ackBusy || eligibilityAccepted} onChange={(e) => void saveAcknowledgement('age_eligibility', e.target.checked)} data-testid="checkbox-store-eligibility" style={{ width: 20, height: 20, flexShrink: 0 }} />
        <span>I meet Whop’s minimum age and the legal purchase age where I live. If I am 13–17, my parent or guardian has reviewed Whop’s terms and agrees. I am purchasing from a Whop-supported country where this purchase is lawful. We do not ask for or store my birth year on this page.{eligibilityAccepted && <small className="ps-ack-saved">Saved to your account</small>}</span>
      </label>
    </section>

    <div className="ps-grid" data-testid="list-store-catalog">
      {PRODUCTS.filter((product) => !HIDDEN_PRODUCT_IDS.has(product.id)).map((p) => {
        const Icon = p.icon; const expanded = open === p.id;
        const qty = p.bundle ? quantity(p.id) : 1;
        const offer = store?.offers.find((o) => o.sku === p.id && o.quantity === qty);
        const randomAvailable = p.id === 'daily-spin-paid'
          ? store?.randomized_enabled === true && !!offer
          : (p.id === 'supporter-30' || p.id === 'mythic-fusion') && !!offer;
        const unavailable = p.random ? !randomAvailable : !offer;
        return <article key={p.id} id={`product-${p.id}`} className={`ps-card${p.featured ? ' featured' : ''}`} data-testid={`card-product-${p.id}`}>
          <div className="ps-top">
            <div className={`ps-art ${p.tone}${p.image ? ' ps-art-image' : ''}`} aria-hidden="true">{p.image ? <img src={p.image} alt="" /> : <Icon size={28} strokeWidth={1.5} />}</div>
            <div>
               <div className="eyebrow">{p.featured ? 'Supporter · 30 days' : p.id === 'devotional-pack-30' ? '30 days · one-time purchase' : p.random ? 'Randomized reward' : 'One-time item'}</div>
              <h3 data-testid={`text-product-name-${p.id}`}>{p.name}</h3>
            </div>
            <span className="ps-price" data-testid={`text-price-${p.id}`}>{p.unitPriceCents ? `$${(p.unitPriceCents / 100).toFixed(2).replace(/\.00$/, '')}` : '—'}{p.bundle ? (p.id === 'daily-spin-paid' ? ' / spin' : ' / pack') : ''}</span>
          </div>
          {p.bundle && <div className="ps-qty-row">
            <div className="eco-qty" role="group" aria-label={`${p.name} quantity`}>
              <button type="button" className="eco-qty-btn" aria-label={`One fewer ${p.id === 'daily-spin-paid' ? 'spin' : 'pack'}`} disabled={qty <= 1} onClick={() => changeQuantity(p.id, qty - 1)} data-testid={`button-qty-minus-${p.id}`}><Minus size={15} /></button>
              <input className="eco-qty-input" type="number" inputMode="numeric" min={1} max={10} value={qty} aria-label={`Number of ${p.id === 'daily-spin-paid' ? 'spins' : `${p.unitLabel}s`}, 1 to 10`} onChange={(e) => changeQuantity(p.id, Number(e.target.value))} data-testid={`input-qty-${p.id}`} />
              <button type="button" className="eco-qty-btn" aria-label={`One more ${p.id === 'daily-spin-paid' ? 'spin' : 'pack'}`} disabled={qty >= 10} onClick={() => changeQuantity(p.id, qty + 1)} data-testid={`button-qty-plus-${p.id}`}><Plus size={15} /></button>
            </div>
            <span className="ps-total" aria-live="polite" data-testid={`text-total-${p.id}`}>
              {p.contents ? `${(p.contents * qty + (p.id.startsWith('coin-shield-') || p.id.startsWith('fusion-cells-') ? offer?.bonus_quantity ?? 0 : 0)).toLocaleString()} ${p.id.startsWith('coin-shield') ? 'shields' : p.id.startsWith('fusion-cells') ? 'cells' : p.id === 'cloudflare-art-retries' ? 'retry credits' : p.id === 'coins-20000' ? 'coins' : ''} · ` : ''}
              {p.id === 'daily-spin-paid' ? `${qty} ${qty === 1 ? 'spin' : 'spins'} · ` : ''}
              {p.id === 'coins-20000' && offer?.bonus_percent ? `${Math.round(20_000 * qty * offer.bonus_percent / 100).toLocaleString()} bonus coins · ` : ''}
              {p.id.startsWith('coin-shield-') && offer?.bonus_quantity ? `+${offer.bonus_quantity} bonus · ` : ''}
              {p.id.startsWith('fusion-cells-') && offer?.bonus_quantity ? `+${offer.bonus_quantity} bonus · ` : ''}
              {offer ? `$${offer.usd.toFixed(2)}` : 'Price unavailable'}
            </span>
          </div>}
          <ul>{p.summary.map((s) => <li key={s}>{s}</li>)}</ul>
          {p.id === 'supporter-30' && <p className="row-sub" data-testid="text-supporter-odds-link">
            <Link href="/odds#supporter-pack" className="text-link">Review the full Supporter Pack odds disclosure</Link>
          </p>}
          {p.id === 'mythic-fusion' && <p className="row-sub" data-testid="text-mythic-fusion-odds-link">
            <Link href="/odds#paid-mythic-fusion" className="text-link">Review the Random Undiscovered Triple-Element Mythic Fusion odds disclosure</Link>
          </p>}
          <button type="button" className="ps-toggle" aria-expanded={expanded} aria-controls={`detail-${p.id}`} onClick={() => setOpen(expanded ? null : p.id)} data-testid={`button-details-${p.id}`}>{expanded ? 'Hide details' : 'Details'} <ChevronDown size={14} /></button>
          {expanded && <div className="ps-detail" id={`detail-${p.id}`} data-testid={`text-details-${p.id}`}>
            {p.details.map((d) => <p key={d}>{d}</p>)}
            {p.ranked && <p>Mythical and triple-element rewards can be used in Simple Mode and may affect competitive play.</p>}
            {p.id === 'supporter-30' && <p><Link href="/odds#supporter-pack" className="text-link">Open the public odds page</Link></p>}
          </div>}
          <div className="ps-buy">
            {p.random && !randomAvailable && <span className="ps-note"><AlertTriangle size={14} /> {p.id === 'supporter-30'
              ? 'Unavailable until a checkout plan and an undiscovered triple-element Mythic Fusion recipe are available.'
              : p.id === 'mythic-fusion'
                ? 'Unavailable because no undiscovered triple-element Mythic Fusion is currently available.'
                : 'This randomized offer is disabled until its published odds and Whop plans are available.'}</span>}
            {!p.random && !offer && <span className="ps-note"><AlertTriangle size={14} /> This exact pack and quantity is not configured for checkout yet.</span>}
            <button type="button" className="btn" disabled={unavailable || ackLoading || !acknowledgements || !!ackBusy || !agree || !eligibilityAccepted || !!busy} aria-describedby="checkout-reason" onClick={() => void buy(p.id, qty)} data-testid={`button-buy-${p.id}`}>
              <Lock size={15} /> {unavailable ? 'Not available yet' : busy === p.id ? 'Opening Whop…' : offer ? `Buy with Whop · $${offer.usd.toFixed(2)}` : 'Checkout unavailable'}
            </button>
          </div>
        </article>;
      })}
    </div>

    <section className="panel ps-history" style={{ marginTop: 18 }} data-testid="panel-purchase-history">
      <h2>Your purchases</h2><p className="row-sub">Refresh or check payment to restore a checkout after closing the browser. A return link is not proof of payment.</p>
      {!store?.orders.length && <p className="row-sub">No purchases yet.</p>}
      {store?.orders.map(o => <div className="eco-row" key={o.id}>
        <div className="row-main"><div className="row-title">{purchaseName(o.sku, o.quantity)} · ${(o.price_cents / 100).toFixed(2)}</div><div className="row-sub">{o.status === 'fulfilled' && o.sku === 'mythic-fusion' && o.result?.mythic_fusion_pending ? 'Payment verified · reward pending' : o.status === 'fulfilled' ? 'Delivered' : o.status === 'pending' ? 'Awaiting verified payment' : o.status === 'error' ? 'Checkout could not be created' : 'Creating checkout'} · {new Date(o.created_at).toLocaleDateString()}</div></div>
        {o.status === 'fulfilled' && o.sku === 'cloudflare-art-retries' && <div className="row-sub" data-testid={`text-artwork-retry-pack-${o.id}`}>
          Added {o.result?.artwork_retry_credits ?? 5 * o.quantity} artwork retry credits to your account.
        </div>}
        {o.status === 'fulfilled' && o.sku === 'coins-20000' && o.result?.bonus_coins && <div className="row-sub" data-testid={`text-coin-bonus-${o.id}`}>
          Includes {o.result.bonus_coins.toLocaleString()} bonus coins.
        </div>}
        {o.status === 'fulfilled' && o.sku.startsWith('fusion-cells-') && o.result?.bonus_fusion_cells && <div className="row-sub" data-testid={`text-fusion-cell-bonus-${o.id}`}>
          <FusionCellIcon size={15} /> Includes {o.result.bonus_fusion_cells} bonus Fusion Cells.
        </div>}
        {o.status === 'fulfilled' && o.sku.startsWith('coin-shield-') && o.result?.bonus_coin_shields && <div className="row-sub" data-testid={`text-coin-shield-bonus-${o.id}`}>
          Includes {o.result.bonus_coin_shields} bonus Coin Shields.
        </div>}
        {o.status === 'pending' && <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}><button className="btn secondary" disabled={!!busy} onClick={() => void verify(o.id)}>Check payment</button>{o.checkout_url && <a className="btn ghost" href={o.checkout_url} target="_blank" rel="noopener noreferrer">Resume checkout</a>}</div>}
        {o.status === 'fulfilled' && o.sku === 'daily-spin-paid' && o.result?.daily_spin_rewards && <PaidSpinHistory results={o.result.daily_spin_rewards} orderId={o.id} animate={revealSpinOrderId === o.id} />}
        {o.status === 'fulfilled' && o.sku === 'mythic-fusion' && o.result?.mythic_fusion && <div className="row-sub" data-testid={`text-mythic-fusion-${o.id}`}>
          Fusion awarded: <b>{o.result.mythic_fusion.name}</b> · Air / Earth / Water · Power {o.result.mythic_fusion.power}. Set its art in Collection; public shared art is subject to review.
        </div>}
        {o.status === 'fulfilled' && o.sku === 'mythic-fusion' && o.result?.mythic_fusion_pending && <div className="row-sub" role="status">
          Payment was verified; the fusion is waiting for an eligible undiscovered Mythic recipe. Retry when the catalog has an available recipe.
          <button className="text-link" type="button" disabled={!!busy} onClick={() => void verify(o.id)}>Retry reward delivery</button>
        </div>}
        {o.status === 'fulfilled' && o.sku === 'devotional-pack-30' && o.result?.devotional_pack_expires_at && <div className="row-sub" data-testid={`text-devotional-pack-${o.id}`}>
          Your pack is active in the Bible Hub. Up to 10 credits are added each Eastern day; unused credits carry over until {new Date(o.result.devotional_pack_expires_at).toLocaleString('en-US', { timeZone: 'America/New_York', dateStyle: 'medium', timeStyle: 'short' })} Eastern.
        </div>}
        {o.status === 'fulfilled' && o.sku === 'supporter-30' && o.result?.supporter_fusion && <div className="row-sub" data-testid={`text-supporter-fusion-${o.id}`}>
          Fusion awarded: <b>{o.result.supporter_fusion.name}</b> · Air / Earth / Water · Power {o.result.supporter_fusion.power}. Set its art in Collection; public shared art is subject to review.
        </div>}
        {o.status === 'fulfilled' && o.sku === 'supporter-30' && o.result?.supporter_avatar_cosmetic && <div className="row-sub" data-testid={`text-supporter-cosmetic-${o.id}`}>
          Animated avatar cosmetic {o.result.supporter_avatar_cosmetic.already_owned ? 'already owned' : 'unlocked'}: <b>{o.result.supporter_avatar_cosmetic.name}</b>.
        </div>}
        {o.status === 'fulfilled' && o.sku === 'supporter-30' && o.result?.supporter_username_effect && <div className="row-sub" data-testid={`text-supporter-username-effect-${o.id}`}>
          30-day username effect: <b>{o.result.supporter_username_effect.name}</b> · active through {new Date(o.result.supporter_username_effect.expires_at).toLocaleDateString()}.
        </div>}
      </div>)}
      {store?.vouchers.map(v => <div className="eco-row" key={v.id}><div className="row-main"><div className="row-title">{v.name || 'Custom-card voucher'} · {v.status}</div>{v.admin_note && <p className="row-sub">{v.admin_note}</p>}</div>{['available', 'rejected'].includes(v.status) && <Link href="/ranked#custom-card" className="btn secondary" data-testid="link-paid-voucher-proposal">Create PG proposal</Link>}</div>)}
      <p className="row-sub"><a href="https://whop.com" target="_blank" rel="noopener noreferrer" className="text-link">View receipts in your Whop account</a></p>
    </section>
    <CustomTrophyVoucherSection
      vouchers={store?.trophy_vouchers ?? []}
      notify={(text, tone) => tone === 'error' ? setError(text) : setNotice(text)}
      onRefresh={() => { void load(); }}
    />
    <section className="soft-panel ps-rules" data-testid="panel-store-rules">
      <div className="eyebrow">Purchase information</div>
        <p className="row-sub" id="checkout-reason">Confirm both purchase statements to enable configured items. Paid Daily Spinner spins are available only while their published offer is enabled.</p>
      <div className="ps-flags">
        <div className="ps-flag" data-testid="status-payments">Payments<b>{store?.connected ? 'Whop' : 'Checking / unavailable'}</b></div>
        <div className="ps-flag" data-testid="status-renewal">Renewal<b>One-time purchases only</b></div>
          <div className="ps-flag" data-testid="status-odds">Paid Daily Spinner<b>{store?.randomized_enabled ? 'Published offer active' : 'Disabled'}</b></div>
          <div className="ps-flag" data-testid="status-supporter-pack">Supporter Pack<b>{store?.offers.some((o) => o.sku === 'supporter-30') ? 'Available' : 'Unavailable'}</b></div>
          <div className="ps-flag" data-testid="status-mythic-fusion">Random Undiscovered Triple-Element Mythic Fusion<b>{store?.offers.some((o) => o.sku === 'mythic-fusion') ? 'Available' : 'Unavailable'}</b></div>
         <div className="ps-flag" data-testid="status-eligibility">Age<b>Whop minimum; local law applies</b></div>
         <div className="ps-flag" data-testid="status-country">Countries<b>Whop-supported only</b></div>
      </div>
      <ul>
        <li>Paid Mythical and triple-element fusions can affect Simple Mode, since every Mythic adds a point and decks allow up to 2 triple-element cards.</li>
          <li>Coin Shield drops are 2% from Wild, elemental, and Fusion crates; 3% from Epic crates; and 5% from Mythic and Mythic+ crates. Completed Care Den explorations and raid awards remain 5%. One shield prevents one minigame coin loss; shields do not protect purchases, trades, or wagers already placed.</li>
          <li>Paid Daily Spinner spins have six equal category chances (1 in 6 each). Every fifth paid spin across all orders also grants one separate random Mythic card, in addition to that spin’s usual result. The Mythic bonus may be a duplicate. If no eligible unowned Variant remains, the Variant result grants one Variant Token.</li>
          <li>Randomized rewards, including the Supporter Pack, paid Daily Spinner, and Random Undiscovered Triple-Element Mythic Fusion, are described in <Link href="/odds#supporter-pack" className="text-link">Reward odds</Link>.</li>
          <li>Whop’s minimum age is 13 or the higher local minimum; buyers aged 13–17 need a parent or guardian’s review and agreement. Whop checkout enforces its supported-country and sanctions restrictions; local laws still apply.</li>
        <li>Paid Daily Spinner spins, the Supporter Pack, and Random Undiscovered Triple-Element Mythic Fusions are sold only when the corresponding offer is enabled and its reward pool is available.</li>
         <li>The Supporter Pack, when available, includes a fixed 2,000-coin daily claim for 30 days. Unclaimed daily amounts are sent as claimable Inbox gifts after each Eastern day ends. Admin-granted 30-day Supporter access enables the daily claim and missed-claim recovery, but is not a Pack contents grant.</li>
         <li>Multi-item purchases are charged at the full per-pack price. Coin orders add a bonus of 5% per additional pack, up to 25%. Fusion Cell and Coin Shield orders add +1 item for 2–3 packs, +3 for 4–6, and +5 for 7–10.</li>
      </ul>
    </section>
  </div>;
}
