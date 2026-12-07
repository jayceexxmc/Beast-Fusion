import { useCallback, useEffect, useState } from 'react';
import { Check, Flag, RefreshCw, ShieldOff, ShieldPlus, X } from 'lucide-react';
import { CardArtworkMedia } from '@/components/card-artwork-media';
import { cardImageUrl } from '@/lib/beast-db';
import {
  loadCardArtReports,
  setCardArtReportMute,
  updateCardArtReport,
  type CardArtReport,
  type CardArtReportMute,
  type CardArtReportQueue,
} from '@/lib/card-art-report-db';
import './admin-card-art-reports.css';

type Notify = (text: string, tone?: 'error' | 'success') => void;

function ReportArtwork({ report }: { report: CardArtReport }) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    setUrl(null);
    setFailed(false);
    if (!report.art_path) return () => { active = false; };
    void cardImageUrl(report.art_path)
      .then((next) => { if (active) setUrl(next); })
      .catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [report.art_path]);

  return url
    ? <CardArtworkMedia className="admin-art-report-image" src={url} path={report.art_path} alt={`${report.card_name} reported artwork`} loading="lazy" />
    : <div className="admin-art-report-image admin-art-report-image-empty" role="img" aria-label={`${report.card_name} artwork preview unavailable`}>
        {failed ? 'Preview unavailable' : report.art_path ? 'Loading art…' : 'No image path saved'}
      </div>;
}

