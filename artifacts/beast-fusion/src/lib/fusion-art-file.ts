export const FUSION_ART_ACCEPT = '.jpg,.jpeg,.png,.webp,image/jpeg,image/jpg,image/png,image/webp';
const SUPPORTED = new Set(['image/jpeg', 'image/jpg', 'image/pjpeg', 'image/png', 'image/webp']);
/** File pickers sometimes return an alias or no MIME type for phone JPGs. */
export async function validateFusionArtFile(file: File): Promise<File> {
  const type = file.type.toLowerCase();
  const fallback = (!type || type === 'application/octet-stream') && /\.(jpe?g|png|webp)$/i.test(file.name);
  if (!SUPPORTED.has(type) && !fallback) throw new Error('Choose a JPG/JPEG, PNG, or WebP image.');
  if (file.size > 8 * 1024 * 1024) throw new Error('Image must be 8 MB or smaller.');
  const bytes = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  let actual: string;
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) actual = 'image/jpeg';
  else if ([137, 80, 78, 71, 13, 10, 26, 10].every((byte, i) => bytes[i] === byte)) actual = 'image/png';
  else if (String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF' && String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP') actual = 'image/webp';
  else throw new Error('This file is not a JPG/JPEG, PNG, or WebP image. Export it as a still image and try again.');
  return file.type === actual ? file : new File([file], file.name, { type: actual, lastModified: file.lastModified });
}
