import { useNavigate } from "@tanstack/react-router";
import { Play } from "lucide-react";
import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from "react";

import { hueOf } from "@/components/Cover";
import { TrackPlaces } from "@/components/TrackPlaces";
import { useCoverThumb } from "@/hooks/use-cover-thumb";
import { useCoverUrl } from "@/hooks/use-library";
import { countLabel } from "@/lib/music";
import { sectionId, startAt, type Disc } from "@/lib/shelf";

/** A one-letter search can find a thousand songs: the rest are behind "Vedi tutti". */
const MOST = 150;
/**
 * Records drawn on each side of the one in front. A phone shows two of them; a shelf being
 * leafed through keeps more at hand, and a computer has room for many.
 */
const STILL = 3;
const LEAFING = 7;
const WIDE = 10;

/** The front of a sleeve; without a picture, a plain one with the name printed on it. */
function SleeveArt({ disc }: { disc: Disc }) {
  const thumb = useCoverThumb(disc.coverId);
  const known = useCoverUrl(disc.coverId) !== undefined;
  if (known)
    return (
      <span className="sleeve-art">
        {thumb && <img src={thumb} alt="" decoding="async" className="size-full object-cover" />}
      </span>
    );
  return (
    <span
      className="sleeve-art sleeve-plain"
      style={{ "--hue": hueOf(disc.name) } as CSSProperties}
    >
      <span>{disc.name}</span>
    </span>
  );
}

/** A record on the shelf: in front it opens or plays, at the side a tap brings it to the front. */
const Standing = memo(function Standing({
  disc,
  index,
  front,
  current,
  onTouch,
}: {
  disc: Disc;
  index: number;
  front: boolean;
  current: boolean;
  onTouch: (index: number) => void;
}) {
  const verb = disc.kind === "track" ? "Ascolta" : disc.kind === "filter" ? "Scegli" : "Apri";
  // A plain button: a hundred links would each follow the address of the page.
  return (
    <button
      type="button"
      className="standing-record"
      data-current={current}
      tabIndex={front ? 0 : -1}
      aria-label={`${verb} ${disc.name}, ${disc.detail}`}
      onClick={() => onTouch(index)}
    >
      <span className="record-turn">
        <span aria-hidden className="standing-vinyl" />
        <SleeveArt disc={disc} />
        {disc.kind === "track" && (
          <span className="shelf-play">
            <Play aria-hidden />
          </span>
        )}
      </span>
      <span aria-hidden className="shelf-tag">
        <span>{disc.name}</span>
      </span>
    </button>
  );
});

/**
 * A shelf to leaf through as in Cover Flow: the record in the middle faces you, the others turn
 * away at its sides. The turning follows the scrolling in CSS alone, so it never waits for this
 * code; here is only which record is in front.
 */
