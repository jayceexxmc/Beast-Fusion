import type { CrateOpeningProgress } from '@/components/economy-provider';
import { shouldReduceMotion } from '@/lib/motion-preference';
import './crate-batch-progress.css';

export function CrateBatchProgress({
  busy,
  progress,
  onResume,
  error,
  canRecover,
  onRecover,
  onRefresh,
  itemLabel = 'crate',
}: {
  busy: boolean;
  progress: CrateOpeningProgress | null;
  onResume?: () => void;
  error?: string;
  canRecover?: boolean;
  onRecover?: () => void;
  onRefresh?: () => void;
  itemLabel?: 'crate' | 'pack';
}) {
  if (!progress && !busy && !error) return null;
  const failed = progress?.failed ?? false;
  const total = progress?.total ?? 1;
  const completed = progress?.completed ?? 0;
  const percent = Math.min(100, Math.max(0, (completed / total) * 100));
  const reducingMotion = shouldReduceMotion();
  const itemPlural = `${itemLabel}s`;
  const description = failed
    ? `Opening paused after ${completed} of ${total} ${itemPlural}.`
    : busy && progress && completed >= total
      ? `Finishing your ${itemLabel} results…`
      : progress
        ? `Opening ${itemLabel} ${Math.min(completed + 1, total)} of ${total}…`
        : `Opening ${itemLabel}…`;

  return <div className={`notice cbp-notice${failed || error ? ' error' : ''}`} role={failed || error ? 'alert' : 'status'} aria-live="polite" data-testid="crate-batch-progress">
    {error && <p data-testid="text-crate-opening-error">{error}</p>}
    {progress && <>
      <p>{failed ? `${description} Your saved batch can be resumed safely.` : description}</p>
      <div
        className={`cbp-track${busy && !failed ? ' is-busy' : ''}${reducingMotion ? ' reduced-motion' : ''}`}
        role="progressbar"
        aria-label={`${itemLabel === 'pack' ? 'Pack' : 'Crate'} opening progress`}
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuetext={description}
        {...(!busy ? { 'aria-valuenow': completed } : {})}
      >
        <span className="cbp-completed" style={{ width: `${percent}%` }} />
        {busy && !failed && <span className="cbp-sweep" aria-hidden="true" />}
      </div>
    </>}
    {failed && onResume && <button type="button" className="btn secondary" onClick={onResume} disabled={busy} data-testid="button-resume-crate-batch">Resume opening</button>}
    {failed && canRecover && onRecover && <button type="button" className="btn secondary" onClick={onRecover} disabled={busy} data-testid="button-recover-crate-batch">Refresh inventory and continue</button>}
    {!progress && error && onRefresh && <button type="button" className="btn secondary" onClick={onRefresh} disabled={busy} data-testid="button-refresh-crate-batch">Refresh pack inventory</button>}
  </div>;
}
