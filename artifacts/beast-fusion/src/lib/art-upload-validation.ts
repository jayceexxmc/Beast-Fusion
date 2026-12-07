export const STILL_ART_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
export const FAKIMAL_ART_TYPES = [...STILL_ART_TYPES, 'image/gif', 'video/mp4'];
export const CUSTOM_VOUCHER_ART_TYPES = [...STILL_ART_TYPES, 'image/gif', 'video/mp4'];
export const CUSTOM_TROPHY_ART_TYPES = [...STILL_ART_TYPES, 'image/gif'];

export const FAKIMAL_ART_MAX_BYTES = 8 * 1024 * 1024;
export const CUSTOM_VOUCHER_ART_MAX_BYTES = 4 * 1024 * 1024;
export const CUSTOM_TROPHY_ART_MAX_BYTES = 8 * 1024 * 1024;

export function validateFakimalArt(file: Pick<File, 'type' | 'size'>): string | null {
  if (!FAKIMAL_ART_TYPES.includes(file.type)) return 'Use a PNG, JPEG, WebP, or GIF image, or an MP4 video for Fakimal art.';
  if (file.size <= 0) return 'The Fakimal art file is empty.';
  if (file.size > FAKIMAL_ART_MAX_BYTES) return 'Fakimal art must be 8 MB or smaller.';
  return null;
}

export function validateCustomVoucherArt(file: Pick<File, 'type' | 'size'>): string | null {
  if (!CUSTOM_VOUCHER_ART_TYPES.includes(file.type)) return 'Use a PNG, JPEG, WebP, or GIF image, or an MP4 video for custom-card art.';
  if (file.size <= 0) return 'The custom-card art file is empty.';
  if (file.size > CUSTOM_VOUCHER_ART_MAX_BYTES) return 'Custom-card art must be 4 MB or smaller.';
  return null;
}

export function validateCustomTrophyArt(file: Pick<File, 'type' | 'size'>): string | null {
  if (!CUSTOM_TROPHY_ART_TYPES.includes(file.type)) return 'Use a PNG, JPEG, WebP, or GIF image for trophy art.';
  if (file.size > CUSTOM_TROPHY_ART_MAX_BYTES) return 'Trophy art must be 8 MB or smaller.';
  return null;
}