export const LetterShelf = memo(function LetterShelf({
  letter,
  title,
  discs,
  open,
  playingDisc,
  onTurn,
  onPick,
  onAll,
}: {
  letter: string;
  /** Written on the shelf instead of its letter. */
  title?: string;
  discs: Disc[];
  /** The record to show in front, when it is on this shelf. */
  open: string | null;
  playingDisc: string | null;
  /** The listener brought a record to the front. */
  onTurn: (id: string) => void;
  /** Songs and filters have no page of their own: the sleeve plays or chooses them. */
  onPick?: (id: string) => void;
  /** Opens everything found as a page. */
  onAll?: () => void;
}) {
  const navigate = useNavigate();
  const section = useRef<HTMLElement>(null);
  const row = useRef<HTMLUListElement>(null);
  const total = Math.min(discs.length, MOST);
  const wanted = open === null ? -1 : discs.findIndex((disc) => disc.id === open);
  const [front, setFront] = useState(() =>
    wanted >= 0 && wanted < total ? wanted : startAt(total),
  );
  const frontNow = useRef(front);
  const [leafing, setLeafing] = useState(false);
  const [wide] = useState(() => matchMedia("(min-width: 640px)").matches);
  const around = wide ? WIDE : leafing ? LEAFING : STILL;

  // Hundreds of records: a shelf is filled when it comes near the screen, and not while
  // the letters fly past it.
  const [filled, setFilled] = useState(open !== null);
  useEffect(() => {
    const node = section.current;
    if (!node || filled) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const observer = new IntersectionObserver(
      (entries) => {
        clearTimeout(timer);
        if (entries.at(-1)?.isIntersecting) timer = setTimeout(() => setFilled(true), 60);
      },
      { rootMargin: "500px 0px" },
    );
    observer.observe(node);
    return () => {
      clearTimeout(timer);
      observer.disconnect();
    };
  }, [filled]);

  const slotWidth = () => row.current?.querySelector("li")?.offsetWidth || 62;
  const bring = useCallback((index: number, smooth: boolean) => {
    row.current?.scrollTo({
      left: index * slotWidth(),
      behavior: smooth ? "smooth" : "instant",
    });
  }, []);

  // The shelf starts with a few records on both sides of the one in front.
  useLayoutEffect(() => {
    if (filled) bring(frontNow.current, false);
  }, [filled, bring]);
  // Another record asked for from outside, such as a new search.
  useEffect(() => {
    if (wanted >= 0 && wanted < total && wanted !== frontNow.current) bring(wanted, true);
  }, [wanted, total, bring]);

  const latest = useRef({ onTurn, onPick, discs });
  useEffect(() => {
    latest.current = { onTurn, onPick, discs };
  });

  /* Tying each record to the scrolling costs on every frame, for every shelf on the page: only
     the one being leafed through does it, the others stand still in the same place. */
  const move = () => row.current?.setAttribute("data-moving", "");

  /** True from the first touch: the shelf placing itself is not a choice. */
  const touched = useRef(false);
  const settled = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(settled.current), []);
  const tell = useCallback(() => {
    const disc = latest.current.discs[frontNow.current];
    if (disc) latest.current.onTurn(disc.id);
  }, []);
  function follow() {
    const list = row.current;
    if (!list) return;
    move();
    if (touched.current) setLeafing(true);
    const index = Math.max(0, Math.min(total - 1, Math.round(list.scrollLeft / slotWidth())));
    if (index !== frontNow.current) {
      frontNow.current = index;
      setFront(index);
    }
    clearTimeout(settled.current);
    settled.current = setTimeout(() => {
      row.current?.removeAttribute("data-moving");
      if (touched.current) tell();
    }, 180);
  }
  const hold = () => {
    touched.current = true;
  };

  const touch = useCallback(
    (index: number) => {
      touched.current = true;
      if (index !== frontNow.current) {
        bring(index, true);
        return;
      }
      clearTimeout(settled.current);
      const disc = latest.current.discs[index];
      if (!disc) return;
      if (disc.kind === "track" || disc.kind === "filter") latest.current.onPick?.(disc.id);
      else {
        // Remembered before leaving, so coming back finds it in front.
        tell();
        void navigate(
          disc.kind === "album"
            ? { to: "/albums/$album", params: { album: disc.id } }
            : { to: "/artists/$artist", params: { artist: disc.id } },
        );
      }
    },
    [bring, tell, navigate],
  );

  function onKeyDown(event: KeyboardEvent) {
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    const index = frontNow.current + step;
    if (step === 0 || index < 0 || index >= total) return;
    event.preventDefault();
    touched.current = true;
    bring(index, false);
    row.current?.children[index]
      ?.querySelector<HTMLElement>(".standing-record")
      ?.focus({ preventScroll: true });
  }

  const shown = discs[Math.min(front, total - 1)];
  return (
    <section ref={section} id={sectionId(letter)} data-letter={letter} className="letter-shelf">
      <h2 className="letter-shelf-name">
        {title ?? (letter === "0" ? "0-9" : letter)} <small>{discs.length}</small>
      </h2>
      {onAll && (
        <button type="button" className="letter-shelf-all" onClick={onAll}>
          Vedi tutti
        </button>
      )}
      <ul
        ref={row}
        onScroll={follow}
        onPointerDown={hold}
        onWheel={hold}
        onKeyDown={onKeyDown}
        className="shelf-row"
        aria-label={title ?? `Dischi con ${letter}`}
      >
        {filled &&
          discs.slice(0, total).map((disc, i) => {
            const away = Math.abs(i - front);
            // Places without a record keep the length of the shelf, whatever is drawn.
            return (
              <li
                key={disc.id}
                className="shelf-slot"
                data-side={i < front ? "left" : i > front ? "right" : "front"}
                style={{ zIndex: WIDE + 1 - Math.min(away, WIDE) }}
              >
                {away <= around && (
                  <Standing
                    disc={disc}
                    index={i}
                    front={i === front}
                    current={playingDisc === disc.id}
                    onTouch={touch}
                  />
                )}
              </li>
            );
          })}
      </ul>
      <div aria-hidden className="shelf-board" />
      {shown && (
        <p aria-hidden className="shelf-plate" data-current={playingDisc === shown.id}>
          <span className="block truncate font-bold">{shown.name}</span>
          <span className="block truncate text-[11.5px] text-muted-foreground">
            {shown.kind === "album" ? `${shown.detail} · ${countLabel(shown.count)}` : shown.detail}
          </span>
        </p>
      )}
      {shown?.track && (
        <TrackPlaces track={shown.track} onLeave={tell} className="justify-center px-4 pt-1 pb-4" />
      )}
    </section>
  );
});
