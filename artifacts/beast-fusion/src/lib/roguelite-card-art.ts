/**
 * Roguelite RPCs tag catalog artwork with `shared:`. Leave untagged paths alone:
 * older owned cards may reference the player's card-art bucket instead.
 */
export function rogueliteCardImagePath(path?: string | null): string | null {
  return path || null;
}

/**
 * A Roguelite victory reward can carry both the owned-card path and its public
 * catalog path. Older saved rewards put the raw catalog path in image_path,
 * which the client mistakes for a private card-art path.
 */
export function rogueliteRewardCardImagePath(
  imagePath?: string | null,
  sharedImagePath?: string | null,
): string | null {
  if (!sharedImagePath) return imagePath || null;
  const publicPath = sharedImagePath.startsWith('shared:')
    ? sharedImagePath.slice('shared:'.length)
    : sharedImagePath;
  const normalizedImagePath = imagePath?.startsWith('shared:')
    ? imagePath.slice('shared:'.length)
    : imagePath;
  if (!imagePath || normalizedImagePath === publicPath) return `shared:${publicPath}`;
  return imagePath;
}
