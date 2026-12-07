import type { CardVariant } from './discovery-art-db';

export type AdminVariantSort = 'name' | 'newest_art';
type SortableVariant = Pick<CardVariant, 'id' | 'parent_name' | 'label' | 'image_path' | 'art_uploaded_at'>;

function artTime(variant: SortableVariant) {
  const time = variant.image_path && variant.art_uploaded_at ? Date.parse(variant.art_uploaded_at) : NaN;
  return Number.isFinite(time) ? time : -Infinity;
}

export function compareAdminVariants(a: SortableVariant, b: SortableVariant, sort: AdminVariantSort) {
  if (sort === 'newest_art') {
    const aTime = artTime(a);
    const bTime = artTime(b);
    if (aTime !== bTime) return aTime > bTime ? -1 : 1;
  }
  return (a.parent_name ?? '').localeCompare(b.parent_name ?? '')
    || a.label.localeCompare(b.label) || a.id.localeCompare(b.id);
}
