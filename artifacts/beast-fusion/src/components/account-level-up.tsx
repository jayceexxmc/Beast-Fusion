import { useMemo } from 'react';
import { createPortal } from 'react-dom';
import { ArrowRight, Coins, Gift, Sparkles, Ticket } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Link } from 'wouter';
import { PlayerAvatar } from '@/components/player-avatar';
import { RewardCardPreview } from '@/components/reward-card-preview';
import { SpecimenCard } from '@/components/specimen-card';
import { accountLevelCoinsGained } from '@/lib/account-level-coins';
import { collectionCardTypeLabel } from '@/lib/collection-card-label';
import type { CardRecord } from '@/lib/beast-db';
import type { LevelRewardReceipt } from '@/lib/level-rewards';
import './account-level-up.css';

type LevelUpNotice = { from: number; to: number; username: string; rewards: LevelRewardReceipt[]; visualsUnavailable: boolean };
type RewardKind = 'coins' | 'cosmetic' | 'card' | 'voucher';
type RewardItem = { key: string; kind: RewardKind; label: string };

function rewardsForLevelRange(from: number, to: number): RewardItem[] {
  const levelsGained = Math.max(0, to - from);
  if (!levelsGained) return [];

  let vouchers = 0;
  for (let level = from + 1; level <= to; level += 1) {
    const cycleLevel = level % 50;
    if (cycleLevel === 0) vouchers += 1;
  }

  const rewards: RewardItem[] = [
    { key: 'coins', kind: 'coins', label: `+${accountLevelCoinsGained(from, to).toLocaleString()} coins` },
  ];
  if (vouchers) rewards.push({
    key: 'voucher',
    kind: 'voucher',
    label: `${vouchers > 1 ? `${vouchers} ` : ''}custom-card voucher${vouchers > 1 ? 's' : ''}`,
  });
  return rewards;
}

const GOLD = ['#fff4b8', '#f4cf59', '#e9a928', '#fff0a0', '#d9951b'];

function LevelUpRewardCard({ card, level, autoOpen = false }: { card: CardRecord; level: number; autoOpen?: boolean }) {
  const details = (testId: string) => <div className="specimen-detail" data-testid={testId}>{collectionCardTypeLabel(card)}</div>;
  return <div className="account-levelup-earned-card" data-testid={`level-up-earned-card-${level}`}>
    <RewardCardPreview
      item={card}
      className="account-levelup-card-preview-trigger"
      testId={`button-level-up-card-preview-${level}`}
      autoOpen={autoOpen}
      showComplexAbilityFooter={Boolean(card.complex_ability_id)}
      largePreview={<SpecimenCard
        item={card}
        details={details(`text-level-up-card-type-ability-large-${level}`)}
        artFit="cover"
        effectQuality="full"
        testId={`level-up-card-large-${level}`}
      />}
    >
      <SpecimenCard
        item={card}
        details={details(`text-level-up-card-type-ability-${level}`)}
        artFit="cover"
        effectQuality="full"
        testId={`level-up-card-art-${level}`}
      />
    </RewardCardPreview>
    <span>Level {level} card</span>
  </div>;
}

function celebrationBits() {
  return Array.from({ length: 74 }, (_, index) => {
    const wave = (seed: number) => (Math.sin((index + 1) * seed) + 1) / 2;
    return {
      left: `${(wave(12.9898) * 100).toFixed(1)}%`,
      delay: `${(wave(78.233) * 1.6).toFixed(2)}s`,
      duration: `${(3.2 + wave(4.4) * 2.5).toFixed(2)}s`,
      drift: `${Math.round((wave(9.1) - 0.5) * 22)}vw`,
      spin: `${Math.round(360 + wave(5.3) * 720)}deg`,
      color: GOLD[index % GOLD.length],
      wide: index % 4 === 0,
    };
  });
}

