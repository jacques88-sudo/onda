import { useEffect, useRef } from "react";

import logo from "@/assets/logo.svg";
import { Cover } from "@/components/Cover";
import type { Clip } from "@/hooks/use-clock";
import { CLIP, LEAD } from "@/lib/clock";
import { albumOf } from "@/lib/music";

const CREAM = "var(--ck-cream)";
const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const secondsOf = (now: Date) =>
  now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds() + now.getMilliseconds() / 1000;
/** Half a turn at most, whichever way is shorter. */
const shortWay = (seconds: number) => ((((seconds + 21_600) % 43_200) + 43_200) % 43_200) - 21_600;

/** With few numbers, farther out, there is room for a larger cover. */
export const Dial = ({ minutes = [], few = false }: { minutes?: number[]; few?: boolean }) => (
  <>
    {Array.from({ length: 60 }, (_, i) => (
      <path
        key={i}
        d={i % 5 ? "M200 16V21" : "M200 14V27"}
        stroke={CREAM}
        strokeOpacity={i % 5 ? 0.35 : 0.9}
        strokeWidth={i % 5 ? 1.3 : 3}
        strokeLinecap="round"
        transform={`rotate(${i * 6} 200 200)`}
      />
    ))}
    {Array.from({ length: 12 }, (_, i) => {
      if (few && i % 3 !== 2) return null;
      const angle = ((i + 1) * Math.PI) / 6;
      const far = few ? 155 : 141;
      return (
        <text key={i} x={200 + far * Math.sin(angle)} y={200 - far * Math.cos(angle)}>
          {i + 1}
        </text>
      );
    })}
    {minutes.map((minute) => (
      <circle
        key={minute}
        cx="200"
        cy="34.5"
        r="3.4"
        fill="var(--ck-hand)"
        transform={`rotate(${minute / 2} 200 200)`}
      />
    ))}
  </>
);

export const Hand = ({ path, width, edge = 2 }: { path: string; width: number; edge?: number }) => (
  <>
    <path d={path} className="ck-shade" strokeWidth={width + edge} transform="translate(2 3)" />
    <path d={path} stroke={CREAM} strokeWidth={width} strokeLinecap="round" />
  </>
);

/** A record with the hands of a clock; the cover of the song turns in the middle while it plays. */
export function ClockFace({ clip, minutes }: { clip: Clip | null; minutes: number[] }) {
  const hours = useRef<SVGGElement>(null);
  const mins = useRef<SVGGElement>(null);
  const secs = useRef<SVGGElement>(null);
  const ring = useRef<SVGCircleElement>(null);
  /** Seconds between the true time and the one shown, and how it got there. */
  const way = useRef({ from: 0, to: 0, since: 0, shown: 0 });

  useEffect(() => {
    const target = clip?.tried
      ? shortWay(clip.song.minute * 60 - secondsOf(new Date()) - Math.min(LEAD, clip.song.at))
      : 0;
    way.current = { ...way.current, from: way.current.shown, to: target, since: performance.now() };
  }, [clip]);

  useEffect(() => {
    let frame = 0;
    const still = calm();
    const draw = () => {
      const w = way.current;
      const k = still ? 1 : Math.min(1, (performance.now() - w.since) / 1400);
      const eased = k < 0.5 ? 4 * k ** 3 : 1 - (2 - 2 * k) ** 3 / 2;
      w.shown = w.from + (w.to - w.from) * eased;
      const now = secondsOf(new Date()) + w.shown;
      const turn = (hand: SVGGElement | null, angle: number) =>
        hand?.setAttribute("transform", `rotate(${angle % 360} 200 200)`);
      turn(hours.current, now / 120);
      turn(mins.current, now / 10);
      turn(secs.current, now * 6);
      const played = clip ? Math.min(1, (Date.now() - clip.began) / (CLIP * 1000)) : 0;
      ring.current?.setAttribute("stroke-dasharray", `${played * 100} 100`);
      frame = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, [clip]);

  const track = clip?.song.track;
  return (
    <div className="ck-clock" data-playing={clip !== null} role="img" aria-label="Orologio">
      <div className="ck-wax" />
      <div className="ck-label">
        {track ? (
          <Cover
            key={track.id}
            coverId={track.cover_id}
            seed={albumOf(track)}
            priority
            round
            person={false}
            className="size-full"
          />
        ) : (
          <>
            <img src={logo} alt="" />
            <b>Onda</b>
          </>
        )}
      </div>
      <svg viewBox="0 0 400 400" aria-hidden="true" fill="none">
        <circle
          ref={ring}
          className="ck-ring"
          cx="200"
          cy="200"
          r="196"
          strokeWidth="5"
          strokeLinecap="round"
          pathLength="100"
          strokeDasharray="0 100"
          transform="rotate(-90 200 200)"
        />
        <Dial minutes={minutes} />
        <g ref={hours}>
          <Hand path="M200 222V104" width={11} />
        </g>
        <g ref={mins}>
          <Hand path="M200 226V46" width={7} />
        </g>
        <g ref={secs}>
          <path d="M200 238V34" stroke="var(--ck-hand)" strokeWidth="2.6" strokeLinecap="round" />
          <rect x="195" y="24" width="10" height="20" rx="3" fill="var(--ck-hand)" />
        </g>
        <circle cx="200" cy="200" r="9" fill="var(--ck-hand)" />
        <circle cx="200" cy="200" r="3.5" fill="var(--ck-wax)" />
      </svg>
    </div>
  );
}
