import { useEffect, useRef, useState } from 'react';
import { ChevronDown, History, RefreshCw } from 'lucide-react';
import { adminBfaCropHistory, type AdminBfaCropEdit } from '@/lib/admin-db';
import './admin-bfa-crop-history.css';

function cropSummary(crop: AdminBfaCropEdit['new_crop'] | null) {
  if (!crop) return 'Default centered framing';
  return `Horizontal ${Math.round(crop.x)}% · vertical ${Math.round(crop.y)}% · zoom ${crop.zoom.toFixed(2)}×`;
}
const identityKey = (identity: string) => identity.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

export function AdminBfaCropHistory({ identity, cardName }: { identity: string; cardName: string }) {
  const [open, setOpen] = useState(false);
  const [entries, setEntries] = useState<AdminBfaCropEdit[]>([]);
  const [offset, setOffset] = useState(0);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const loadingRef = useRef(false);
  const requestedRef = useRef(false);

  const load = async (start: number, append: boolean) => {
    if (loadingRef.current) return;
    loadingRef.current = true;
    setLoading(true);
    setError('');
    try {
      const page = await adminBfaCropHistory(identity, start, 50);
      setEntries(previous => append ? [...previous, ...page.entries] : page.entries);
      setTotal(page.total);
      setOffset(start + page.entries.length);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The BFA crop history could not be loaded.');
    } finally { loadingRef.current = false; setLoading(false); }
  };

  useEffect(() => {
    if (open && !requestedRef.current) {
      requestedRef.current = true;
      void load(0, false);
    }
  }, [open]);
  return <section className="admin-bfa-crop-history" data-testid="panel-admin-bfa-crop-history">
    <button className="admin-bfa-crop-history__toggle" type="button" aria-expanded={open}
      onClick={() => setOpen(value => !value)} data-testid={`button-admin-bfa-crop-history-${identityKey(identity)}`}>
      <span><History size={16} /> BFA crop edit history</span><ChevronDown className={open ? 'is-open' : ''} size={16} />
    </button>
    {open && <div className="admin-bfa-crop-history__body">
      <p>Shared framing changes for {cardName}. Each saved change is recorded with its editor and previous framing.</p>
      {error && <div className="notice error" role="alert">{error}
        <button type="button" className="btn secondary" onClick={() => { requestedRef.current = true; void load(0, false); }}>Retry</button></div>}
      {loading && <p role="status"><RefreshCw size={14} className="admin-bfa-crop-history__spin" /> Loading crop history…</p>}
      {!loading && !error && entries.length === 0 && <p data-testid="text-admin-bfa-crop-history-empty">No player crop edits have been recorded.</p>}
      {entries.length > 0 && <ol aria-label={`${total} BFA crop changes`}>
        {entries.map(edit => <li key={edit.edit_id} data-testid={`row-admin-bfa-crop-edit-${identityKey(identity)}-${edit.edit_id}`}>
          <div className="admin-bfa-crop-history__row-head">
            <strong>{edit.actor_name}</strong>
            <time dateTime={edit.created_at}>{new Date(edit.created_at).toLocaleString()}</time>
          </div>
          <code className="admin-bfa-crop-history__actor" title={edit.actor_id}>Account {edit.actor_id}</code>
          <div className="admin-bfa-crop-history__change">
            <span>{cropSummary(edit.old_crop)}</span><b aria-hidden="true">→</b><span>{cropSummary(edit.new_crop)}</span>
          </div>
        </li>)}
      </ol>}
      {offset < total && <button type="button" className="btn secondary" disabled={loading}
        onClick={() => void load(offset, true)} data-testid="button-admin-bfa-crop-history-older">
        {loading ? 'Loading…' : 'Load older edits'}
      </button>}
    </div>}
  </section>;
}
