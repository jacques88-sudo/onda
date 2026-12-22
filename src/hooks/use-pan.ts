import { useRef, type PointerEvent } from "react";

export interface Pan {
  axis: "x" | "y";
  /** How far the finger went, in pixels. */
  dx: number;
  dy: number;
  /** How fast it was going when it left, in pixels a millisecond. */
  vx: number;
  vy: number;
}

/** Pixels before a touch counts as a drag rather than a tap. */
const SLOP = 8;

/**
 * Follows a finger dragged along one direction. The handlers move things straight away, without
 * drawing the page again; the element needs `touch-action` so the browser leaves the drag to them.
 */
export function usePan(handlers: {
  /** Says whether a drag that way means something here. */
  accepts: (axis: Pan["axis"], dx: number, dy: number) => boolean;
  onMove: (pan: Pan) => void;
  onEnd: (pan: Pan, cancelled: boolean) => void;
}) {
  const drag = useRef<{
    id: number;
    x: number;
    y: number;
    last: { x: number; y: number; at: number };
    pan: Pan | null;
  } | null>(null);

  const onPointerDown = (event: PointerEvent<HTMLElement>) => {
    if (drag.current || (event.pointerType === "mouse" && event.button !== 0)) return;
    const { clientX: x, clientY: y } = event;
    drag.current = { id: event.pointerId, x, y, last: { x, y, at: event.timeStamp }, pan: null };
  };

  const onPointerMove = (event: PointerEvent<HTMLElement>) => {
    const now = drag.current;
    if (!now || now.id !== event.pointerId) return;
    const dx = event.clientX - now.x;
    const dy = event.clientY - now.y;
    if (!now.pan) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) < SLOP) return;
      const axis = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
      if (!handlers.accepts(axis, dx, dy)) {
        drag.current = null;
        return;
      }
      // From here on this is not a tap: the button underneath must not react.
      event.currentTarget.setPointerCapture(event.pointerId);
      now.pan = { axis, dx: 0, dy: 0, vx: 0, vy: 0 };
    }
    const time = Math.max(1, event.timeStamp - now.last.at);
    // A little of the speed before, so one uneven step does not decide.
    now.pan = {
      axis: now.pan.axis,
      dx,
      dy,
      vx: 0.7 * ((event.clientX - now.last.x) / time) + 0.3 * now.pan.vx,
      vy: 0.7 * ((event.clientY - now.last.y) / time) + 0.3 * now.pan.vy,
    };
    now.last = { x: event.clientX, y: event.clientY, at: event.timeStamp };
    handlers.onMove(now.pan);
  };

  const finish = (cancelled: boolean) => (event: PointerEvent<HTMLElement>) => {
    const now = drag.current;
    if (!now || now.id !== event.pointerId) return;
    drag.current = null;
    if (!now.pan) return;
    // A finger that stopped before leaving throws nothing.
    if (event.timeStamp - now.last.at > 80) now.pan = { ...now.pan, vx: 0, vy: 0 };
    handlers.onEnd(now.pan, cancelled);
  };

  return {
    onPointerDown,
    onPointerMove,
    onPointerUp: finish(false),
    onPointerCancel: finish(true),
  };
}
