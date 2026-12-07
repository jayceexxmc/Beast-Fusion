import { useRef, type MouseEvent, type PointerEvent } from 'react';

function isRotated(element: HTMLElement) {
  return !!element.closest('.gsf-expanded[data-yk-orient="landscape"]')
    && window.matchMedia('(orientation: portrait)').matches;
}

/** CSS's 90-degree fallback needs physical Y movement mapped to logical scrollLeft. */
export function useRotatedHandScroll() {
  const gesture = useRef<{ id: number; y: number; left: number; scale: number; dragged: boolean } | null>(null);
  const suppressClick = useRef(false);
  return {
    onPointerDown(event: PointerEvent<HTMLDivElement>) {
      suppressClick.current = false;
      gesture.current = null;
      const hand = event.currentTarget;
      if (!event.isPrimary || !['touch', 'pen'].includes(event.pointerType)
        || !isRotated(hand) || hand.scrollWidth <= hand.clientWidth) return;
      gesture.current = {
        id: event.pointerId, y: event.clientY, left: hand.scrollLeft,
        scale: hand.getBoundingClientRect().height / hand.offsetWidth || 1, dragged: false,
      };
      // Do not capture a tap: its target must remain the card's play button.
    },
    onPointerMove(event: PointerEvent<HTMLDivElement>) {
      const drag = gesture.current;
      if (!drag || drag.id !== event.pointerId) return;
      if (!isRotated(event.currentTarget)) { gesture.current = null; return; }
      const distance = event.clientY - drag.y;
      if (!drag.dragged && Math.abs(distance) < 8) return;
      drag.dragged = true; suppressClick.current = true;
      event.preventDefault();
      if (!event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.setPointerCapture(event.pointerId);
      event.currentTarget.scrollLeft = drag.left - distance / drag.scale;
    },
    onPointerUp(event: PointerEvent<HTMLDivElement>) {
      if (gesture.current?.id !== event.pointerId) return;
      if (gesture.current.dragged) event.preventDefault();
      gesture.current = null;
    },
    onPointerCancel() { gesture.current = null; suppressClick.current = false; },
    onClickCapture(event: MouseEvent<HTMLDivElement>) {
      if (suppressClick.current && event.detail !== 0) {
        event.preventDefault(); event.stopPropagation(); suppressClick.current = false;
      }
    },
  };
}
