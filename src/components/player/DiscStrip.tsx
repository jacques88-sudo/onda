import { useLayoutEffect, useRef } from "react";

import { VinylRecord } from "@/components/Cover";
import { usePlayer } from "@/components/player/PlayerProvider";
import type { PlayerSheet } from "@/components/player/sheet";
import { usePan } from "@/hooks/use-pan";
import { albumOf } from "@/lib/music";
import { nextIndex, prevIndex } from "@/lib/queue";

/** The record on the turntable with its neighbours: drag sideways to change, down to close. */
export function DiscStrip({ sheet }: { sheet: PlayerSheet }) {
  const { queue, index, repeat, playing, next, prev } = usePlayer();
  const strip = useRef<HTMLDivElement>(null);
  const around = repeat === "one" ? "all" : repeat;
  const after = nextIndex(index, queue.length, around);
  const before = prevIndex(index, queue.length, around);
  const current = queue[index];
  const nextTrack = after === null || after === index ? undefined : queue[after];
  const prevTrack = before === index || before === after ? undefined : queue[before];

  /* Whatever changed the track, the finger, a button or the end of a song, the records slide
     from where they were: the new one is already in place and only the strip moves. */
  const last = useRef({ id: current?.id, next: nextTrack?.id, prev: prevTrack?.id, dx: 0 });
  useLayoutEffect(() => {
    const was = last.current;
    last.current = { id: current?.id, next: nextTrack?.id, prev: prevTrack?.id, dx: 0 };
    const node = strip.current;
    if (!node || !current || was.id === current.id) return;
    const width = node.offsetWidth;
    const from =
      was.next === current.id ? width + was.dx : was.prev === current.id ? -width + was.dx : null;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    node.style.transform = "";
    const time = { duration: 300, easing: "cubic-bezier(0.2, 0.85, 0.25, 1)" };
    if (from === null) node.animate({ opacity: [0.2, 1] }, time);
    else node.animate({ transform: [`translate3d(${from}px, 0, 0)`, "none"] }, time);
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
      const x = free ? dx : dx * 0.25;
      last.current.dx = x;
      if (strip.current) strip.current.style.transform = `translate3d(${x}px, 0, 0)`;
    },
    onEnd: ({ axis, dx, dy, vx, vy }, cancelled) => {
      if (axis === "y") {
        sheet.release(dy, vy, cancelled);
        return;
      }
      const node = strip.current;
      if (!node) return;
      const far = Math.abs(dx) > node.offsetWidth * 0.28 || Math.abs(vx) > 0.4;
      if (!cancelled && far && dx < 0 && nextTrack) next();
      else if (!cancelled && far && dx > 0 && prevTrack) prev(true);
      else {
        const back = [`translate3d(${last.current.dx}px, 0, 0)`, "none"];
        last.current.dx = 0;
        node.style.transform = "";
        node.animate({ transform: back }, { duration: 220, easing: "ease-out" });
      }
    },
  });

  if (!current) return null;
  const places = [
    { track: prevTrack, side: -1 },
    { track: current, side: 0 },
    { track: nextTrack, side: 1 },
  ];
  return (
    <div className="disc-stage" {...pan}>
      <div ref={strip} className="disc-strip">
        {places.map(
          ({ track, side }) =>
            track && (
              <div
                key={track.id}
                aria-hidden={side !== 0}
                className="disc-place"
                style={{ left: `${side * 100}%` }}
              >
                <VinylRecord
                  coverId={track.cover_id}
                  seed={albumOf(track)}
                  playing={side === 0 && playing && sheet.shown}
                  className="disc-large"
                />
              </div>
            ),
        )}
      </div>
    </div>
  );
}
