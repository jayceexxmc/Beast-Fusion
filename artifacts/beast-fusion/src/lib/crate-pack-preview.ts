export function resolveCratePackPreviewImage({
  imagePath,
  loadedUrl,
  loading,
  fallbackUrl,
}: {
  imagePath?: string | null;
  loadedUrl?: string | null;
  loading: boolean;
  fallbackUrl: string;
}) {
  if (loadedUrl) return loadedUrl;
  if (imagePath && loading) return null;
  return fallbackUrl;
}
