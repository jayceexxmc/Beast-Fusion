import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

const asset = (name: string) => `/__mockup/images/login-features/${name}`;

type PreviewFeature = {
  eyebrow: string;
  title: string;
  description: string;
  customize?: boolean;
  media: { type: 'image' | 'video'; src: string; alt: string; poster?: string }[];
};

export const loginFeatures: PreviewFeature[] = [
  {
    eyebrow: 'Care Den', title: 'Raise, train, and compete with your pets',
    description: 'Care for companions, prepare them for Decathlon events, and earn rewards together.',
    media: [{ type: 'image', src: asset('care-den-training-preview.webp'), alt: 'Care Den showing a pet and the Train activity' }, { type: 'image', src: asset('care-den-decathlon-preview.webp'), alt: 'Care Den Decathlon island with sports events' }],
  },
  {
    eyebrow: 'Bestiary', title: 'Collect thousands of cards',
    description: 'Discover animals, variants, and rare alternate finishes as your collection grows.',
    media: [{ type: 'video', src: asset('card-collection-preview.mp4'), poster: asset('card-collection-preview.webp'), alt: 'Cropped screen recording of the animal card collection' }],
  },
  {
    eyebrow: 'Card customization', title: 'Make every card your own',
    description: 'Equip borders, stickers, and finishes to give your collection a personal style.',
    customize: true,
    media: [{ type: 'image', src: asset('auth-customize-wave-border.webp'), alt: 'Card customized with a wave-pattern border and moon sticker' }, { type: 'image', src: asset('auth-customize-preview.webp'), alt: 'Customized card shown in the card preview' }, { type: 'image', src: asset('auth-customize-finish.webp'), alt: 'Card customized with a silver border, rainbow footer, and clover sticker' }],
  },
  {
    eyebrow: 'Fusion Lab', title: 'Hundreds of thousands of possibilities',
    description: 'Fuse cards to discover new creatures from countless combinations.',
    media: [{ type: 'image', src: asset('fusion-possibilities-preview.webp'), alt: 'A newly created fusion card revealed in the Fusion Lab' }],
  },
  {
    eyebrow: 'Card Battles', title: 'Battle in Simple or Complex Mode',
    description: 'Choose quick card-reveal matches in Simple Mode or strategic lane battles in Complex Mode.',
    media: [{ type: 'image', src: asset('battle-simple-preview.webp'), alt: 'Simple Mode showing a revealed head-to-head card match' }, { type: 'image', src: asset('battle-complex-preview.webp'), alt: 'Complex Mode showing a strategic multi-lane card battle' }],
  },
  {
    eyebrow: 'Minigames', title: 'Play Blackjack, Beast Peggle, and more',
    description: 'Take on quick minigames, aim through colorful boards, and earn rewards as you play.',
    media: [{ type: 'image', src: asset('minigame-blackjack-preview.webp'), alt: 'Blackjack minigame with a player hand and dealer cards' }, { type: 'image', src: asset('minigame-peggle-preview.webp'), alt: 'Beast Peggle minigame board with colorful pegs' }],
  },
  {
    eyebrow: 'Packs', title: 'Open packs. Find new favorites.',
    description: 'Pick a pack, reveal cards, and add new discoveries to your collection.',
    media: [{ type: 'image', src: asset('packs-shop-preview.webp'), alt: 'Wild Pack selection in the shop' }, { type: 'image', src: asset('packs-reveal-preview.webp'), alt: 'Cards revealed from an opened pack' }],
  },
  {
    eyebrow: 'Trophy Machine', title: 'Collect trophies and celebrate rare finds',
    description: 'Earn memorable trophy rewards as you play and build your collection.',
    media: [{ type: 'image', src: asset('trophy-collection-preview.webp'), alt: 'Lumberjack Moose trophy revealed as a new collection reward' }, { type: 'image', src: asset('auth-trophy-machine-feature.webp'), alt: 'Trophy Machine showing several available trophy prizes' }],
  },
  {
    eyebrow: 'Bible Hub', title: 'Read the Bible and explore devotionals',
    description: 'Read scripture, follow the verse of the day, and return to your devotional.',
    media: [{ type: 'image', src: asset('bible-reading-preview.webp'), alt: 'Bible Hub showing a verse of the day and reading streak' }],
  },
];

