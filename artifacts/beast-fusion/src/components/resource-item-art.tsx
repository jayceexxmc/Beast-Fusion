import petPillArt from '@assets/generated_images/shop-pet-pill-icon.webp';
import variantTokenArt from '@assets/generated_images/shop-variant-token-icon.webp';
import './resource-item-art.css';

export type ResourceItemArtKind = 'pet-pill' | 'variant-token';

export function ResourceItemArt({ kind, size = 24 }: { kind: ResourceItemArtKind; size?: number }) {
  const image = kind === 'pet-pill' ? petPillArt : variantTokenArt;
  return <span
    className={`resource-item-art resource-item-art--${kind}`}
    style={{ width: size, height: size }}
    aria-hidden="true"
  >
    <img src={image} alt="" draggable={false} />
  </span>;
}
