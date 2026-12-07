import type { CSSProperties } from 'react';

export function isMp4ArtworkPath(path?: string | null): boolean {
  return /\.mp4(?:$|[?#])/i.test(path ?? '');
}

export function CardArtworkMedia({
  src,
  path,
  alt = '',
  className,
  style,
  loading = 'lazy',
  fetchPriority,
  decoding,
  draggable = false,
  autoPlay = true,
  onLoad,
  onError,
}: {
  src: string;
  path?: string | null;
  alt?: string;
  className?: string;
  style?: CSSProperties;
  loading?: 'eager' | 'lazy';
  fetchPriority?: 'high' | 'low' | 'auto';
  decoding?: 'async' | 'sync' | 'auto';
  draggable?: boolean;
  autoPlay?: boolean;
  onLoad?: () => void;
  onError?: () => void;
}) {
  if (isMp4ArtworkPath(path)) {
    return <video
      className={className}
      src={src}
      muted
      loop
      playsInline
      autoPlay={autoPlay}
      preload={loading === 'eager' ? 'auto' : 'metadata'}
      aria-hidden={!alt}
      aria-label={alt || undefined}
      role={alt ? 'img' : undefined}
      draggable={draggable}
      onLoadedData={onLoad}
      onError={onError}
      style={{ ...style, pointerEvents: 'none' }}
      data-artwork-video="mp4"
    />;
  }

  return <img
    className={className}
    src={src}
    alt={alt}
    loading={loading}
    fetchPriority={fetchPriority}
    decoding={decoding}
    draggable={draggable}
    onLoad={onLoad}
    onError={onError}
    style={style}
  />;
}
