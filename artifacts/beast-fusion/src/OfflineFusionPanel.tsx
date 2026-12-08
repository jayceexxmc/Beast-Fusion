import { useEffect, useMemo, useState } from 'react';
import type {
  OfflineDataProvider,
  OfflineFusionCreateReceipt,
  OfflineFusionIngredient,
  OfflineSaveSlot,
} from './lib/data-providers/contracts';
import {
  OFFLINE_FUSION_ELEMENTS,
  OfflineFusionDuplicateRecipeError,
  type OfflineFusionElement,
} from './lib/data-providers/offline-fusion';
import { fusionRarityOdds } from './lib/fusion-rarity';

type Props = {
  provider: OfflineDataProvider;
  slot: OfflineSaveSlot;
  revision: number;
  coinBalance: number;
  onCreated: () => void;
};

type ElementChoice = OfflineFusionElement | '';

function cardText(card: Record<string, unknown>, key: string, fallback = ''): string {
  return typeof card[key] === 'string' ? String(card[key]) : fallback;
}

function cardRarity(card: Record<string, unknown>): string {
  return cardText(card, 'rarity', 'common').toLowerCase();
}

function eligibleElements(cards: readonly OfflineFusionIngredient[]): OfflineFusionElement[] {
  return OFFLINE_FUSION_ELEMENTS.filter((element) => cards.some(({ card }) => (
    card.element === element
    || card.secondary_element === element
    || card.tertiary_element === element
  )));
}

function isAutomaticTripleMythic(cards: readonly OfflineFusionIngredient[]): boolean {
  if (cards.length !== 3 || !cards.every(({ card }) => cardRarity(card) === 'mythical')) return false;
  const primaries = cards.map(({ card }) => cardText(card, 'element'));
  return primaries.every((element) => OFFLINE_FUSION_ELEMENTS.includes(element as OfflineFusionElement))
    && new Set(primaries).size === 3;
}

