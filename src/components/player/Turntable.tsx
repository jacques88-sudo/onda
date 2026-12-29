import { Pause, Play } from "lucide-react";
import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from "react";

import { Cover } from "@/components/Cover";
import { usePlayer, useProgress } from "@/components/player/PlayerProvider";
import { angleAt, clampAngle, playedAt, stepArm, type ArmState } from "@/lib/tonearm";
import { albumOf } from "@/lib/music";

const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
/** The body is as many sheets one above the other: this way its corners are round in depth too. */
const sheets = (count: number, from: number, to: number) =>
  Array.from({ length: count }, (_, i) => from + ((to - from) * i) / (count - 1));
/** Fewer on a phone, where it is small and every sheet weighs on opening the player. */
const DESK = { body: sheets(12, -37.4, 0), platter: sheets(5, 3, 19) };
const HAND = { body: sheets(7, -37.4, 0), platter: sheets(3, 6, 18) };
const TURN_MS = 6500;

/** The grooves, drawn once. */
function drawWax(canvas: HTMLCanvasElement | null) {
  const pen = canvas?.getContext("2d");
  if (!canvas || !pen || canvas.dataset["drawn"]) return;
  canvas.dataset["drawn"] = "true";
  const half = canvas.width / 2;
  const ring = (radius: number, colour: string, width: number) => {
    pen.strokeStyle = colour;
    pen.lineWidth = width;
    pen.beginPath();
    pen.arc(half, half, radius, 0, 7);
    pen.stroke();
  };
  pen.fillStyle = "#0d0c0f";
  pen.beginPath();
  pen.arc(half, half, half - 1, 0, 7);
  pen.fill();
  for (let r = 395; r < 604; r += 2) {
    const uneven = Math.abs(Math.sin(r * 12.9898) * 43758.5453) % 1;
    ring(r, `rgba(255,255,255,${0.02 + uneven * 0.085})`, 1);
  }
  // The silence between one song and the next.
  for (const r of [430, 486, 548]) ring(r, "#060507", 5);
  ring(half - 3, "#ffffff33", 2);
}

