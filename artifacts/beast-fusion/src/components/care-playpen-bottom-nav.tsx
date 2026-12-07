import toolbarArtwork from '@assets/9503-removebg-preview_1793127374175.png';
import './care-playpen-bottom-nav.css';

export type CarePlaypenPageKey =
  | 'train'
  | 'compete'
  | 'feed'
  | 'breed'
  | 'clean'
  | 'play'
  | 'spar'
  | 'explore';

export type CarePlaypenBottomNavProps = {
  onNavigate: (page: CarePlaypenPageKey) => void;
  currentPage?: CarePlaypenPageKey;
  disabledPages?: CarePlaypenPageKey[];
  disabledReason?: string;
  className?: string;
};

const navItems: ReadonlyArray<{ page: CarePlaypenPageKey; label: string }> = [
  { page: 'train', label: 'Train' },
  { page: 'compete', label: 'Compete' },
  { page: 'feed', label: 'Feed' },
  { page: 'breed', label: 'Breed' },
  { page: 'clean', label: 'Clean' },
  { page: 'play', label: 'Play' },
  { page: 'spar', label: 'Spar' },
  { page: 'explore', label: 'Explore' },
];

export function CarePlaypenBottomNav({
  onNavigate,
  currentPage,
  disabledPages = [],
  disabledReason = 'Unavailable right now',
  className = '',
}: CarePlaypenBottomNavProps) {
  return (
    <nav
      className={`care-playpen-nav${className ? ` ${className}` : ''}`}
      aria-label="Care Den activities"
    >
      <div className="care-playpen-nav__artboard">
        <img
          className="care-playpen-nav__artwork"
          src={toolbarArtwork}
          alt=""
          draggable={false}
        />
        <div className="care-playpen-nav__buttons">
          {navItems.map(({ page, label }) => {
            const selected = currentPage === page;
            const disabled = disabledPages.includes(page);
            return (
              <button
                key={page}
                className="care-playpen-nav__button"
                type="button"
                aria-label={disabled ? `${label} · ${disabledReason}` : label}
                aria-current={selected ? 'page' : undefined}
                disabled={disabled}
                title={disabled ? disabledReason : undefined}
                onClick={() => onNavigate(page)}
              >
                <span className="care-playpen-nav__sr-only">{label}</span>
              </button>
            );
          })}
        </div>
      </div>
    </nav>
  );
}

export default CarePlaypenBottomNav;
