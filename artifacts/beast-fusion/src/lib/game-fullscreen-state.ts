const activeGameTokens = new Set<string>();
const listeners = new Set<() => void>();
let nativeFullscreenActive = false;

function publishChange() {
  for (const listener of listeners) listener();
}

export function setGameFullscreenActive(token: string, active: boolean) {
  let changed = false;
  if (active && !activeGameTokens.has(token)) {
    activeGameTokens.add(token);
    changed = true;
  } else if (!active) {
    changed = activeGameTokens.delete(token);
  }
  if (changed) publishChange();
}

export function setNativeFullscreenActive(active: boolean) {
  if (nativeFullscreenActive === active) return;
  nativeFullscreenActive = active;
  publishChange();
}

export function isGameFullscreenActive() {
  return nativeFullscreenActive || activeGameTokens.size > 0;
}

export function subscribeGameFullscreenState(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
