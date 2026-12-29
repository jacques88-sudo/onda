import { useLayoutEffect, useRef } from "react";

import { usePlayer } from "@/components/player/PlayerProvider";
import type { PlayerSheet } from "@/components/player/sheet";
import { Turntable } from "@/components/player/Turntable";
import { usePan } from "@/hooks/use-pan";
import { nextIndex, prevIndex } from "@/lib/queue";

const SLIDE = { duration: 320, easing: "cubic-bezier(0.2, 0.85, 0.25, 1)" };

/** The turntable in the hand: its record is dragged sideways to change, down to close. */
export function DiscStrip({
  sheet,
  onScrub,
}: {
  sheet: PlayerSheet;
  onScrub: (seconds: number | null) => void;
}) {
  const { queue, index, repeat, next, prev } = usePlayer();
  const stage = useRef<HTMLDivElement>(null);
  const around = repeat === "one" ? "all" : repeat;
  const after = nextIndex(index, queue.length, around);
  const before = prevIndex(index, queue.length, around);
  const current = queue[index];
  const nextTrack = after === null || after === index ? undefined : queue[after];
  const prevTrack = before === index || before === after ? undefined : queue[before];

  /** The record and its sleeve go together; the turntable stays. */
  const discs = () => [
    ...(stage.current?.querySelectorAll<HTMLElement>(".tt-record, .tt-sleeve") ?? []),
  ];
  const slideTo = (x: number) => {
    for (const disc of discs()) disc.style.setProperty("--slide", `${x}px`);
  };

  /* Whatever changed the track, the finger, a button or the end of a song, the new record comes
     in from its side of the queue. */
  const last = useRef({ id: current?.id, next: nextTrack?.id, prev: prevTrack?.id, dx: 0 });
  useLayoutEffect(() => {
    const was = last.current;
    last.current = { id: current?.id, next: nextTrack?.id, prev: prevTrack?.id, dx: 0 };
    if (!stage.current || !current || was.id === current.id) return;
    slideTo(0);
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const side = was.next === current.id ? 1 : was.prev === current.id ? -1 : 0;
    const from = side * stage.current.offsetWidth;
    for (const disc of discs())
      disc.animate({ transform: [`translateX(${from}px)`, "none"], opacity: [0.2, 1] }, SLIDE);
  }, [current, nextTrack, prevTrack]);

  const pan = usePan({
    accepts: (axis, _, dy) => axis === "x" || dy > 0,
    onMove: ({ axis, dx, dy }) => {
      if (axis === "y") {
        sheet.drag(dy);
        return;
      }
      // Nothing on that side: it gives a little and holds.
      const free = dx < 0 ? nextTrack : prevTrack;
      last.current.dx = free ? dx : dx * 0.25;
      slideTo(last.current.dx);
    },
    onEnd: ({ axis, dx, dy, vx, vy }, cancelled) => {
      if (axis === "y") {
        sheet.release(dy, vy, cancelled);
        return;
      }
      if (!stage.current) return;
      const far = Math.abs(dx) > stage.current.offsetWidth * 0.28 || Math.abs(vx) > 0.4;
      if (!cancelled && far && dx < 0 && nextTrack) next();
      else if (!cancelled && far && dx > 0 && prevTrack) prev(true);
      else {
        const back = [`translateX(${last.current.dx}px)`, "none"];
        last.current.dx = 0;
        slideTo(0);
        for (const disc of discs()) disc.animate({ transform: back }, SLIDE);
      }
    },
  });

  if (!current) return null;
  return (
    <div ref={stage} className="disc-stage" {...pan}>
      <Turntable small shown={sheet.shown} onScrub={onScrub} />
    </div>
  );
}