export function AdminCardArtReports({ notify, focusId }: { notify: Notify; focusId?: string | null }) {
  const [queue, setQueue] = useState<CardArtReportQueue | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setQueue(await loadCardArtReports(focusId));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Art reports could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, [focusId]);

  useEffect(() => { void load(); }, [load]);

  const review = async (report: CardArtReport, status: 'resolved' | 'dismissed') => {
    if (busyId) return;
    setBusyId(report.id);
    try {
      await updateCardArtReport(report.id, status);
      notify(status === 'resolved' ? 'Art report marked resolved.' : 'Art report dismissed.', 'success');
      await load();
    } catch (cause) {
      notify(cause instanceof Error ? cause.message : 'The report could not be updated.', 'error');
    } finally {
      setBusyId('');
    }
  };

  const toggleMute = async (userId: string, username: string, muted: boolean, reason?: string) => {
    if (busyId) return;
    setBusyId(userId);
    try {
      await setCardArtReportMute(userId, !muted, reason || `Art report moderation for ${username}`);
      notify(muted ? `${username} can report art again.` : `${username} can no longer report art.`, 'success');
      await load();
    } catch (cause) {
      notify(cause instanceof Error ? cause.message : 'The reporting permission could not be updated.', 'error');
    } finally {
      setBusyId('');
    }
  };

  const reports = queue?.reports ?? [];
  const pending = reports.filter((report) => report.status === 'pending');
  const reviewed = reports.filter((report) => report.status !== 'pending');
  const mutedUsers: CardArtReportMute[] = queue?.muted_users ?? [];

  return <section className="admin-art-reports page-wrap" aria-labelledby="admin-art-reports-heading" data-testid="panel-admin-art-reports">
    <div className="page-heading admin-art-reports-heading">
      <div>
        <div className="eyebrow">Admin · community review</div>
        <h1 id="admin-art-reports-heading">Reported card art</h1>
        <p className="subhead">Review card artwork reports. Muting here blocks art reports only; it does not block messages or gameplay.</p>
      </div>
      <button type="button" className="btn secondary" disabled={loading} onClick={() => void load()} data-testid="button-refresh-art-reports">
        <RefreshCw size={15} />Refresh
      </button>
    </div>

    {error && <div className="notice error" role="alert" data-testid="error-admin-art-reports">
      {error} <button type="button" className="text-link" onClick={() => void load()}>Retry</button>
    </div>}
    {loading && <div className="loading-shimmer admin-art-reports-loading" aria-label="Loading art reports" />}

    {!loading && !error && <div className="admin-art-reports-grid">
      <div className="admin-art-reports-main">
        <h2><Flag size={17} />Needs review <span>{pending.length}</span></h2>
        {pending.length
          ? <div className="admin-art-report-list">{pending.map((report) => <article className="admin-art-report" key={report.id} data-testid={`card-admin-art-report-${report.id}`}>
              <ReportArtwork report={report} />
              <div className="admin-art-report-copy">
                <div className="admin-art-report-title-row">
                  <h3>{report.card_name}</h3>
                  <span className="admin-art-report-status is-pending">Pending</span>
                </div>
                <p className="admin-art-report-meta">
                  {[report.card_category, report.card_rarity, report.card_element, report.card_power !== null ? `Power ${report.card_power}` : null]
                    .filter(Boolean).join(' · ') || 'Card details unavailable'}
                </p>
                <p className="admin-art-report-meta">Reported by <strong>{report.reporter_name}</strong> · {new Date(report.created_at).toLocaleString()}</p>
                {report.reason && <blockquote>{report.reason}</blockquote>}
                <div className="admin-art-report-actions">
                  {report.reporter_id && <button type="button" className="btn secondary" disabled={Boolean(busyId)}
                    onClick={() => void toggleMute(report.reporter_id!, report.reporter_name, report.muted, `Art report moderation for ${report.card_name}`)}
                    data-testid={`button-${report.muted ? 'unmute' : 'mute'}-art-reports-${report.id}`}>
                    {report.muted ? <ShieldPlus size={14} /> : <ShieldOff size={14} />}
                    {report.muted ? 'Allow art reports' : 'Mute art reports'}
                  </button>}
                  <button type="button" className="btn secondary admin-art-report-dismiss" disabled={Boolean(busyId)}
                    onClick={() => void review(report, 'dismissed')} data-testid={`button-dismiss-art-report-${report.id}`}>
                    <X size={14} />Not an issue
                  </button>
                  <button type="button" className="btn admin-art-report-resolve" disabled={Boolean(busyId)}
                    onClick={() => void review(report, 'resolved')} data-testid={`button-resolve-art-report-${report.id}`}>
                    <Check size={14} />Resolved
                  </button>
                </div>
              </div>
            </article>)}</div>
          : <p className="admin-art-reports-empty">No card art reports need review.</p>}

        {reviewed.length > 0 && <details className="admin-art-report-history">
          <summary>Recently reviewed ({reviewed.length})</summary>
          <div className="admin-art-report-list">{reviewed.map((report) => <article className="admin-art-report is-reviewed" key={report.id} data-testid={`card-admin-art-report-${report.id}`}>
            <ReportArtwork report={report} />
            <div className="admin-art-report-copy">
              <div className="admin-art-report-title-row">
                <h3>{report.card_name}</h3>
                <span className={`admin-art-report-status is-${report.status}`}>{report.status === 'resolved' ? 'Resolved' : 'Dismissed'}</span>
              </div>
              <p className="admin-art-report-meta">Reported by <strong>{report.reporter_name}</strong> · {new Date(report.created_at).toLocaleString()}</p>
              {report.reason && <blockquote>{report.reason}</blockquote>}
              {report.reporter_id && <button type="button" className="btn secondary" disabled={Boolean(busyId)}
                onClick={() => void toggleMute(report.reporter_id!, report.reporter_name, report.muted, `Art report moderation for ${report.card_name}`)}>
                {report.muted ? <ShieldPlus size={14} /> : <ShieldOff size={14} />}
                {report.muted ? 'Allow art reports' : 'Mute art reports'}
              </button>}
            </div>
          </article>)}</div>
        </details>}
      </div>

      <aside className="admin-art-report-mutes" aria-labelledby="admin-art-report-mutes-heading">
        <h2 id="admin-art-report-mutes-heading"><ShieldOff size={16} />Muted from art reports <span>{mutedUsers.length}</span></h2>
        <p>Muted players can still use the rest of the app and send ordinary messages.</p>
        {mutedUsers.length
          ? <ul>{mutedUsers.map((user) => <li key={user.user_id} data-testid={`row-muted-art-reporter-${user.user_id}`}>
              <span><strong>{user.username}</strong><small>{user.reason}</small></span>
              <button type="button" className="btn secondary" disabled={Boolean(busyId)}
                onClick={() => void toggleMute(user.user_id, user.username, true)}
                data-testid={`button-unmute-art-reporter-${user.user_id}`}>Unmute</button>
            </li>)}</ul>
          : <p className="admin-art-reports-empty">No players are muted.</p>}
      </aside>
    </div>}
  </section>;
}
