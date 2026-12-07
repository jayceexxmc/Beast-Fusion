import { useCallback, useEffect, useState } from 'react';
import { Check, Clock3, RefreshCw, RotateCcw, Send, Sparkles } from 'lucide-react';
import {
  loadTrophyWarsEvolutionAftercare,
  revertTrophyWarsEvolution,
  submitTrophyWarsEvolutionRemake,
  type TrophyWarsEvolutionAftercareItem,
  type TrophyWarsEvolutionRemakeReason,
} from '@/lib/trophy-wars-db';

const REMAKE_REASONS: { value: TrophyWarsEvolutionRemakeReason; label: string }[] = [
  { value: 'prompt_mismatch', label: 'The art did not match my prompt' },
  { value: 'visible_art_issues', label: 'The art has visible errors' },
  { value: 'different_design', label: 'I would like a different design' },
];

const REMAKE_STATUS: Record<TrophyWarsEvolutionAftercareItem['remake_request'] extends infer T
  ? T extends { status: infer S } ? S & string : never
  : never, string> = {
  pending: 'Waiting for an admin',
  in_progress: 'An admin is working on it',
  completed: 'The shared trophy art was remade',
  declined: 'The request was declined',
  cancelled: 'The request was cancelled',
};

type Props = {
  notify: (text: string, tone?: 'error' | 'success') => void;
  onChanged?: () => void;
};

export function TrophyWarsEvolutionAftercare({ notify, onChanged }: Props) {
  const [items, setItems] = useState<TrophyWarsEvolutionAftercareItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState('');
  const [confirmId, setConfirmId] = useState('');
  const [reasons, setReasons] = useState<Record<string, TrophyWarsEvolutionRemakeReason>>({});

  const reload = useCallback(async () => {
    setError('');
    try {
      setItems(await loadTrophyWarsEvolutionAftercare());
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not load your trophy evolutions.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void reload(); }, [reload]);

  const revert = async (item: TrophyWarsEvolutionAftercareItem) => {
    setBusyId(item.upgrade_request_id);
    setError('');
    try {
      const result = await revertTrophyWarsEvolution(item.upgrade_request_id);
      const amount = result.coins_refunded ?? item.evolution_fee;
      notify(
        result.already_applied
          ? 'This trophy evolution was already reverted.'
          : `${item.trophy_name} was reverted. Your original trophy and ${amount.toLocaleString()} coins were returned.`,
        'success',
      );
      setConfirmId('');
      await reload();
      onChanged?.();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not revert this trophy evolution.');
    } finally {
      setBusyId('');
    }
  };

  const requestRemake = async (item: TrophyWarsEvolutionAftercareItem) => {
    setBusyId(item.upgrade_request_id);
    setError('');
    try {
      await submitTrophyWarsEvolutionRemake(
        item.upgrade_request_id,
        reasons[item.upgrade_request_id] ?? 'prompt_mismatch',
      );
      notify('Your trophy remake request was sent to the admins.', 'success');
      await reload();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not send the remake request.');
    } finally {
      setBusyId('');
    }
  };

  return <section className="tw-aftercare" aria-labelledby="tw-aftercare-title" data-testid="trophy-wars-evolution-aftercare">
    <div className="tw-aftercare-heading">
      <div className="tw-intro-mark"><RotateCcw size={17} /></div>
      <div>
        <h4 id="tw-aftercare-title">Already evolved trophies</h4>
        <p>Undo an evolution or ask an admin to remake its art.</p>
      </div>
    </div>
    {loading && <p className="tw-upgrade-empty">Loading your completed evolutions…</p>}
    {!loading && !items.length && <p className="tw-upgrade-empty">Your completed Trophy Wars evolutions will appear here.</p>}
    {error && <p className="tw-aftercare-error" role="alert">{error}</p>}
    {items.map((item) => {
      const remake = item.remake_request;
      const requestOpen = remake?.status === 'pending' || remake?.status === 'in_progress';
      const hasCopy = item.owned_quantity > 0;
      return <article className="tw-aftercare-card" key={item.upgrade_request_id} data-testid={`evolution-aftercare-${item.upgrade_request_id}`}>
        <div className="tw-aftercare-trophy">
          {item.trophy_image_url && <img src={item.trophy_image_url} alt="" />}
          <div>
            <strong>{item.trophy_name}</strong>
            <small>From {item.source_trophy_name} · {item.source_form} copy</small>
            {item.owned_quantity > 0 && <small>{item.owned_quantity} evolved {item.owned_quantity === 1 ? 'copy' : 'copies'} owned</small>}
          </div>
        </div>

        {confirmId === item.upgrade_request_id ? <div className="tw-aftercare-confirm">
          <p>We’ll remove one standard copy, return the original {item.source_form} trophy copy, and refund the original evolution fee of {item.evolution_fee.toLocaleString()} coins. The public evolved trophy stays available to other players. Its earned XP and level milestone are preserved.</p>
          <div className="tw-upgrade-actions">
            <button type="button" className="tw-button tw-button-danger"
              onClick={() => void revert(item)} disabled={busyId === item.upgrade_request_id}>
              <RotateCcw size={15} />{busyId === item.upgrade_request_id ? 'Reverting…' : 'Confirm revert'}
            </button>
            <button type="button" className="tw-button" onClick={() => setConfirmId('')}
              disabled={busyId === item.upgrade_request_id}>Keep this evolution</button>
          </div>
        </div> : <div className="tw-aftercare-actions">
          {item.can_revert
            ? <button type="button" className="tw-button" onClick={() => setConfirmId(item.upgrade_request_id)}
                disabled={Boolean(busyId)} data-testid={`button-prepare-revert-${item.upgrade_request_id}`}>
                <RotateCcw size={15} />Revert · refund {item.evolution_fee.toLocaleString()} coins
              </button>
            : item.revert_block_reason && <p className="tw-aftercare-muted">{item.revert_block_reason}</p>}

          {remake && <div className={`tw-aftercare-status tw-aftercare-status-${remake.status}`}>
            {remake.status === 'completed' ? <Check size={15} /> : <Clock3 size={15} />}
            <span><strong>{REMAKE_STATUS[remake.status]}</strong>
              <small>{REMAKE_REASONS.find((reason) => reason.value === remake.reason)?.label}
                {remake.admin_note ? ` · ${remake.admin_note}` : ''}</small>
            </span>
          </div>}

          {hasCopy && !requestOpen && <>
            <label className="tw-field tw-aftercare-reason">
              <span>Ask an admin for a remake</span>
              <select
                value={reasons[item.upgrade_request_id] ?? 'prompt_mismatch'}
                onChange={(event) => setReasons((current) => ({
                  ...current,
                  [item.upgrade_request_id]: event.target.value as TrophyWarsEvolutionRemakeReason,
                }))}
                disabled={Boolean(busyId)}
              >
                {REMAKE_REASONS.map((reason) => <option key={reason.value} value={reason.value}>{reason.label}</option>)}
              </select>
            </label>
            <p className="tw-aftercare-muted">An admin can replace the art on this public trophy. The replacement will be visible to everyone who owns it.</p>
            <button type="button" className="tw-button" onClick={() => void requestRemake(item)}
              disabled={Boolean(busyId)} data-testid={`button-request-remake-${item.upgrade_request_id}`}>
              <Send size={15} />{busyId === item.upgrade_request_id ? 'Sending…' : 'Send remake request'}
            </button>
          </>}
        </div>}
      </article>;
    })}
    <p className="tw-aftercare-footnote"><Sparkles size={13} /> A revert is one-time per evolution and cannot be undone.</p>
  </section>;
}