export function AccountLevelUpPopup({ notice, onClose }: { notice: LevelUpNotice | null; onClose: () => void }) {
  const pieces = useMemo(celebrationBits, []);
  const rewards = useMemo(
    () => notice ? rewardsForLevelRange(notice.from, notice.to) : [],
    [notice?.from, notice?.to],
  );
  const earnedVisuals = notice?.rewards.filter((reward) => reward.status === 'awarded' && (reward.kind === 'avatar' || reward.kind === 'card')) ?? [];
  const firstVariantReward = earnedVisuals.find((reward) =>
    reward.kind === 'card' && Boolean(reward.card?.variant_id || reward.card?.variant_label),
  );
  const autoOpenVariantLevel = firstVariantReward?.kind === 'card' ? firstVariantReward.level : null;
  return <Dialog open={Boolean(notice)} onOpenChange={(open) => { if (!open) onClose(); }}>
    {notice && createPortal(<div className="account-levelup-confetti" aria-hidden="true" data-testid="level-up-confetti">
      {pieces.map((piece, index) => <i
        key={index}
        className={piece.wide ? 'wide' : ''}
        style={{
          left: piece.left,
          background: piece.color,
          animationDelay: piece.delay,
          animationDuration: piece.duration,
          ['--level-drift' as string]: piece.drift,
          ['--level-spin' as string]: piece.spin,
        }}
      />)}
    </div>, document.body)}
    <DialogContent
      className="account-levelup-dialog"
      overlayClassName="account-levelup-overlay"
      aria-describedby="account-levelup-description"
      data-testid="dialog-account-level-up"
    >
      <div className="account-levelup-medallion" aria-hidden="true"><Sparkles size={33} /></div>
      <p className="account-levelup-eyebrow">Field researcher milestone</p>
      <DialogTitle className="account-levelup-title">LEVEL UP!</DialogTitle>
      {notice && <div className="account-levelup-count" aria-label={`Level ${notice.from} to level ${notice.to}`}>
        <span>LEVEL {notice.from}</span>
        <ArrowRight size={28} aria-hidden="true" />
        <strong key={notice.to}>{notice.to}</strong>
      </div>}
      <DialogDescription id="account-levelup-description" className="account-levelup-copy">
        {notice && <><strong>{notice.username}</strong>, your progress is saved. Welcome to level {notice.to}.</>}
      </DialogDescription>
      {rewards.length > 0 && <section className="account-levelup-rewards" aria-label="Rewards earned" data-testid="level-up-rewards">
        <p className="account-levelup-rewards-title">REWARDS EARNED</p>
        <div className="account-levelup-rewards-list" role="list">
          {rewards.map((reward) => {
            const Icon = reward.kind === 'coins' ? Coins : reward.kind === 'voucher' ? Ticket : Gift;
            return <span className={`account-levelup-reward ${reward.kind}`} role="listitem" key={reward.key}>
              <Icon size={14} aria-hidden="true" />{reward.label}
            </span>;
          })}
        </div>
      </section>}
      {earnedVisuals.length > 0 && <section className="account-levelup-earned" aria-label="Cards and avatar styles earned" data-testid="level-up-earned-visuals">
        <p className="account-levelup-rewards-title">NEW CARDS &amp; AVATAR STYLES</p>
        <div className="account-levelup-earned-grid">
          {earnedVisuals.map((reward) => {
            if (reward.kind === 'card') {
              return reward.card
                ? <LevelUpRewardCard
                  card={reward.card}
                  level={reward.level}
                  autoOpen={reward.level === autoOpenVariantLevel}
                  key={`card-${reward.level}`}
                />
                : <div className="account-levelup-earned-card" key={`card-${reward.level}`} data-testid={`level-up-earned-card-${reward.level}`}>
                  <div className="account-levelup-earned-placeholder"><Gift size={20} /> Card reward · level {reward.level}</div>
                  <span>Level {reward.level} card</span>
                </div>;
            }
            if (reward.kind !== 'avatar') return null;
            return <div className="account-levelup-earned-cosmetic" key={`avatar-${reward.level}`} data-testid={`level-up-earned-cosmetic-${reward.level}`}>
              <PlayerAvatar
                name={notice?.username ?? 'Explorer'}
                borderKey={reward.cosmetic_type === 'border' ? reward.cosmetic_key : null}
                hatKey={reward.cosmetic_type === 'hat' ? reward.cosmetic_key : null}
                size={54}
                decorative
              />
              <div><strong>{reward.cosmetic_name ?? 'Avatar style'}</strong><span>Level {reward.level} · {reward.cosmetic_type === 'border' ? 'Avatar border' : 'Avatar hat'}</span></div>
            </div>;
          })}
        </div>
      </section>}
      {notice?.visualsUnavailable && <p className="account-levelup-visual-error" role="status" data-testid="text-level-up-visuals-error">
        Your reward previews could not be loaded. <Link href="/levels" onClick={onClose}>Open Level Rewards</Link> to review your cards and avatar styles.
      </p>}
      <button type="button" className="account-levelup-continue" onClick={onClose} data-testid="button-level-up-continue">
        Continue
      </button>
    </DialogContent>
  </Dialog>;
}
