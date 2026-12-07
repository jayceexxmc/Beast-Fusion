const RELOAD_ATTEMPT_KEY = 'beast-fusion:asset-reload-attempt';
export const ASSET_RELOAD_COOLDOWN_MS = 60_000;

/** Only downloaded-module failures qualify, never ordinary rendering/game errors. */
export function isAssetLoadError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  return /failed to fetch dynamically imported module|error loading dynamically imported module|importing a module script failed|unable to preload css|loading (?:css )?chunk .+ failed/i.test(message);
}

type PreloadFailure = { payload?: unknown; preventDefault: () => void };
type RecoveryDependencies = {
  online: () => boolean;
  now: () => number;
  readAttempt: () => string | null;
  writeAttempt: (value: string) => void;
  reload: () => void;
};

export function recoverAssetLoadFailure(event: PreloadFailure, deps: RecoveryDependencies): boolean {
  if (!isAssetLoadError(event.payload) || !deps.online()) return false;
  try {
    const now = deps.now();
    const previous = deps.readAttempt();
    const age = now - Number(previous);
    if (previous !== null && Number.isFinite(age) && age >= 0 && age < ASSET_RELOAD_COOLDOWN_MS) return false;
    // Store before reloading: a persistent missing asset must not create a reload loop.
    deps.writeAttempt(String(now));
  } catch {
    // Without usable session storage, leave the explicit Reload game fallback available.
    return false;
  }
  event.preventDefault();
  deps.reload();
  return true;
}

export function installAssetLoadRecovery(): () => void {
  const onPreloadError = (event: Event) => recoverAssetLoadFailure(event as Event & PreloadFailure, {
    online: () => navigator.onLine,
    now: Date.now,
    readAttempt: () => sessionStorage.getItem(RELOAD_ATTEMPT_KEY),
    writeAttempt: value => sessionStorage.setItem(RELOAD_ATTEMPT_KEY, value),
    reload: () => window.location.reload(),
  });
  window.addEventListener('vite:preloadError', onPreloadError);
  return () => window.removeEventListener('vite:preloadError', onPreloadError);
}
