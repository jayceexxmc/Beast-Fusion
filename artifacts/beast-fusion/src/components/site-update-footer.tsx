import { useEffect, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { Link } from 'wouter';
import { loadLatestSiteUpdate, type LatestSiteUpdate } from '@/lib/announcements-db';

export function SiteUpdateFooter() {
  const [latest, setLatest] = useState<LatestSiteUpdate | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const update = await loadLatestSiteUpdate();
        if (active) { setLatest(update); setError(false); }
      } catch {
        if (active) setError(true);
      }
    };
    const refresh = () => { void load(); };
    refresh();
    window.addEventListener('bf-release-update-published', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      active = false;
      window.removeEventListener('bf-release-update-published', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, []);

  return <footer className="site-update-footer" data-testid="site-update-footer">
    <div className="site-update-footer-update">
    <span className="site-update-footer-copy">
      {error ? 'Latest update number unavailable' : latest ? <>
        <span>Latest site update</span><strong>Update #{latest.update_number}</strong><span className="site-update-footer-title">{latest.title}</span>
      </> : 'Loading latest update…'}
    </span>
    <Link href="/announcements" className="site-update-footer-link" data-testid="link-site-updates">What’s new <ArrowRight size={14} /></Link>
    </div>
    <div className="site-copyright" data-testid="site-copyright">
      <p>Original copyrightable content © 2026 Joel Crespo.</p>
      <p>Beast Fusion · Crespo Family Games</p>
      <p>Third-party content remains subject to its respective licenses.</p>
    </div>
  </footer>;
}
