import { Link, useLocation } from 'wouter';
import { Coins, Gift, Package } from 'lucide-react';

export function ShopNavigation({ isGuest = false }: { isGuest?: boolean }) {
  const [location] = useLocation();
  return <nav className="shop-navigation" aria-label="Shop sections" style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginBottom: 18 }}>
    {[{ href: '/shop', label: 'Crate Shop', icon: Package, id: 'crate-shop' },
      { href: '/trading-market', label: 'Trading Market', icon: Coins, id: 'trading-market' },
      { href: '/store', label: 'Real-money Store', icon: Gift, id: 'real-money-store' }].filter(({ href }) => !(isGuest && href === '/trading-market')).map(({ href, label, icon: Icon, id }) =>
      <Link key={href} href={href} className={`btn ${location === href ? '' : 'secondary'}${href === '/shop' && location === href ? ' shop-nav-crate-active' : ''}`}
        aria-current={location === href ? 'page' : undefined} data-testid={`link-shop-${id}`}><Icon size={16} />{label}</Link>)}
  </nav>;
}
