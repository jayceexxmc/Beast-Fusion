type SessionStorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
type ShopScrollTarget = Pick<Element, 'scrollIntoView'>;

const POST_BATTLE_EVENT_KEY = 'beast-fusion:roguelite:show-post-battle-event';

function browserSessionStorage(): SessionStorageLike | null {
  try {
    return typeof window === 'undefined' ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

export function markRoguelitePostBattleEvent(battleId?: string | null, storage = browserSessionStorage()) {
  try {
    storage?.setItem(POST_BATTLE_EVENT_KEY, battleId ?? '');
  } catch {
    // Navigation can still continue when browser storage is unavailable.
  }
}

export function consumeRoguelitePostBattleEvent(storage = browserSessionStorage()): { battleId: string | null } | null {
  try {
    if (!storage) return null;
    const value = storage?.getItem(POST_BATTLE_EVENT_KEY);
    if (value == null) return null;
    storage.removeItem(POST_BATTLE_EVENT_KEY);
    return { battleId: value || null };
  } catch {
    return null;
  }
}

export function continueToRogueliteShop(
  closeEvent: () => void,
  shopPanel: ShopScrollTarget | null,
  requestFrame: (callback: FrameRequestCallback) => number,
) {
  closeEvent();
  requestFrame(() => requestFrame(() => {
    shopPanel?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }));
}
