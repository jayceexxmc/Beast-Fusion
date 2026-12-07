import { useRef, useState } from 'react';
import { playerErrorMessage } from '@/lib/player-message';
import { PetPillRejectedError, usePetPills } from '@/lib/raid-rooms-db';
import { petPillCostForLevels, petPillMaxLevelsAffordable } from '@/lib/pet-pill-policy';
import { ResourceItemArt } from '@/components/resource-item-art';

type Pending = { id: string; quantity: number };
type PetPillUseResult = { level: number; xp: number; pet_pills: number; quantity: number; pills_used?: number; already_applied?: boolean };
function readPending(key: string): Pending | null {
  try {
    const value = JSON.parse(sessionStorage.getItem(key) || 'null');
    if (value && /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i.test(value.id) && Number.isInteger(value.quantity) && value.quantity > 0 && value.quantity <= 100000) return value;
  } catch { /* Storage may be unavailable; in-memory retries still work. */ }
  return null;
}
export function PetPillPanel({ userId, cardId, level, count, disabled, onUsed }: { userId: string; cardId: string; level: number; count: number; disabled?: boolean; onUsed: (result: PetPillUseResult) => Promise<string | void> }) {
  const key = `bf:pet-pill:${userId}:${cardId}`;
  const [pending, setPending] = useState<Pending | null>(() => readPending(key));
  const [amount, setAmount] = useState(() => String(pending?.quantity ?? 1));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const inFlight = useRef(false);
  const maximum = petPillMaxLevelsAffordable(level, count);
  const quantity = Number(amount);
  const quantityIsInteger = Number.isSafeInteger(quantity) && quantity >= 1;
  const pillsRequired = quantityIsInteger ? petPillCostForLevels(level, quantity) : Number.POSITIVE_INFINITY;
  const valid = quantityIsInteger && quantity <= maximum && pillsRequired <= count;
  const nextLevelCost = petPillCostForLevels(level, 1);
  const remember = (value: Pending | null) => {
    setPending(value);
    try { if (value) sessionStorage.setItem(key, JSON.stringify(value)); else sessionStorage.removeItem(key); } catch { /* Preserve the in-memory request. */ }
  };
  const consume = async () => {
    if (inFlight.current || disabled || (!pending && !valid)) return;
    if (!pending && !window.confirm(`Use ${pillsRequired.toLocaleString()} Pet Pill${pillsRequired === 1 ? '' : 's'} for ${quantity.toLocaleString()} level${quantity === 1 ? '' : 's'}? Your pet keeps its current XP.`)) return;
    const request = pending ?? { id: crypto.randomUUID(), quantity };
    remember(request); inFlight.current = true; setBusy(true); setMessage('');
    try {
      const result = await usePetPills(cardId, request.quantity, request.id);
      remember(null); setAmount('1');
      const pillsUsed = result.pills_used ?? request.quantity;
      const success = `Used ${pillsUsed.toLocaleString()} Pet Pill${pillsUsed === 1 ? '' : 's'} for ${request.quantity.toLocaleString()} level${request.quantity === 1 ? '' : 's'}. Pet reached level ${result.level.toLocaleString()}. ${result.xp.toLocaleString()} XP carried forward. ${result.pet_pills.toLocaleString()} Pet Pills remaining.`;
      setMessage(success);
      try {
        const rewardSummary = await onUsed(result);
        if (rewardSummary) setMessage(`${success} ${rewardSummary}`);
      } catch { setMessage(`${success} Level rewards are still available to claim. Refresh the Care Den and use Claim level.`); }
    } catch (error) {
      if (error instanceof PetPillRejectedError) remember(null);
      setMessage(playerErrorMessage(error, 'Pet Pills could not be confirmed. Please try again.'));
    } finally { inFlight.current = false; setBusy(false); }
  };
  return <section className="care-odds pet-pill-panel" aria-label="Pet Pills" data-testid="pet-pill-panel">
    <div className="pet-pill-header">
      <h3 className="pet-pill-title"><ResourceItemArt kind="pet-pill" size={20} /> Pet Pills <span className="pet-pill-count" data-testid="text-pet-pill-count">{count.toLocaleString()} available</span></h3>
      <span className="pet-pill-rule">+1 pet level · +1 pill per 100-level band · XP stays</span>
    </div>
    <div className="pet-pill-controls">
      <label className="field pet-pill-quantity"><span>Levels to claim</span>
        <input type="number" inputMode="numeric" min={1} max={Math.max(1, maximum)} step={1} value={amount} disabled={disabled || busy || !!pending || maximum < 1} onChange={event => { setAmount(event.target.value); setMessage(''); }} data-testid="pet-pill-quantity" />
      </label>
      <button type="button" className="btn secondary" disabled={disabled || busy || !!pending || maximum < 1} onClick={() => { setAmount(String(maximum)); setMessage(''); }} data-testid="pet-pill-max">Max levels</button>
      <button type="button" className="btn secondary pet-pill-use" disabled={disabled || busy || (!pending && !valid)} onClick={() => void consume()} data-testid="pet-pill-use">{busy ? 'Using pills…' : pending ? `Retry ${pending.quantity.toLocaleString()} level${pending.quantity === 1 ? '' : 's'}` : `Use ${valid ? pillsRequired.toLocaleString() : '—'} Pet Pill${pillsRequired === 1 ? '' : 's'}`}</button>
    </div>
    {!pending && <p className="pet-pill-status" data-testid="text-pet-pill-cost">
      {Number.isFinite(nextLevelCost) && `Next level costs ${nextLevelCost.toLocaleString()} Pet Pill${nextLevelCost === 1 ? '' : 's'}.`}
      {quantityIsInteger && Number.isFinite(pillsRequired) && ` ${quantity.toLocaleString()} level${quantity === 1 ? '' : 's'} will cost ${pillsRequired.toLocaleString()} Pet Pill${pillsRequired === 1 ? '' : 's'}.`}
    </p>}
    {!pending && quantity > maximum && <p className="pet-pill-status" role="status">{maximum ? `You can claim up to ${maximum.toLocaleString()} levels with your available Pet Pills.` : count > 0 ? 'You do not have enough Pet Pills for the next level.' : 'No Pet Pills available.'}</p>}
    {pending && !busy && <p className="pet-pill-status" role="status">An earlier request is unconfirmed. Retry it before choosing a different quantity; it will not spend pills twice.</p>}
    {message && <p className="pet-pill-status" role="status">{message}</p>}
  </section>;
}
