import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { ElementPills, ProceduralArt, RarityBadge, normalizeRarity } from '@/components/card-traits';
import { cardImageUrl } from '@/lib/beast-db';
import { cardDisplayArtPath, normalizeCardCropZoom, SHARED_ART_PREFIX } from '@/lib/card-art-display';
import { CardArtworkMedia, isMp4ArtworkPath } from '@/components/card-artwork-media';
import type { CardCosmetics } from '@/lib/cosmetics-db';
import { borderClass, CardEffects, CardParticles, CosmeticSticker, footerClass, nameClass } from '@/components/cosmetics';
import type { CardEffectQuality } from '@/lib/card-effects';
import { displayAnimalName } from '@/lib/animal-name-display';
import { artworkForCardFx } from '@/lib/complex-mode/fakimal-art-preference';

function oneOfOneDots(seed: string): CSSProperties[] {
  // Stable per-card randomness avoids jumps on rerender and needs no timers.
  let state = 2166136261;
  for (const char of seed) state = Math.imul(state ^ char.charCodeAt(0), 16777619);
  const random = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
  return Array.from({ length: 96 }, () => {
    const size = 1 + random();
    return {
      width: size, height: size,
      color: `hsl(${Math.floor(random() * 360)} 100% 70%)`,
      animationDelay: `${-random() * 10}s`,
      animationDuration: `${6 + random() * 5}s`,
      '--dot-x1': `${5 + random() * 90}%`, '--dot-y1': `${5 + random() * 90}%`,
      '--dot-x2': `${5 + random() * 90}%`, '--dot-y2': `${5 + random() * 90}%`,
      '--dot-x3': `${5 + random() * 90}%`, '--dot-y3': `${5 + random() * 90}%`,
    } as CSSProperties;
  });
}

export type SpecimenLike = {
  id: string;
  owner_id?: string | null;
  name: string;
  element: string;
  secondary_element?: string | null;
  tertiary_element?: string | null;
  rarity?: string | null;
  is_golden?: boolean | null;
  is_monochrome?: boolean | null;
  is_custom_card?: boolean | null;
  category?: string | null;
  complex_ability_id?: string | null;
  variant_id?: string | null;
  standalone_variant_id?: string | null;
  species?: string | null;
  scientific_name?: string | null;
  art_seed?: number | null;
  power: number;
  copies?: number | null;
  image_path?: string | null;
  shared_image_path?: string | null;
  discovery_private_image_path?: string | null;
  discovery_art_status?: string | null;
  crop_x?: number | null;
  crop_y?: number | null;
  crop_zoom?: number | null;
  cosmetics?: CardCosmetics | null;
  fakimal_still_art_path?: string | null;
  fakimal_still_art_url?: string | null;
  fakimal_animated_art_path?: string | null;
  fakimal_animated_art_url?: string | null;
};

let specimenCardObserver: IntersectionObserver | null = null;
const specimenCardVisibilityCallbacks = new Map<Element, (visible: boolean) => void>();
const loadedSpecimenArtworkUrls = new Set<string>();
function markSpecimenArtworkLoaded(url: string) {
  loadedSpecimenArtworkUrls.add(url);
  if (loadedSpecimenArtworkUrls.size > 600) {
    const oldest = loadedSpecimenArtworkUrls.values().next().value;
    if (oldest) loadedSpecimenArtworkUrls.delete(oldest);
  }
}
function observeSpecimenVisibility(node: Element, callback: (visible: boolean) => void) {
  if (typeof IntersectionObserver === 'undefined') {
    callback(true);
    return () => {};
  }
  if (!specimenCardObserver) {
    specimenCardObserver = new IntersectionObserver((entries) => {
      for (const entry of entries) specimenCardVisibilityCallbacks.get(entry.target)?.(entry.isIntersecting);
    }, { rootMargin: '120px 0px' });
  }
  specimenCardVisibilityCallbacks.set(node, callback);
  specimenCardObserver.observe(node);
  return () => {
    specimenCardVisibilityCallbacks.delete(node);
    specimenCardObserver?.unobserve(node);
    if (!specimenCardVisibilityCallbacks.size) {
      specimenCardObserver?.disconnect();
      specimenCardObserver = null;
    }
  };
}

