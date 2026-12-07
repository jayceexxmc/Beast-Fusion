import { useCallback, useEffect, useRef, type MouseEvent, type PointerEvent } from 'react';

const DEFAULT_TAPS_PER_SECOND = 3;

/** Fires once on press, then repeats while each pointer remains held. Keyboard clicks remain single taps. */
export function useTapHold(
  onTap: (event?: PointerEvent<HTMLButtonElement>) => void,
  tapsPerSecond = DEFAULT_TAPS_PER_SECOND,
) {
  const onTapRef = useRef(onTap);
  const timers = useRef(new Map<number, number>());
  onTapRef.current = onTap;

  const stop = useCallback((pointerId: number) => {
    const timer = timers.current.get(pointerId);
    if (timer != null) window.clearInterval(timer);
    timers.current.delete(pointerId);
  }, []);
  const stopAll = useCallback(() => {
    for (const timer of timers.current.values()) window.clearInterval(timer);
    timers.current.clear();
  }, []);

  const onPointerDown = useCallback((event: PointerEvent<HTMLButtonElement>) => {
    if ((event.pointerType === 'mouse' && event.button !== 0) || timers.current.has(event.pointerId)) return;
    event.preventDefault();
    try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* The browser may have already released this pointer. */ }
    onTapRef.current(event);
    timers.current.set(event.pointerId, window.setInterval(() => onTapRef.current(), 1000 / tapsPerSecond));
  }, [tapsPerSecond]);
  const onPointerUp = useCallback((event: PointerEvent<HTMLButtonElement>) => stop(event.pointerId), [stop]);
  const onClick = useCallback((event: MouseEvent<HTMLButtonElement>) => {
    if (event.detail === 0) onTapRef.current();
  }, []);
  const onContextMenu = useCallback((event: MouseEvent<HTMLButtonElement>) => event.preventDefault(), []);

  useEffect(() => {
    window.addEventListener('blur', stopAll);
    return () => {
      window.removeEventListener('blur', stopAll);
      stopAll();
    };
  }, [stopAll]);

  return {
    onPointerDown,
    onPointerUp,
    onPointerCancel: onPointerUp,
    onLostPointerCapture: onPointerUp,
    onClick,
    onContextMenu,
  };
}