/** The record gains and loses speed as on a real motor. */
function useMotor(running: boolean) {
  const record = useRef<HTMLDivElement>(null);
  const motor = useRef<{ spin: Animation; speed: number } | null>(null);
  useEffect(() => {
    const node = record.current;
    if (!node || calm()) return;
    motor.current ??= {
      spin: node.animate(
        { transform: ["rotate(0deg)", "rotate(360deg)"] },
        { duration: TURN_MS, iterations: Infinity },
      ),
      speed: 0,
    };
    const engine = motor.current;
    const goal = running ? 1 : 0;
    let frame = 0;
    // The time of a frame can be a little before the moment it was asked for.
    let last = performance.now();
    const step = (now: number) => {
      engine.speed += (goal - engine.speed) * (1 - Math.exp(-Math.max(0, now - last) / 330));
      last = now;
      if (Math.abs(goal - engine.speed) < 0.01) engine.speed = goal;
      if (engine.speed === 0) engine.spin.pause();
      else {
        engine.spin.playbackRate = engine.speed;
        if (engine.spin.playState !== "running") engine.spin.play();
      }
      if (engine.speed !== goal) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [running]);
  useEffect(
    () => () => {
      motor.current?.spin.cancel();
      motor.current = null;
    },
    [],
  );
  return record;
}

/** The arm goes along with the song; taken by its head and let go elsewhere, the song follows. */
function Arm({ still, onScrub }: { still: boolean; onScrub: (seconds: number | null) => void }) {
  const { playing, seek, toggle } = usePlayer();
  const { time, duration } = useProgress();
  const arm = useRef<SVGGElement>(null);
  const shade = useRef<SVGPathElement>(null);
  const state = useRef<ArmState | null>(null);
  const held = useRef<{ x: number; angle: number; width: number } | null>(null);
  const target = angleAt(duration > 0 ? time / duration : 0);

  function place() {
    if (!state.current) return;
    const { angle, up } = state.current;
    const turn = (angle * 180) / Math.PI;
    const far = 5 + up * 13;
    arm.current?.setAttribute(
      "transform",
      `translate(${857 - up * 1.5} ${150 - up * 4}) rotate(${turn}) scale(${1 + up * 0.012})`,
    );
    shade.current?.setAttribute(
      "transform",
      `translate(${857 + far * 0.55} ${150 + far}) rotate(${turn})`,
    );
  }

  useEffect(() => {
    // On opening it is at the edge, and goes to where the song is.
    state.current ??= { angle: target, up: playing ? 0 : 1, moving: false };
    if (calm()) state.current = { angle: target, up: playing ? 0 : 1, moving: false };
    place();
    if (still) return;
    let frame = 0;
    let last = performance.now();
    const step = (now: number) => {
      if (held.current || !state.current) return;
      const settled = stepArm(
        state.current,
        target,
        playing,
        Math.min(50, Math.max(0, now - last)),
      );
      last = now;
      place();
      if (!settled) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [target, playing, still]);

  function onPointerDown(event: PointerEvent<SVGPathElement>) {
    if (!state.current || duration <= 0 || event.button !== 0) return;
    event.preventDefault();
    // The arm is taken, not the record under it.
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    const width = event.currentTarget.ownerSVGElement?.clientWidth ?? 1000;
    held.current = { x: event.clientX, angle: state.current.angle, width };
    state.current.up = 1;
    place();
  }
  function onPointerMove(event: PointerEvent) {
    const from = held.current;
    if (!from || !state.current) return;
    // How far the head goes for each pixel of the hand.
    state.current.angle = clampAngle(from.angle - (event.clientX - from.x) / (from.width * 0.43));
    place();
    onScrub((playedAt(state.current.angle) ?? 0) * duration);
  }
  function onPointerUp(event: PointerEvent) {
    const from = held.current;
    if (!from || !state.current) return;
    held.current = null;
    onScrub(null);
    if (event.type === "pointercancel" || Math.abs(state.current.angle - from.angle) < 0.002) {
      state.current.up = playing ? 0 : 1;
      place();
      return;
    }
    const played = playedAt(state.current.angle);
    // Put down outside the record: silence.
    if (played === null) {
      if (playing) toggle();
      return;
    }
    seek(Math.min(played * duration, duration - 1));
    if (!playing) toggle();
  }

  return (
    <svg className="tt-arm" viewBox="0 0 1000 730">
      <circle cx="860" cy="156" r="58" opacity=".2" />
      <circle cx="857" cy="150" r="58" fill="var(--tt-knob-low)" />
      <circle cx="857" cy="148.5" r="56.5" fill="var(--tt-knob)" />
      <path
        ref={shade}
        opacity=".34"
        d="M-60 -4.500H-40L396 -8.500V-15L470 -18L472 8L398 11V0.500L-40 4.500H-60V15H-100V-15H-60Z"
      />
      <g ref={arm}>
        <g fill="none" strokeLinecap="round">
          <path d="M-60 0L404 -4" stroke="var(--tt-tube)" strokeWidth="9" />
          <path d="M-60 -1.500L404 -5.500" stroke="var(--tt-tube-mid)" strokeWidth="5" />
          <path d="M-56 -3L400 -7" stroke="var(--tt-tube-light)" strokeWidth="1.6" opacity=".85" />
        </g>
        <rect x="-104" y="-19" width="46" height="38" rx="19" fill="var(--tt-tube)" />
        <rect
          x="-101"
          y="-17"
          width="40"
          height="29"
          rx="14.5"
          fill="var(--tt-tube-mid)"
          opacity=".35"
        />
        <path
          d="M398 -15L466 -18Q473 -18 473 -11L474 2Q474 8 468 8.500L400 11Q395 11 395 6V-10Q395 -15 398 -15Z"
          fill="var(--tt-tube)"
        />
        <path
          d="M448 -17.300L466 -18Q473 -18 473 -11L474 2Q474 8 468 8.500L449 9.200Z"
          fill="var(--primary)"
        />
        <path
          className="tt-hand"
          d="M250 -50H505V75H250Z"
          fill="transparent"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
        />
      </g>
      <circle cx="857" cy="150" r="30" fill="var(--tt-tube)" />
      <circle cx="857" cy="148.5" r="28.5" fill="var(--tt-tube-mid)" opacity=".4" />
      <circle cx="857" cy="149" r="7" fill="var(--primary)" />
    </svg>
  );
}

/**
 * The record being heard: a turntable on its table with the sleeve standing behind.
 * Everything it does is also in the controls beside it, so it stays out of the keyboard's way.
 */
export function Turntable({
  small = false,
  shown,
  onScrub,
}: {
  small?: boolean;
  shown: boolean;
  /** The second under the needle while the arm is held, null once it is let go. */
  onScrub: (seconds: number | null) => void;
}) {
  const { current, playing, toggle } = usePlayer();
  const [settled, setSettled] = useState(false);
  // Nothing on it moves while the player slides up, so the slide stays light.
  useEffect(() => {
    const timer = setTimeout(() => setSettled(shown), shown ? 330 : 0);
    return () => clearTimeout(timer);
  }, [shown]);
  const record = useMotor(playing && shown && settled);
  if (!current) return null;
  const { body, platter } = small ? HAND : DESK;
  const picture = { coverId: current.cover_id, seed: albumOf(current), priority: true };
  return (
    <div
      aria-hidden
      className="tt-stage"
      data-small={small}
      data-playing={playing && settled}
      data-testid="turntable"
    >
      <div key={`s${current.cover_id}`} className="tt-sleeve">
        <Cover {...picture} className="size-full rounded-none" />
      </div>
      <div className="tt-deck">
        <div className="tt-shadow" />
        <div className="tt-glow" />
        {body.map((z, i) => (
          <i
            key={i}
            className="tt-body"
            style={
              {
                "--deep": `${Math.round((z / -37.4) * 100)}%`,
                transform: `translateZ(calc(${z.toFixed(1)} * var(--u)))`,
              } as CSSProperties
            }
          />
        ))}
        <div className="tt-plate tt-well" />
        {platter.map((z) => (
          <div
            key={z}
            className="tt-plate tt-platter"
            style={{ translate: `0 0 calc(${z} * var(--u))` }}
          />
        ))}
        <div className="tt-plate tt-rim" />
        <div className="tt-plate tt-record" onClick={toggle}>
          <div ref={record} className="tt-turn">
            <canvas ref={drawWax} width={1240} height={1240} />
            <div key={`l${current.cover_id}`} className="tt-label">
              <Cover {...picture} round person={false} className="size-full" />
            </div>
          </div>
          <div className="tt-gleam" />
        </div>
        <div className="tt-pin" />
        <button type="button" tabIndex={-1} className="tt-start" onClick={toggle}>
          {playing ? <Pause /> : <Play />}
        </button>
        <div className="tt-brand">
          <img src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" />
          Onda
        </div>
        {shown && <Arm still={!settled} onScrub={onScrub} />}
      </div>
    </div>
  );
}