export function OfflineFusionPanel({ provider, slot, revision, coinBalance, onCreated }: Props) {
  const [ingredients, setIngredients] = useState<OfflineFusionIngredient[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [element, setElement] = useState<ElementChoice>('Air');
  const [secondaryElement, setSecondaryElement] = useState<ElementChoice>('');
  const [tertiaryElement, setTertiaryElement] = useState<ElementChoice>('');
  const [power, setPower] = useState(5);
  const [mythicUpgrade, setMythicUpgrade] = useState(false);
  const [confirmDuplicate, setConfirmDuplicate] = useState(false);
  const [receipt, setReceipt] = useState<OfflineFusionCreateReceipt | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let live = true;
    setLoading(true);
    setError('');
    void provider.listFusionIngredients(slot.id).then((result) => {
      if (!live) return;
      setIngredients(result);
      setSelectedIds((current) => current.filter((id) => result.some((item) => item.card_id === id)).slice(0, 3));
    }).catch((cause: unknown) => {
      if (!live) return;
      setError(cause instanceof Error ? cause.message : 'Could not load local Fusion ingredients.');
    }).finally(() => {
      if (live) setLoading(false);
    });
    return () => { live = false; };
  }, [provider, slot.id, revision]);

  useEffect(() => {
    setSelectedIds([]);
    setReceipt(null);
    setConfirmDuplicate(false);
  }, [slot.id]);

  const selected = useMemo(
    () => selectedIds.map((id) => ingredients.find((ingredient) => ingredient.card_id === id))
      .filter((ingredient): ingredient is OfflineFusionIngredient => ingredient !== undefined),
    [ingredients, selectedIds],
  );
  const availableElements = useMemo(() => eligibleElements(selected), [selected]);
  const automaticTripleMythic = isAutomaticTripleMythic(selected);
  const outputElements = useMemo(() => {
    if (automaticTripleMythic) {
      const primaries = [...new Set(selected.map(({ card }) => cardText(card, 'element')))].sort();
      return {
        element: primaries[0] as ElementChoice,
        secondary: primaries[1] as ElementChoice,
        tertiary: primaries[2] as ElementChoice,
      };
    }
    const primary = availableElements.includes(element as OfflineFusionElement)
      ? element
      : availableElements[0] ?? '';
    const secondary = secondaryElement !== primary && availableElements.includes(secondaryElement as OfflineFusionElement)
      ? secondaryElement
      : '';
    const tertiary = selected.length === 3
      && secondary
      && tertiaryElement !== primary
      && tertiaryElement !== secondary
      && availableElements.includes(tertiaryElement as OfflineFusionElement)
      ? tertiaryElement
      : '';
    return { element: primary, secondary, tertiary };
  }, [automaticTripleMythic, availableElements, element, secondaryElement, selected, tertiaryElement]);

  const rarityOdds = useMemo(
    () => fusionRarityOdds(selected.map(({ card }) => cardRarity(card))),
    [selected],
  );
  const baseCost = selected.length * 1000;
  const upgradeCost = mythicUpgrade ? selected.length === 2 ? 5000 : selected.length === 3 ? 10000 : 0 : 0;
  const totalCost = baseCost + upgradeCost;
  const canCreate = !loading
    && !saving
    && (selected.length === 2 || selected.length === 3)
    && Boolean(outputElements.element)
    && (!outputElements.tertiary || Boolean(outputElements.secondary))
    && coinBalance >= totalCost;

  const toggleIngredient = (cardId: string) => {
    setError('');
    setConfirmDuplicate(false);
    setReceipt(null);
    setSelectedIds((current) => {
      if (current.includes(cardId)) return current.filter((id) => id !== cardId);
      if (current.length >= 3) return current;
      return [...current, cardId];
    });
  };

  const createFusion = async (confirmedDuplicate: boolean) => {
    if (!canCreate) return;
    setSaving(true);
    setError('');
    try {
      const result = await provider.createFusion({
        slotId: slot.id,
        requestId: globalThis.crypto.randomUUID(),
        parentCardIds: selected.map(({ card_id }) => card_id),
        element: outputElements.element,
        secondaryElement: outputElements.secondary || null,
        tertiaryElement: outputElements.tertiary || null,
        power,
        mythicUpgrade,
        confirmedDuplicate,
      });
      setReceipt(result);
      setConfirmDuplicate(false);
      setSelectedIds([]);
      onCreated();
    } catch (cause) {
      if (cause instanceof OfflineFusionDuplicateRecipeError) {
        setConfirmDuplicate(true);
      } else {
        setError(cause instanceof Error ? cause.message : 'Could not create this local Fusion.');
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="offline-fusion-panel" aria-labelledby="offline-fusion-title">
      <div className="offline-fusion-heading">
        <div>
          <p className="offline-eyebrow">Local only</p>
          <h3 id="offline-fusion-title">Create a Fusion</h3>
        </div>
        <span className="offline-fusion-wallet">{coinBalance.toLocaleString()} coins</span>
      </div>
      <p className="offline-muted">
        Choose two or three eligible Animals. One copy of each is used; any remaining copies stay in your collection.
      </p>
      <p className="offline-fusion-note">
        Offline Fusions get an automatic name and reuse the first ingredient’s bundled artwork. Custom name moderation,
        generated art, and Complex abilities need online services and are not included here.
      </p>

      {loading ? (
        <p className="offline-muted" role="status">Loading eligible Animals…</p>
      ) : ingredients.length === 0 ? (
        <p className="offline-muted">You need at least two ungraded copies of an eligible Animal to use it here.</p>
      ) : (
        <div className="offline-fusion-ingredients" aria-label="Choose Fusion ingredients">
          {ingredients.map((ingredient) => {
            const name = cardText(ingredient.card, 'name', 'Animal');
            const checked = selectedIds.includes(ingredient.card_id);
            return (
              <label className={`offline-fusion-ingredient ${checked ? 'is-selected' : ''}`} key={ingredient.card_id}>
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={!checked && selectedIds.length >= 3}
                  onChange={() => toggleIngredient(ingredient.card_id)}
                />
                <span className="offline-fusion-ingredient-copy">
                  <strong>{name}</strong>
                  <span>{cardRarity(ingredient.card)} · Power {String(ingredient.card.power ?? 0)}</span>
                  <span>{ingredient.ungradedCopies} ungraded copies</span>
                </span>
              </label>
            );
          })}
        </div>
      )}

      {selected.length > 0 && (
        <div className="offline-fusion-options">
          <div className="offline-fusion-fields">
            <label>
              Power
              <span className="offline-fusion-range-value">{power}</span>
              <input
                type="range"
                min="0"
                max="10"
                step="1"
                value={power}
                onChange={(event) => setPower(Number(event.currentTarget.value))}
              />
            </label>
            <label>
              Primary element
              <select
                value={outputElements.element}
                disabled={automaticTripleMythic || availableElements.length === 0}
                onChange={(event) => {
                  setElement(event.currentTarget.value as ElementChoice);
                  setConfirmDuplicate(false);
                }}
              >
                {availableElements.map((available) => <option key={available} value={available}>{available}</option>)}
              </select>
            </label>
            <label>
              Secondary element
              <select
                value={outputElements.secondary}
                disabled={automaticTripleMythic || selected.length < 2}
                onChange={(event) => {
                  setSecondaryElement(event.currentTarget.value as ElementChoice);
                  setConfirmDuplicate(false);
                }}
              >
                <option value="">None</option>
                {availableElements.filter((available) => available !== outputElements.element)
                  .map((available) => <option key={available} value={available}>{available}</option>)}
              </select>
            </label>
            <label>
              Third element
              <select
                value={outputElements.tertiary}
                disabled={automaticTripleMythic || selected.length < 3 || !outputElements.secondary}
                onChange={(event) => {
                  setTertiaryElement(event.currentTarget.value as ElementChoice);
                  setConfirmDuplicate(false);
                }}
              >
                <option value="">None</option>
                {availableElements.filter((available) => (
                  available !== outputElements.element && available !== outputElements.secondary
                )).map((available) => <option key={available} value={available}>{available}</option>)}
              </select>
            </label>
          </div>

          {automaticTripleMythic && (
            <p className="offline-fusion-auto-note">
              Three Mythical ingredients with different primary elements automatically create an Air, Earth, and Water Fusion.
            </p>
          )}

          <label className="offline-fusion-upgrade">
            <input
              type="checkbox"
              checked={mythicUpgrade}
              disabled={selected.length !== 2 && selected.length !== 3}
              onChange={(event) => {
                setMythicUpgrade(event.currentTarget.checked);
                setConfirmDuplicate(false);
              }}
            />
            Guarantee Mythical rarity
            <span>+{upgradeCost.toLocaleString()} coins</span>
          </label>

          <div className="offline-fusion-preview">
            <strong>Cost: {totalCost.toLocaleString()} coins</strong>
            <span>
              Account XP: {selected.length === 2 ? '80' : automaticTripleMythic ? '500' : '200'}
              {confirmDuplicate ? ' if you confirm this duplicate recipe' : ''}
            </span>
            <span>{automaticTripleMythic ? 'All three elements are set automatically.' : 'Select available elements from your ingredients.'}</span>
            {mythicUpgrade ? (
              <span>Result rarity: guaranteed Mythical</span>
            ) : (
              <span>
                Rarity chances: {rarityOdds.map(({ rarity, percentage }) => `${rarity} ${percentage.toFixed(2)}%`).join(' · ')}
              </span>
            )}
          </div>

          {confirmDuplicate && (
            <div className="offline-fusion-duplicate" role="alert">
              <p>This recipe already exists in this save. Creating it again grants 25 account XP.</p>
              <button type="button" disabled={saving || coinBalance < totalCost} onClick={() => void createFusion(true)}>
                {saving ? 'Creating…' : 'Create another anyway'}
              </button>
            </div>
          )}

          <button
            className="offline-fusion-create"
            type="button"
            disabled={!canCreate || confirmDuplicate}
            onClick={() => void createFusion(false)}
          >
            {saving ? 'Creating Fusion…' : 'Create local Fusion'}
          </button>
          {coinBalance < totalCost && <p className="offline-error">Not enough local coins for this Fusion.</p>}
        </div>
      )}

      {error && <p className="offline-error" role="alert">{error}</p>}
      {receipt && (
        <div className="offline-fusion-result" role="status">
          <strong>{cardText(receipt.card.card, 'name', 'New Fusion')} · {receipt.rarity}</strong>
          <span>
            Power {String(receipt.card.card.power ?? 0)} · Fusion Bonus +{receipt.fusionBonus}
          </span>
          <span>
            Spent {receipt.coinsSpent.toLocaleString()} coins · earned {receipt.accountXp} account XP
            {receipt.duplicateRecipe ? ' · duplicate recipe' : ''}
          </span>
        </div>
      )}
    </section>
  );
}
