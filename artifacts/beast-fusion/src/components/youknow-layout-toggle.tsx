import { LayoutList, UsersRound } from 'lucide-react';
import { useYouKnowLayout } from '@/hooks/use-youknow-layout';
import './youknow-avatar-table.css';

export function YouKnowLayoutToggle({ compact }: { compact?: boolean }) {
  const [layout, setLayout] = useYouKnowLayout();
  return <div className={`ykl-toggle${compact ? ' compact' : ''}`} role="radiogroup" aria-label="YouKnow table layout" data-testid="toggle-youknow-layout">
    {!compact && <span className="ykl-label">Table layout</span>}
    <div className="ykl-seg">
      <button type="button" role="radio" aria-checked={layout === 'original'} className={layout === 'original' ? 'on' : ''} onClick={() => setLayout('original')} data-testid="button-layout-original"><LayoutList size={13} aria-hidden="true" />Original</button>
      <button type="button" role="radio" aria-checked={layout === 'avatar'} className={layout === 'avatar' ? 'on' : ''} onClick={() => setLayout('avatar')} data-testid="button-layout-avatar"><UsersRound size={13} aria-hidden="true" />Avatar table</button>
    </div>
  </div>;
}
