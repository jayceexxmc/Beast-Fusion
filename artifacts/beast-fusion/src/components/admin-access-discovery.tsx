import { useState } from 'react';
import { ArrowRight, Shield } from 'lucide-react';
import { Link } from 'wouter';
import { useAdminEntryDiscovery } from '@/lib/admin-discovery';
import './admin-access-discovery.css';

const REQUIRED_TAPS = 77;

export function AdminAccessDiscovery({ userId, notify }: {
  userId?: string | null;
  notify: (text: string, tone?: 'error' | 'success') => void;
}) {
  const discovery = useAdminEntryDiscovery(userId);
  const [taps, setTaps] = useState(0);
  const [busy, setBusy] = useState(false);

  const tapCross = async () => {
    if (discovery.unlocked || discovery.loading || busy || !userId) return;
    const next = taps + 1;
    if (next < REQUIRED_TAPS) { setTaps(next); return; }

    setBusy(true);
    setTaps(REQUIRED_TAPS - 1);
    try {
      await discovery.persistUnlock();
      setTaps(0);
      notify('Admin access shortcut permanently unlocked for this account.', 'success');
    } catch (error) {
      setTaps(REQUIRED_TAPS - 1);
      notify(error instanceof Error ? error.message : 'Could not save the unlock. Tap once more to retry.', 'error');
    } finally { setBusy(false); }
  };

  return <section className="admin-discovery" aria-label="Profile footer">
    {discovery.unlocked ? <div className="admin-discovery-open" data-testid="admin-entry-discovered">
      <span className="admin-discovery-cross" aria-hidden="true">✝</span>
      <span className="admin-discovery-copy"><strong>Admin access discovered</strong><small>This shortcut is saved to your account.</small></span>
      <Link href="/settings#admin-access" className="btn secondary" data-testid="link-profile-admin-access">Admin access <ArrowRight size={15} /></Link>
    </div> : <div className="admin-discovery-hidden">
      <button type="button" className="admin-discovery-cross-button" aria-label="Profile ornament" onClick={() => void tapCross()} disabled={!userId || discovery.loading || busy} data-testid="button-admin-discovery-cross">
        <span className="admin-discovery-cross" aria-hidden="true">✝</span>
      </button>
    </div>}
  </section>;
}
