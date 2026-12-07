import { useEffect, useMemo, useState } from 'react';
import { bestiaryCatalog, type BestiaryEntry } from '@/lib/economy-db';
import type { CardRecord } from '@/lib/beast-db';
import type { InboxBfaGradeResult, InboxGift, InboxMessage } from '@/lib/inbox-db';
import { BfaGradeSeal, type BfaGradeCardSnapshot } from './bfa-grade-seal';
import { BfaGradeCropEditor } from './bfa-grade-crop-editor';
import { RewardCardPreview } from '@/components/reward-card-preview';
import { SpecimenCard, type SpecimenLike } from '@/components/specimen-card';
import './inbox-card-rewards.css';

type CardRewardPreview = { item: SpecimenLike; label: string; key: string };

function asSpecimen(raw: Partial<CardRecord> | BestiaryEntry, finish: InboxGift['finish'] = 'standard'): SpecimenLike | null {
  if (!raw.id || !raw.name || !raw.element || typeof raw.power !== 'number') return null;
  return {
    id: raw.id,
    owner_id: 'owner_id' in raw ? raw.owner_id : undefined,
    name: ('shared_name' in raw && raw.shared_name) || raw.name,
    element: raw.element,
    secondary_element: raw.secondary_element,
    tertiary_element: raw.tertiary_element,
    rarity: raw.rarity,
    category: raw.category ?? 'Animal',
    species: raw.species,
    scientific_name: 'scientific_name' in raw ? raw.scientific_name : undefined,
    art_seed: raw.art_seed,
    power: raw.power,
    image_path: 'image_path' in raw ? raw.image_path : null,
    shared_image_path: raw.shared_image_path,
    is_golden: finish === 'golden',
    is_monochrome: finish === 'monochrome',
    crop_x: 'crop_x' in raw ? raw.crop_x : null,
    crop_y: 'crop_y' in raw ? raw.crop_y : null,
    cosmetics: 'cosmetics' in raw ? raw.cosmetics : undefined,
  };
}

function byCatalogId(cards: CardRecord[], catalogId?: string | null, finish: InboxGift['finish'] = 'standard') {
  return catalogId ? cards.find(card => card.source_catalog_id === catalogId
    && !!card.is_golden === (finish === 'golden')
    && !!card.is_monochrome === (finish === 'monochrome')) : undefined;
}

function cardGiftItems(message: InboxMessage): InboxGift[] {
  return (message.rewards?.gifts ?? message.gifts).filter(gift => gift.kind === 'card' && !!gift.key);
}

