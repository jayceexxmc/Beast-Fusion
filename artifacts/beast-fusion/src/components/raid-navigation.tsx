import { Link, useLocation } from 'wouter';
import { useEffect } from 'react';
import { claimRaidMusic } from '@/lib/raid-music-state';

export function RaidNavigation() {
  const [location] = useLocation();
  useEffect(() => claimRaidMusic(), []);
  return <nav className="page-wrap" aria-label="Raid modes" style={{ paddingBottom: 0, display: 'flex', gap: 12, flexWrap: 'wrap' }}>
    <Link href="/raids" className={`btn ${location === '/raids' ? '' : 'secondary'}`}>Room Raids</Link>
    <Link href="/solo-raids" className={`btn ${location === '/solo-raids' ? '' : 'secondary'}`}>Solo Raid Dens</Link>
    <Link href="/raid" className={`btn ${location === '/raid' ? '' : 'secondary'}`}>Weekly Raid</Link>
  </nav>;
}
