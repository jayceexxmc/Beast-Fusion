import { useCallback, useEffect, useState } from 'react';
import { RefreshCw, ShieldCheck } from 'lucide-react';
import './admin-health-panel.css';

type ProbeStatus = 'ok' | 'failing' | 'timeout' | 'not_configured';
type ServiceProbe = { status: ProbeStatus; response_ms: number | null };
type HealthStatus = {
  status: 'ok' | 'degraded' | 'unavailable';
  checked_at: string;
  auth: ServiceProbe;
  rest: ServiceProbe;
  database: ServiceProbe;
};

const SERVICE_ROWS: { key: keyof Pick<HealthStatus, 'auth' | 'rest' | 'database'>; name: string; description: string }[] = [
  { key: 'auth', name: 'Auth', description: 'Sign-in and account service' },
  { key: 'rest', name: 'REST', description: 'A real read of one public catalog row' },
  { key: 'database', name: 'Database RPC', description: 'A safe, read-only database function' },
];

const statusText: Record<ProbeStatus, string> = {
  ok: 'Available',
  failing: 'Failing',
  timeout: 'Timed out',
  not_configured: 'Not configured',
};

export function AdminHealthPanel() {
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const base = import.meta.env.BASE_URL.endsWith('/')
        ? import.meta.env.BASE_URL
        : `${import.meta.env.BASE_URL}/`;
      const response = await fetch(`${base}api/healthz`, { cache: 'no-store' });
      if (!response.ok) throw new Error('The system status service is unavailable.');
      const value = await response.json() as HealthStatus;
      if (!value || !['ok', 'degraded', 'unavailable'].includes(value.status) || !value.auth || !value.rest || !value.database) {
        throw new Error('The system status response was incomplete.');
      }
      setHealth(value);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The system status service is unavailable.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => void refresh(), 30_000);
    return () => window.clearInterval(timer);
  }, [refresh]);

  return <div className="page-wrap admin-health" data-testid="admin-health-panel">
    <div className="page-heading">
      <div>
        <div className="eyebrow">Admin · service checks</div>
        <h1>System status</h1>
        <p className="subhead">Separate checks show whether sign-in, real REST reads, or database-backed reads are delayed or unavailable.</p>
      </div>
      <button className="btn secondary" type="button" onClick={() => void refresh()} disabled={loading} data-testid="button-admin-health-refresh">
        <RefreshCw size={15} className={loading ? 'admin-health-spin' : ''} />{loading ? 'Checking…' : 'Check now'}
      </button>
    </div>

    {error && <div className="notice error" role="alert" data-testid="error-admin-health">{error}</div>}
    {health && <>
      <div className={`admin-health-summary ${health.status}`} role="status" data-testid="admin-health-summary">
        <ShieldCheck size={18} />
        <strong>{health.status === 'ok' ? 'All checks are available' : health.status === 'degraded' ? 'Some checks need attention' : 'Services are unavailable'}</strong>
        <span>Checked {new Date(health.checked_at).toLocaleTimeString()}</span>
      </div>
      <div className="admin-health-grid">
        {SERVICE_ROWS.map(({ key, name, description }) => {
          const probe = health[key];
          return <section className="admin-health-card" key={key} data-testid={`admin-health-${key}`}>
            <div className={`admin-health-indicator ${probe.status}`} aria-hidden="true" />
            <div className="admin-health-copy">
              <h2>{name}</h2>
              <p>{description}</p>
            </div>
            <div className="admin-health-result">
              <strong>{statusText[probe.status]}</strong>
              {probe.response_ms !== null && <span>{probe.response_ms} ms</span>}
            </div>
          </section>;
        })}
      </div>
      <p className="admin-health-footnote">Checks are read-only, time out after three seconds, and report no account or database contents.</p>
    </>}
  </div>;
}