export async function preloadSpecimenArtwork(item: Parameters<typeof cardDisplayArtPath>[0]): Promise<string> {
  const path = cardDisplayArtPath(item);
  if (!path) throw new Error('Artwork is not available for this card.');
  const url = await cardImageUrl(path);
  if (!url) throw new Error('Artwork could not be loaded.');

  if (isMp4ArtworkPath(path)) {
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.src = url;
    try {
      await new Promise<void>((resolve, reject) => {
        if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
          resolve();
          return;
        }
        video.addEventListener('loadeddata', () => resolve(), { once: true });
        video.addEventListener('error', () => reject(new Error('Artwork could not be loaded.')), { once: true });
      });
    } catch (error) {
      video.removeAttribute('src');
      video.load();
      throw error;
    }
    if (!video.videoWidth) throw new Error('Artwork could not be loaded.');
    video.pause();
    video.removeAttribute('src');
    video.load();
    markSpecimenArtworkLoaded(url);
    return url;
  }

  const image = new Image();
  image.decoding = 'async';
  image.src = url;
  if (typeof image.decode === 'function') {
    try {
      await image.decode();
    } catch (error) {
      if (!image.complete || image.naturalWidth === 0) throw error;
    }
  } else if (!image.complete) {
    await new Promise<void>((resolve, reject) => {
      image.addEventListener('load', () => resolve(), { once: true });
      image.addEventListener('error', () => reject(new Error('Artwork could not be loaded.')), { once: true });
    });
  }
  if (image.naturalWidth === 0) throw new Error('Artwork could not be loaded.');
  markSpecimenArtworkLoaded(url);
  return url;
}