export function InboxCardRewards({ message, cards }: { message: InboxMessage; cards: CardRecord[] }) {
  const gifts = cardGiftItems(message);
  const mythics = message.rewards?.mythic_cards ?? [];
  const weeklyUnownedCard = message.rewards?.weekly_unowned_card;
  const leagueCard = message.rewards?.league_reward?.kind === 'card' ? message.rewards.league_reward.card : null;
  const randomCardGift = !message.claimed_at && message.gifts.some(gift =>
    gift.kind === 'youknow_mythic' || gift.kind === 'minigame_weekly_mythic' || gift.kind === 'minigame_weekly_unowned_card' || gift.kind === 'minigame_league_card');

  const lookupTargets = useMemo(() => {
    const targets = new Map<string, string>();
    for (const gift of gifts) if (gift.key && gift.name) targets.set(gift.key, gift.name);
    for (const card of mythics) {
      if (card.source_catalog_id && card.name) targets.set(card.source_catalog_id, card.name);
    }
    if (leagueCard?.source_catalog_id && leagueCard.name) targets.set(leagueCard.source_catalog_id, leagueCard.name);
    return [...targets].map(([id, name]) => ({ id, name }));
  }, [message.id, gifts, mythics, leagueCard]);

  const lookupKey = JSON.stringify(lookupTargets);
  const [catalogCards, setCatalogCards] = useState<Record<string, BestiaryEntry>>({});
  const [loading, setLoading] = useState(false);
  const [lookupError, setLookupError] = useState('');

  useEffect(() => {
    let live = true;
    if (!lookupTargets.length) {
      setCatalogCards({});
      setLookupError('');
      setLoading(false);
      return () => { live = false; };
    }
    setLoading(true);
    setLookupError('');
    void Promise.all(lookupTargets.map(async target => {
      const result = await bestiaryCatalog({ kind: 'animal', search: target.name, page: 0, pageSize: 40 });
      return [target.id, result.entries.find(entry => entry.id === target.id)] as const;
    })).then(results => {
      if (!live) return;
      setCatalogCards(Object.fromEntries(results.filter((entry): entry is readonly [string, BestiaryEntry] => !!entry[1])));
    }).catch(() => {
      if (live) setLookupError('Some card previews could not load. Refresh the Inbox to try again.');
    }).finally(() => {
      if (live) setLoading(false);
    });
    return () => { live = false; };
  }, [lookupKey]);

  const previews: CardRewardPreview[] = [];
  for (const gift of gifts) {
    const owned = byCatalogId(cards, gift.key, gift.finish);
    const raw = owned ?? catalogCards[gift.key!];
    const item = raw ? asSpecimen(raw, gift.finish) : null;
    if (item) {
      const finishLabel = gift.finish && gift.finish !== 'standard' ? `${gift.finish[0].toUpperCase()}${gift.finish.slice(1)} · ` : '';
      previews.push({ item, label: `${finishLabel}Inbox gift · ${gift.quantity.toLocaleString()} ${gift.quantity === 1 ? 'copy' : 'copies'}`, key: `gift-${gift.key}-${gift.finish ?? 'standard'}` });
    }
  }

  for (const [index, reward] of mythics.entries()) {
    const owned = cards.find(card => card.id === reward.id) ?? byCatalogId(cards, reward.source_catalog_id);
    const item = (owned && asSpecimen(owned)) ?? asSpecimen(reward);
    if (item) previews.push({ item, label: `Mythic reward · ${reward.copies && reward.copies > 1 ? `${reward.copies} copies owned` : 'added to collection'}`, key: `mythic-${reward.id}-${index}` });
  }

  if (weeklyUnownedCard) {
    const owned = cards.find(card => card.id === weeklyUnownedCard.id)
      ?? byCatalogId(cards, weeklyUnownedCard.source_catalog_id);
    const item = (owned && asSpecimen(owned)) ?? asSpecimen(weeklyUnownedCard);
    if (item) previews.push({ item, label: 'Weekly reward · new card added to your collection', key: `weekly-unowned-${weeklyUnownedCard.id}` });
  }

  if (leagueCard) {
    const owned = cards.find(card => card.id === leagueCard.id) ?? byCatalogId(cards, leagueCard.source_catalog_id);
    const item = (owned && asSpecimen(owned)) ?? asSpecimen(leagueCard);
    if (item) previews.push({ item, label: `Monthly league reward · ${message.rewards?.league_reward?.rarity ?? 'card'}`, key: `league-${leagueCard.id ?? leagueCard.source_catalog_id ?? leagueCard.name}` });
  }

  if (!gifts.length && !mythics.length && !weeklyUnownedCard && !leagueCard && !randomCardGift) return null;

  return <section className="inbox-card-rewards" data-testid="panel-inbox-card-previews">
    <div className="eyebrow">Card rewards</div>
    {previews.length > 0
      ? <div className="inbox-card-rewards__grid">
        {previews.map(({ item, label, key }, index) => <RewardCardPreview key={key} item={item} className="inbox-card-rewards__preview" testId={`button-inbox-card-preview-${index}`}>
          <SpecimenCard item={item} status={label} delay={index * 60} testId={`card-inbox-reward-${index}`} />
        </RewardCardPreview>)}
      </div>
      : loading
        ? <p className="row-sub">Loading card preview…</p>
        : gifts.length > 0
          ? <p className="row-sub">This card preview is unavailable right now. The card gift is still attached to this message.</p>
          : randomCardGift
            ? <p className="row-sub">Claim this message to reveal your random card reward.</p>
            : message.claimed_at
              ? <p className="row-sub">Your card reward is saved in your collection.</p>
              : null}
    {lookupError && <p className="row-sub inbox-card-rewards__error" role="status">{lookupError}</p>}
  </section>;
}

export function InboxBfaGradeResultPreview({ result, cards }: { result: InboxBfaGradeResult; cards: CardRecord[] }) {
  const owned = cards.find(card => card.id === result.card_id);
  const raw = owned ?? result.card;
  const item = raw ? asSpecimen(raw) : null;
  const label = `BFA grade ${result.grade}/10${result.is_regrade ? ' · one-time regrade' : ''}`;

  return <section className="inbox-bfa-grade-result" data-testid="panel-inbox-bfa-result">
    <div className="eyebrow">Your card’s BFA result</div>
     {item
      ? <div className="inbox-card-rewards__grid">
          <RewardCardPreview
            item={item}
            className="inbox-card-rewards__preview inbox-bfa-grade-result__preview"
            testId="button-inbox-bfa-card-preview"
            largePreview={raw?.name
              ? <BfaGradeCropEditor card={raw as BfaGradeCardSnapshot} grade={result.grade} testId={`large-preview-bfa-grade-${result.card_id}`} />
              : <SpecimenCard item={item} status={label} testId={`large-preview-bfa-grade-${result.card_id}`} />}
          >
             {raw?.name
               ? <BfaGradeSeal card={raw as BfaGradeCardSnapshot} grade={result.grade} testId="card-inbox-bfa-result" />
               : <SpecimenCard item={item} status={label} testId="card-inbox-bfa-result" />}
          </RewardCardPreview>
        </div>
      : <p data-testid="text-inbox-bfa-card-unavailable">The card preview is unavailable, but your BFA grade is saved in your Collection.</p>}
    <p><strong>{label}.</strong> The graded copy is saved in your Collection.</p>
  </section>;
}
