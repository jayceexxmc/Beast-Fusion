type SavedScrollState = {
  x: number;
  y: number;
  rootOverflow: string;
  body: {
    position: string;
    top: string;
    left: string;
    right: string;
    width: string;
    overflow: string;
  };
};

let lockCount = 0;
let savedState: SavedScrollState | null = null;
let lockGeneration = 0;

function restoreScrollState(state: SavedScrollState) {
  const body = document.body;
  const root = document.documentElement;
  body.style.position = state.body.position;
  body.style.top = state.body.top;
  body.style.left = state.body.left;
  body.style.right = state.body.right;
  body.style.width = state.body.width;
  body.style.overflow = state.body.overflow;
  root.style.overflow = state.rootOverflow;
  window.scrollTo({ left: state.x, top: state.y, behavior: 'instant' });
}

/** Locks page scrolling while one or more modal dialogs are open. */
export function lockPageScroll(): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return () => undefined;

  if (lockCount === 0) {
    const body = document.body;
    const root = document.documentElement;
    const scrollBarWidth = Math.max(0, window.innerWidth - root.clientWidth);
    savedState = {
      x: window.scrollX,
      y: window.scrollY,
      rootOverflow: root.style.overflow,
      body: {
        position: body.style.position,
        top: body.style.top,
        left: body.style.left,
        right: body.style.right,
        width: body.style.width,
        overflow: body.style.overflow,
      },
    };

    body.style.position = 'fixed';
    body.style.top = `${-savedState.y}px`;
    body.style.left = `${-savedState.x}px`;
    body.style.right = `${scrollBarWidth}px`;
    body.style.width = 'auto';
    body.style.overflow = 'hidden';
    root.style.overflow = 'hidden';
  }

  lockCount += 1;
  const generation = lockGeneration;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    if (generation !== lockGeneration) return;
    lockCount = Math.max(0, lockCount - 1);
    if (lockCount !== 0 || !savedState) return;

    const state = savedState;
    savedState = null;
    restoreScrollState(state);
  };
}

/** Releases a modal scroll lock only when the page resumed without an open modal. */
export function recoverStalePageScrollLock(): boolean {
  if (lockCount === 0 || !savedState) return false;
  if (document.body.classList?.contains('complex-match-immersive')) return false;
  if (document.querySelector('dialog[open], [role="dialog"][aria-modal="true"], [role="alertdialog"][aria-modal="true"]')) {
    return false;
  }

  const state = savedState;
  savedState = null;
  lockCount = 0;
  lockGeneration += 1;
  restoreScrollState(state);
  return true;
}
