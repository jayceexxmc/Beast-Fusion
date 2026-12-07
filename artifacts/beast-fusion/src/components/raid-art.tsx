import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft } from 'lucide-react';
import { cardImageUrl } from '@/lib/beast-db';
import { isMp4ArtworkPath } from '@/components/card-artwork-media';

/** Displays only already-prefixed public raid paths (shared:/discovery:) via signed URLs, with a no-art fallback. */
export function RaidArt({ path, label, small = false, testId, enlarge = false, fit = 'cover' }: {
  path: string | null;
  label: string;
  small?: boolean;
  testId?: string;
  enlarge?: boolean;
  fit?: 'cover' | 'contain' | 'height';
}) {
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [zoomed, setZoomed] = useState(false);
  const [zoomFailed, setZoomFailed] = useState(false);
  const [heightFit, setHeightFit] = useState<'cover' | 'contain'>('contain');
  const imageRef = useRef<HTMLImageElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const launcher = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const isVideo = isMp4ArtworkPath(path);
  useEffect(() => {
    let alive = true; setSrc(null); setFailed(false); setZoomed(false); setHeightFit('contain');
    if (path && /^(shared|discovery):/.test(path)) cardImageUrl(path).then((u) => { if (alive) setSrc(u); }).catch(() => undefined);
    return () => { alive = false; };
  }, [path]);
  useEffect(() => {
    if (fit !== 'height') return;
    const media = isVideo ? videoRef.current : imageRef.current;
    const artBox = media?.parentElement;
    if (!media || !artBox) return;
    const updateFit = () => {
      const { width, height } = artBox.getBoundingClientRect();
      const mediaWidth = media instanceof HTMLVideoElement ? media.videoWidth : media.naturalWidth;
      const mediaHeight = media instanceof HTMLVideoElement ? media.videoHeight : media.naturalHeight;
      if (!mediaWidth || !mediaHeight || !width || !height) return;
      // Fill the available height for wide art without cropping its top or bottom.
      // If the source is narrower than the box, contain it instead of cropping vertically.
      setHeightFit(mediaWidth / mediaHeight > width / height ? 'cover' : 'contain');
    };
    const eventName = media instanceof HTMLVideoElement ? 'loadedmetadata' : 'load';
    if (media instanceof HTMLVideoElement ? media.readyState >= HTMLMediaElement.HAVE_METADATA : media.complete) updateFit();
    media.addEventListener(eventName, updateFit);
    const observer = new ResizeObserver(updateFit);
    observer.observe(artBox);
    return () => {
      media.removeEventListener(eventName, updateFit);
      observer.disconnect();
    };
  }, [failed, fit, isVideo, src]);
  useEffect(() => {
    if (!zoomed) return;
    const oldOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeButton.current?.focus();
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); setZoomed(false); }
      // The close button is the preview's only keyboard control.
      if (event.key === 'Tab') { event.preventDefault(); closeButton.current?.focus(); }
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => {
      document.body.style.overflow = oldOverflow;
      window.removeEventListener('keydown', closeOnEscape);
      if (launcher.current?.isConnected) launcher.current.focus({ preventScroll: true });
    };
  }, [zoomed]);
  const content = src && !failed
    ? isVideo
      ? <video ref={fit === 'height' ? videoRef : undefined} src={src} muted loop autoPlay playsInline preload="metadata" aria-label={enlarge ? `${label} artwork` : undefined} aria-hidden={!enlarge} role={enlarge ? 'img' : undefined} style={fit === 'height' ? { objectFit: heightFit } : undefined} onError={() => { setFailed(true); setZoomed(false); }} />
      : <img ref={fit === 'height' ? imageRef : undefined} src={src} alt={enlarge ? '' : `${label} artwork`} style={fit === 'height' ? { objectFit: heightFit } : undefined} onError={() => { setFailed(true); setZoomed(false); }} />
    : <span className="raid-art-fallback" aria-label={`${label}, no artwork`}>{label.trim().slice(0, 2).toUpperCase() || 'BR'}</span>;
  const fitClass = fit === 'cover' ? '' : 'raid-art--contain';
  return <>
    {enlarge && src && !failed
    ? <button ref={launcher} type="button" className={`raid-art raid-art--interactive ${small ? 'small' : ''} ${fitClass}`} onClick={event => { event.stopPropagation(); setZoomFailed(false); setZoomed(true); }} aria-label={`Enlarge ${label} artwork`} aria-haspopup="dialog" data-testid={testId}>{content}</button>
      : <div className={`raid-art ${small ? 'small' : ''} ${fitClass}`} data-testid={testId}>{content}</div>}
    {zoomed && src && !failed && createPortal(<div className="raid-art-zoom-backdrop" role="presentation" onClick={event => { event.stopPropagation(); setZoomed(false); }} data-testid="raid-art-zoom-backdrop">
      <div className="raid-art-zoom-dialog" role="dialog" aria-modal="true" aria-label={`${label} artwork`} onClick={(event) => event.stopPropagation()} data-testid="raid-art-zoom-dialog">
        <button ref={closeButton} type="button" className="btn secondary raid-art-zoom-close" onClick={() => setZoomed(false)} aria-label="Back to raid"> <ArrowLeft size={15} />Back</button>
        {zoomFailed ? <p className="raid-art-zoom-error" role="alert">This artwork could not be loaded. Close the preview and try again later.</p>
          : isVideo
            ? <video src={src} muted loop autoPlay playsInline preload="metadata" aria-label={`Enlarged artwork of ${label}`} onError={() => setZoomFailed(true)} />
            : <img src={src} alt={`Enlarged artwork of ${label}`} onError={() => setZoomFailed(true)} />}
        <div className="raid-art-zoom-label">{label}</div>
      </div>
    </div>, document.body)}
  </>;
}