export function FeatureMedia({ feature }: { feature: typeof loginFeatures[number] }) {
  const grouped = feature.media.length > 1;
  return <div className={`auth-feature-images${feature.customize ? ' auth-feature-images-customize' : ''}`}>
    {feature.media.map((media, index) => media.type === 'video'
      ? <video key={media.src} src={media.src} poster={media.poster} aria-label={media.alt} autoPlay muted loop playsInline preload="none" />
      : <img key={media.src} src={media.src} alt={media.alt} loading="lazy" decoding="async" data-grouped={grouped} />)}
  </div>;
}

export function FeatureCard({ feature }: { feature: typeof loginFeatures[number] }) {
  return <article className="auth-feature-card">
    <FeatureMedia feature={feature} />
    <div className="auth-feature-card-copy">
      <div className="eyebrow">{feature.eyebrow}</div>
      <h2>{feature.title}</h2>
      <p>{feature.description}</p>
    </div>
  </article>;
}

export function FeatureCarousel() {
  const [active, setActive] = useState(0);
  const trackRef = useRef<HTMLDivElement>(null);
  const slideCount = loginFeatures.length;

  const goTo = useCallback((next: number) => {
    const track = trackRef.current;
    if (!track) return;
    const index = Math.max(0, Math.min(slideCount - 1, next));
    track.scrollTo({ left: track.clientWidth * index, behavior: 'smooth' });
  }, [slideCount]);

  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;
    let frame = 0;
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const width = track.clientWidth || 1;
        setActive(Math.max(0, Math.min(slideCount - 1, Math.round(track.scrollLeft / width))));
      });
    };
    track.addEventListener('scroll', update, { passive: true });
    const observer = new ResizeObserver(update);
    observer.observe(track);
    return () => {
      cancelAnimationFrame(frame);
      track.removeEventListener('scroll', update);
      observer.disconnect();
    };
  }, [slideCount]);

  return <div className="auth-feature-carousel" aria-label="Beast Fusion features">
    <div className="auth-feature-track" ref={trackRef} tabIndex={0} onKeyDown={event => {
      if (event.key === 'ArrowRight') { event.preventDefault(); goTo(active + 1); }
      if (event.key === 'ArrowLeft') { event.preventDefault(); goTo(active - 1); }
    }}>
      {loginFeatures.map((feature, index) => <div className="auth-feature-slide" key={feature.eyebrow} role="group" aria-roledescription="slide" aria-label={`${index + 1} of ${slideCount}`}>
        <FeatureCard feature={feature} />
      </div>)}
    </div>
    <div className="auth-feature-controls">
      <button type="button" className="auth-feature-nav" onClick={() => goTo(active - 1)} disabled={active === 0} aria-label="Previous feature"><ChevronLeft size={18} /></button>
      <div className="auth-feature-count" aria-live="polite">{active + 1} / {slideCount}</div>
      <button type="button" className="auth-feature-nav" onClick={() => goTo(active + 1)} disabled={active === slideCount - 1} aria-label="Next feature"><ChevronRight size={18} /></button>
    </div>
    <div className="auth-feature-dots" role="group" aria-label="Choose a feature">
      {loginFeatures.map((feature, index) => <button key={feature.eyebrow} type="button" className="auth-feature-dot" onClick={() => goTo(index)} aria-label={`Show ${feature.eyebrow}`} aria-current={active === index} />)}
    </div>
    <div className="auth-feature-swipe-hint">Swipe to explore the features</div>
  </div>;
}
