export type OfflineBackAction = 'close-disclosure' | 'close-game' | 'navigate-back' | 'exit-app';

export function resolveOfflineBackAction({
  hasOpenDisclosure,
  hasOpenGame,
  canGoBack,
}: {
  hasOpenDisclosure: boolean;
  hasOpenGame: boolean;
  canGoBack: boolean;
}): OfflineBackAction {
  if (hasOpenDisclosure) return 'close-disclosure';
  if (hasOpenGame) return 'close-game';
  if (canGoBack) return 'navigate-back';
  return 'exit-app';
}
