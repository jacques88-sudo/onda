import { useId } from "react";

import waves from "@/assets/waves.svg";
import type { ArtId, ThemeId } from "@/lib/look";

const HUES = ["violet", "magenta", "red", "orange", "yellow", "green", "teal"] as const;
const hue = (at: number) => `var(--${HUES[at % HUES.length]!})`;

/** Heights of the bars, as a song would leave them for a moment. */
const BARS = [
  34, 52, 78, 60, 96, 72, 110, 88, 64, 100, 124, 92, 70, 104, 82, 56, 90, 116, 76, 48, 66, 40,
];

/** One of the drawings of the home, in the colours of the theme it is under. */
export function HomeArt({ art, theme }: { art: Exclude<ArtId, "none">; theme: ThemeId }) {
  const id = useId();
  // The first drawing of Onda, with every shade it had.
  if (art === "waves" && theme === "onda") return <img src={waves} alt="" />;
  if (art === "waves")
    return (
      <svg viewBox="0 26 412 164" preserveAspectRatio="none" fill="none" strokeWidth={15}>
        {[0, 1, 2, 3, 4].map((line) => (
          <g key={line}>
            <linearGradient id={`${id}${line}`} gradientUnits="userSpaceOnUse" x1="0" x2="412">
              <stop stopColor={hue(line)} />
              <stop offset="0.55" stopColor={hue(line + 1)} />
              <stop offset="1" stopColor={hue(line + 2)} />
            </linearGradient>
            <path
              d="M-10 95C80 118 165 46 270 46S385 62 424 66"
              transform={`translate(0 ${line * 21})`}
              stroke={`url(#${id}${line})`}
            />
          </g>
        ))}
      </svg>
    );
  if (art === "record")
    return (
      <svg
        viewBox="0 0 412 164"
        preserveAspectRatio="xMaxYMin meet"
        fill="none"
        className="art-fade"
      >
        {Array.from({ length: 14 }, (_, ring) => (
          <circle
            key={ring}
            cx={300}
            cy={148}
            r={30 + ring * 17}
            stroke={hue(ring)}
            strokeWidth={ring % 3 === 0 ? 9 : 4}
            strokeOpacity={1 - ring * 0.055}
          />
        ))}
        <circle cx={300} cy={148} r={17} fill="var(--primary)" />
      </svg>
    );
  if (art === "bars")
    return (
      <svg viewBox="0 0 412 164" preserveAspectRatio="none">
        <linearGradient id={id} gradientUnits="userSpaceOnUse" x1="0" x2="412">
          {HUES.map((name, i) => (
            <stop key={name} offset={i / (HUES.length - 1)} stopColor={`var(--${name})`} />
          ))}
        </linearGradient>
        <g fill={`url(#${id})`}>
          {BARS.map((height, i) => (
            <rect key={i} x={6 + i * 18.4} y={176 - height} width={12} height={height} rx={6} />
          ))}
        </g>
      </svg>
    );
  return (
    // The sun keeps its shape and the hills go as far as the screen does.
    <svg>
      <svg viewBox="0 0 412 164" preserveAspectRatio="xMaxYMin meet">
        <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
          <stop stopColor="var(--yellow)" />
          <stop offset="0.45" stopColor="var(--orange)" />
          <stop offset="1" stopColor="var(--magenta)" />
        </linearGradient>
        <mask id={`${id}cut`}>
          <rect width="412" height="164" fill="white" />
          {[92, 106, 121, 137].map((y, i) => (
            <rect key={y} y={y} width="412" height={3 + i * 1.6} fill="black" />
          ))}
        </mask>
        <circle cx={270} cy={122} r={74} fill={`url(#${id})`} mask={`url(#${id}cut)`} />
      </svg>
      <svg viewBox="0 0 412 164" preserveAspectRatio="none">
        <path
          d="M0 128C60 112 110 112 160 124S250 146 300 134 380 112 412 118V164H0Z"
          fill="var(--violet)"
        />
        <path d="M0 146C70 132 120 134 190 146S330 156 412 138V164H0Z" fill="var(--teal)" />
      </svg>
    </svg>
  );
}
