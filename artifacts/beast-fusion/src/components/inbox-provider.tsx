import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Link } from 'wouter';
import { Bell } from 'lucide-react';
import { requireDb } from '@/lib/beast-db';
import { loadInbox } from '@/lib/inbox-db';

type Ctx = { unread: number; unclaimed: number; version: number; bump: () => void };
const InboxCtx = createContext<Ctx>({ unread: 0, unclaimed: 0, version: 0, bump: () => undefined });
export const useInboxBadge = () => useContext(InboxCtx);

/** Keyed by user id by the parent, so an auth switch remounts and cleans up. */
export function InboxProvider({ userId, children }: { userId: string; children: React.ReactNode }) {
  const [counts, setCounts] = useState({ unread: 0, unclaimed: 0 });
  const [version, setVersion] = useState(0);
  const alive = useRef(true);
  const load = useCallback(async () => {
    try { const r = await loadInbox(0); if (alive.current) { setCounts({ unread: r.unread, unclaimed: r.unclaimed }); setVersion((v) => v + 1); } } catch { /* the inbox page reports errors; badge retries */ }
  }, []);
  const bump = useCallback(() => { void load(); }, [load]);
  useEffect(() => {
    alive.current = true; void load();
    const t = window.setInterval(() => { if (document.visibilityState === 'visible') void load(); }, 30000);
    const onVis = () => { if (document.visibilityState === 'visible') void load(); };
    document.addEventListener('visibilitychange', onVis);
    let cleanup = () => {};
    try {
      const db = requireDb();
      const ch = db.channel(`inbox:${userId}:${crypto.randomUUID()}`)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'bf_inbox_recipients', filter: `user_id=eq.${userId}` }, () => { if (alive.current) void load(); })
        .subscribe((status) => { if (status === 'SUBSCRIBED' && alive.current) void load(); });
      cleanup = () => { void db.removeChannel(ch); };
    } catch { /* polling covers it */ }
    return () => { alive.current = false; window.clearInterval(t); document.removeEventListener('visibilitychange', onVis); cleanup(); };
  }, [userId, load]);
  return <InboxCtx.Provider value={{ ...counts, version, bump }}>{children}</InboxCtx.Provider>;
}

export function InboxBell({ side = false }: { side?: boolean }) {
  const { unread } = useInboxBadge();
  return <Link href="/inbox" className={side ? 'nav-link' : 'icon-btn inbox-bell'} aria-label={`Inbox, ${unread} unread`} data-testid={side ? 'link-inbox-side' : 'link-inbox'} style={{ position: 'relative', minWidth: 40, minHeight: 40 }}>
    {side ? <><Bell />Inbox</> : <><span className="inbox-bell-label">Inbox</span><Bell size={18} /></>}
    {unread > 0 && <span className="pill" data-testid="badge-inbox-unread" style={{ position: side ? 'static' : 'absolute', top: -6, right: -6, marginLeft: side ? 'auto' : 0, padding: '1px 6px', fontSize: 10, background: '#d9f078', color: '#1d2b22' }}>{unread > 99 ? '99+' : unread}</span>}
  </Link>;
}
