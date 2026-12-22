import { useCallback, useEffect, useRef, useState } from "react";

const EASE = "cubic-bezier(0.2, 0.85, 0.25, 1)";
const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * The full player, a sheet that waits below the screen and is always ready: opening it only
 * slides it up, with nothing to build in the meantime. A finger can hold it halfway.
 */
export function usePlayerSheet() {
  const ref = useRef<HTMLDivElement | null>(null);
  const [open, setOpenState] = useState(false);
  /** Whether any of it is on screen. */
  const [shown, setShown] = useState(false);
  const openNow = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  /** Puts the sheet `y` pixels below its open place, sliding there or at once. */
  const place = useCallback((y: number, slide: boolean, then?: () => void) => {
    const sheet = ref.current;
    if (!sheet) return;
    clearTimeout(timer.current);
    const time = slide && !calm() ? 300 : 0;
    sheet.style.transition = time ? `transform ${time}ms ${EASE}` : "none";
    sheet.style.transform = `translate3d(0, ${Math.max(0, y)}px, 0)`;
    if (then) timer.current = setTimeout(then, time + 20);
  }, []);

  const setOpen = useCallback(
    (next: boolean) => {
      openNow.current = next;
      setOpenState(next);
      if (next) {
        const sheet = ref.current;
        if (sheet && sheet.style.visibility !== "visible") {
          sheet.style.visibility = "visible";
          place(window.innerHeight, false);
          // Read once, so the slide starts from below.
          void sheet.offsetHeight;
        }
        setShown(true);
        place(0, true);
      } else {
        place(window.innerHeight, true, () => {
          if (ref.current) ref.current.style.visibility = "hidden";
          setShown(false);
        });
      }
    },
    [place],
  );

  /** Follows a finger: `dy` from where it went down, up to open and down to close. */
  const drag = useCallback(
    (dy: number) => {
      const sheet = ref.current;
      if (!sheet) return;
      if (sheet.style.visibility !== "visible") {
        sheet.style.visibility = "visible";
        setShown(true);
      }
      place((openNow.current ? 0 : window.innerHeight) + dy, false);
    },
    [place],
  );

  /** The finger left: carry on the way it was going, or go back. */
  const release = useCallback(
    (dy: number, vy: number, cancelled: boolean) => {
      const was = openNow.current;
      const toward = was ? 1 : -1;
      const enough = dy * toward > window.innerHeight * 0.18 || vy * toward > 0.45;
      setOpen(!cancelled && enough ? !was : was);
    },
    [setOpen],
  );

  useEffect(() => () => clearTimeout(timer.current), []);

  /* The back gesture of the phone closes the player instead of leaving the page. */
  useEffect(() => {
    if (!open) return;
    type Watcher = { onclose: (() => void) | null; destroy(): void };
    const Watch = (window as unknown as { CloseWatcher?: new () => Watcher }).CloseWatcher;
    if (!Watch) return;
    const watcher = new Watch();
    watcher.onclose = () => setOpen(false);
    return () => {
      watcher.onclose = null;
      watcher.destroy();
    };
  }, [open, setOpen]);

  return { ref, open, shown, setOpen, drag, release };
}
export type PlayerSheet = ReturnType<typeof usePlayerSheet>;
