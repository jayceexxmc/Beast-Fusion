import { useState } from 'react';
import { Link } from 'wouter';
import { ArrowRight, KeyRound, Shield } from 'lucide-react';
import { unlockAdmin, useAdminStatus } from '@/lib/admin-db';

export function AdminUnlockCard({ userId, notify }: { userId?: string | null; notify: (text: string, tone?: 'error' | 'success') => void }) {
  const { admin, loading } = useAdminStatus(userId);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userId || !password) return;
    setBusy(true); setError('');
    try { await unlockAdmin(password, userId); setPassword(''); notify('Admin access unlocked.', 'success'); }
    catch (err) { setError(err instanceof Error ? err.message : String(err)); }
    finally { setBusy(false); }
  };
  return <section className="soft-panel" data-testid="panel-admin-unlock">
    <div className="eyebrow">Catalog stewardship</div>
    <h2 style={{ margin: '7px 0 10px', display: 'flex', alignItems: 'center', gap: 8 }}><Shield size={18} />Admin access</h2>
    {loading ? <div className="loading-shimmer" style={{ height: 60 }} /> : admin ? <>
      <p className="subhead" style={{ fontSize: 12 }}>This account can edit shared defaults: new catalog animals, global names, and shared art. Personal uploads still win on each player's cards.</p>
      <Link href="/admin" className="btn" data-testid="link-admin">Open catalog admin <ArrowRight size={15} /></Link>
    </> : <form onSubmit={submit}>
      <p className="subhead" style={{ fontSize: 12 }}>Enter the admin password to unlock catalog tools for this account. The server verifies every admin action.</p>
      <label className="field"><span>Admin password</span><input className="input" type="password" autoComplete="off" value={password} onChange={(e) => setPassword(e.target.value)} required data-testid="input-admin-password" /></label>
      {error && <div className="notice error" role="alert" data-testid="error-admin-unlock">{error}</div>}
      <button className="btn secondary" type="submit" disabled={busy || !password || !userId} data-testid="button-admin-unlock"><KeyRound size={15} />{busy ? 'Checking...' : 'Unlock admin'}</button>
    </form>}
  </section>;
}