/** Read-only specimen card for crate reveals and the bestiary. Not clickable, never deck-selectable. */
export function SpecimenCard({
  item,
  imageUrl,
  artworkPreloaded = false,
  status,
  credits,
  details,
  metaLabel,
  cornerLabel,
  artOverlay,
  onClick,
  ariaLabel,
  delay = 0,
  dim = false,
  naturalArtwork = false,
  artFit = 'cover',
  eagerArtwork = false,
  showProceduralArt = true,
  showFinishStamp = false,
  showFinishStampLabel = true,
  showArtworkLoadingPlaceholder = false,
  onImageError,
  testId,
  particleRevealToken,
  alwaysShowEffects = false,
  showMythicSweep = true,
  effectsEnabled = true,
  forceEffectsEnabled,
  effectQuality = 'full',
  effectVariationSeed,
  reduceParticles = false,
  onStickerPositionChange,
  className: extraClassName = '',
}: {
  item: SpecimenLike;
  imageUrl?: string | null;
  artworkPreloaded?: boolean;
  status?: React.ReactNode;
  credits?: React.ReactNode;
  details?: React.ReactNode;
  metaLabel?: React.ReactNode;
  cornerLabel?: React.ReactNode;
  artOverlay?: React.ReactNode;
  onClick?: () => void;
  ariaLabel?: string;
  delay?: number;
  dim?: boolean;
  naturalArtwork?: boolean;
  artFit?: 'contain' | 'cover';
  eagerArtwork?: boolean;
  showProceduralArt?: boolean;
  showFinishStamp?: boolean;
  showFinishStampLabel?: boolean;
  showArtworkLoadingPlaceholder?: boolean;
  onImageError?: () => void;
  testId: string;
  particleRevealToken?: string | number;
  alwaysShowEffects?: boolean;
  showMythicSweep?: boolean;
  effectsEnabled?: boolean;
  /** Allow a local match toggle to override the shared device card-effects preference. */
  forceEffectsEnabled?: boolean;
  effectQuality?: CardEffectQuality;
  className?: string;
  /** Opt in to stable per-copy rarity-effect variation, used by Complex Mode. */
  effectVariationSeed?: string | null;
  reduceParticles?: boolean;
  onStickerPositionChange?: (id: string, x: number, y: number) => void;
}) {
  const isOneOfOneFakimal = item.category === 'Fakimal' && normalizeRarity(item.rarity) === 'one_of_one';
  const oneOfOneParticles = useMemo(() => isOneOfOneFakimal ? oneOfOneDots(item.id) : [], [isOneOfOneFakimal, item.id]);
  const animatedAppearance = isOneOfOneFakimal
    ? artworkForCardFx(item, false, true)
    : item;
  const sharedFakimalArtPath = isOneOfOneFakimal
    && !item.fakimal_animated_art_path
    && !item.fakimal_animated_art_url
    && item.shared_image_path
    ? item.shared_image_path.startsWith(SHARED_ART_PREFIX)
      ? item.shared_image_path
      : `${SHARED_ART_PREFIX}${item.shared_image_path}`
    : null;
  const artSource = animatedAppearance && sharedFakimalArtPath
    ? { ...animatedAppearance, image_path: animatedAppearance.fakimal_animated_art_path ?? sharedFakimalArtPath }
    : animatedAppearance;
  const path = artSource ? cardDisplayArtPath(artSource) : null;
  const preferredImageUrl = isOneOfOneFakimal
    ? animatedAppearance?.fakimal_animated_art_url ?? imageUrl ?? null
    : imageUrl;
  const mediaPath = isOneOfOneFakimal
    ? item.fakimal_animated_art_path ?? item.fakimal_animated_art_url ?? imageUrl ?? path
    : path;
  const displayName = item.category === 'Animal' ? displayAnimalName(item.name, item.scientific_name) : item.name;
  const cropZoom = naturalArtwork ? 1 : normalizeCardCropZoom(item.crop_zoom);
  const [url, setUrl] = useState<string | null>(preferredImageUrl ?? null);
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(Boolean(preferredImageUrl && (artworkPreloaded || loadedSpecimenArtworkUrls.has(preferredImageUrl))));
  const cardRef = useRef<HTMLElement | null>(null);
  const [effectsVisible, setEffectsVisible] = useState(false);
  const showEffects = effectsVisible || alwaysShowEffects;
  const setCardRef = useCallback((node: HTMLElement | null) => {
    cardRef.current = node;
  }, []);
  useEffect(() => {
    const card = cardRef.current;
    if (!card) return;
    return observeSpecimenVisibility(card, setEffectsVisible);
  }, []);
  useEffect(() => {
    let live = true;
    setUrl(preferredImageUrl ?? null);
    setFailed(false);
    setLoaded(Boolean(preferredImageUrl && (artworkPreloaded || loadedSpecimenArtworkUrls.has(preferredImageUrl))));
    if (preferredImageUrl) return () => { live = false; };
    if (path) cardImageUrl(path).then((u) => {
      if (live) {
        setUrl(u);
        setLoaded(Boolean(u && loadedSpecimenArtworkUrls.has(u)));
        if (!u) { setFailed(true); onImageError?.(); }
      }
    }).catch(() => { if (live) { setFailed(true); onImageError?.(); } });
    return () => { live = false; };
  }, [path, preferredImageUrl, artworkPreloaded, onImageError]);
  const showImg = Boolean(url) && !failed;
  const videoArtwork = isMp4ArtworkPath(mediaPath);
  const finishArtFilter = item.is_monochrome
    ? 'grayscale(1) contrast(1.18)'
    : item.is_golden
      ? 'grayscale(1) sepia(1) saturate(1.45) hue-rotate(352deg) contrast(1.06)'
      : undefined;
  const finishLocksFooter = Boolean(item.is_golden || item.is_monochrome);
  const className = `specimen rarity-${normalizeRarity(item.rarity)} ${isOneOfOneFakimal ? 'fakimal-one-of-one' : ''} ${effectQuality === 'grid' ? 'specimen-effect-grid' : ''} ${item.is_golden ? 'is-golden' : ''} ${item.is_monochrome ? 'is-monochrome' : ''} ${!showMythicSweep ? 'specimen-no-mythic-sweep' : ''} ${dim ? 'dim' : ''} ${naturalArtwork && showImg ? 'specimen-art-natural' : ''} ${artFit === 'cover' ? 'specimen-art-cover' : ''} ${borderClass(item.cosmetics)} ${footerClass(item.cosmetics, finishLocksFooter)}${onClick ? ' specimen-interactive' : ''} ${extraClassName}`;
  const contents = <>
    {showFinishStamp && showFinishStampLabel && item.is_golden && <span className="specimen-finish-stamp specimen-finish-stamp-golden" aria-label="Golden finish">GOLDEN</span>}
    {showFinishStamp && showFinishStampLabel && item.is_monochrome && <span className="specimen-finish-stamp specimen-finish-stamp-monochrome" aria-label="Monochrome finish">MONOCHROME</span>}
    <span className="card-rarity-corner">{cornerLabel ?? <RarityBadge rarity={item.rarity} compact fusion={item.category === 'Fusion'} fakimal={item.category === 'Fakimal'} variant={Boolean(item.variant_id || item.standalone_variant_id)} />}</span>
    <span className={`power card-stat-number${item.variant_id || item.standalone_variant_id ? ' is-rainbow' : ''}`}>{item.power}</span>
    <div className={`creature-art ${item.element.toLowerCase()}`}>
      {showImg && loaded && !videoArtwork && <span
        aria-hidden="true"
        className="specimen-art-backdrop"
        style={{
          backgroundImage: `url("${url!}")`,
          backgroundPosition: `${item.crop_x ?? 50}% ${item.crop_y ?? 50}%`,
          filter: finishArtFilter,
        }}
      />}
      {showArtworkLoadingPlaceholder && !loaded && !failed && <span className="specimen-art-loading" aria-hidden="true" />}
      <CosmeticSticker cosmetics={item.cosmetics} size="sm" onPositionChange={onStickerPositionChange} />
      {artOverlay}
      {showImg && <CardArtworkMedia
        path={mediaPath}
        src={url!}
        className="specimen-img"
        alt={onClick ? '' : `Artwork of ${displayName}`}
        loading={eagerArtwork ? 'eager' : 'lazy'}
        fetchPriority={eagerArtwork ? 'high' : 'auto'}
        decoding="async"
        autoPlay={videoArtwork ? isOneOfOneFakimal || showEffects : true}
        onLoad={() => { markSpecimenArtworkLoaded(url!); setLoaded(true); }}
        onError={() => { setFailed(true); setLoaded(false); onImageError?.(); }}
        draggable={false}
        style={{ objectPosition: `${item.crop_x ?? 50}% ${item.crop_y ?? 50}%`, transform: cropZoom > 1 ? `scale(${cropZoom})` : undefined, transformOrigin: 'center', opacity: loaded ? 1 : 0, filter: finishArtFilter }}
      />}
      {showProceduralArt && (!showImg || !loaded) && <ProceduralArt species={item.species || item.name} seed={item.art_seed} element={item.element} secondary={item.secondary_element} />}
      <CardEffects card={item} visible={showEffects && effectsEnabled} quality={effectQuality} finishLayer="artwork" showMythicSweep={false} variationSeed={effectVariationSeed} forceEnabled={forceEffectsEnabled} reduceParticles={reduceParticles} />
      {showFinishStamp && (item.is_golden || item.is_monochrome) && <span
        className={`specimen-finish-art-overlay${item.is_golden ? ' is-golden' : ' is-monochrome'}`}
        aria-hidden="true"
      />}
      <CardParticles cosmetics={item.cosmetics} revealToken={particleRevealToken} visible={showEffects && effectsEnabled} quality={effectQuality} forceEnabled={forceEffectsEnabled} reduceParticles={reduceParticles} />
    </div>
    <div className="card-copy">
      <div className={`card-name ${nameClass(item.cosmetics)}`}>{displayName}</div>
      {details}
      <div className="specimen-meta">{metaLabel ?? <RarityBadge rarity={item.rarity} fusion={item.category === 'Fusion'} fakimal={item.category === 'Fakimal'} />}{item.is_custom_card && <span className="specimen-custom-card-label">CUSTOM CARD</span>}{item.is_golden && <span className="golden-finish-label">GOLDEN</span>}{item.is_monochrome && <span className="monochrome-finish-label">MONOCHROME</span>}<ElementPills card={item} small /></div>
      {status && <div className="specimen-status">{status}</div>}
      {credits && <div className="specimen-credits">{credits}</div>}
    </div>
    <CardEffects card={item} visible={showEffects && effectsEnabled} showMythicSweep={showMythicSweep} quality={effectQuality} finishLayer="frame" variationSeed={effectVariationSeed} forceEnabled={forceEffectsEnabled} reduceParticles={reduceParticles} />
    {(item.is_golden || item.is_monochrome) && showEffects && effectsEnabled && <span
      className={`specimen-finish-foil ${item.is_golden ? 'is-golden' : 'is-monochrome'}`}
      aria-hidden="true"
    ><i /><i /></span>}
    {isOneOfOneFakimal && effectsEnabled && showEffects && <span className="fakimal-one-of-one-effects" aria-hidden="true">
      <span className="fakimal-one-of-one-sheen" />
      {(reduceParticles ? oneOfOneParticles.slice(0, 12) : effectQuality === 'grid' ? oneOfOneParticles.slice(0, 48) : oneOfOneParticles).map((style, index) =>
        <i key={index} className="fakimal-one-of-one-sparkle" style={style} />)}
    </span>}
  </>;
  const style = { animationDelay: `${delay}ms` };
  return onClick
    ? <button ref={setCardRef} type="button" className={className} style={style} onClick={onClick} aria-label={ariaLabel} data-card-effects-visible={showEffects} data-card-effects-enabled={effectsEnabled} data-rarity-effects={item.cosmetics?.rarity_effects === 'off' ? 'off' : 'on'} data-testid={testId}>{contents}</button>
    : <article ref={setCardRef} className={className} style={style} data-card-effects-visible={showEffects} data-card-effects-enabled={effectsEnabled} data-rarity-effects={item.cosmetics?.rarity_effects === 'off' ? 'off' : 'on'} data-testid={testId}>{contents}</article>;
}
