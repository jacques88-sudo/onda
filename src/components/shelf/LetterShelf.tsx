import { Link } from "@tanstack/react-router";
import { Play } from "lucide-react";
import { memo, useCallback, useEffect, useRef, useState, type CSSProperties } from "react";

import { hueOf, VinylRecord } from "@/components/Cover";
import { useCoverThumb } from "@/hooks/use-cover-thumb";
import { useCoverUrl } from "@/hooks/use-library";
import { countLabel } from "@/lib/music";
import { sectionId, type Disc } from "@/lib/shelf";

/** A one-letter search can find a thousand songs: the rest are behind "Vedi tutti". */
const MOST = 150;
/** Records drawn beyond the edge of the screen. */
const AHEAD = 5;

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

/** A record facing the room, a little turned, with its name on the edge of the shelf. */
const Standing = memo(function Standing({
  disc,
  open,
  current,
  onTurn,
}: {
  disc: Disc;
  open: boolean;
  current: boolean;
  onTurn: (id: string) => void;
}) {
  return (
    <button
      type="button"
      aria-label={`${disc.name}, ${disc.detail}`}
      aria-expanded={open}
      tabIndex={open ? -1 : 0}
      className="standing-record"
      data-current={current}
      onClick={() => onTurn(disc.id)}
    >
      <span aria-hidden className="standing-vinyl" />
      <SleeveArt disc={disc} />
      <span className="shelf-tag">
        <span>{disc.name}</span>
      </span>
    </button>
  );
});

function Sleeve({
  disc,
  open,
  playing,
  onPick,
}: {
  disc: Disc;
  open: boolean;
  playing: boolean;
  onPick: ((id: string) => void) | undefined;
}) {
  const art = (
    <>
      <span className="shelf-vinyl">
        <VinylRecord coverId={disc.coverId} seed={disc.name} playing={playing} />
      </span>
      <span className="shelf-cover-art">
        <SleeveArt disc={disc} />
      </span>
    </>
  );
  if (disc.kind === "track" || disc.kind === "filter") {
    const isTrack = disc.kind === "track";
    return (
      <button
        type="button"
        aria-label={`${isTrack ? "Ascolta" : "Scegli"} ${disc.name}`}
        tabIndex={open ? 0 : -1}
        className="shelf-cover"
        onClick={() => onPick?.(disc.id)}
      >
        {art}
        {isTrack && (
          <span className="shelf-play">
            <Play aria-hidden />
          </span>
        )}
      </button>
    );
  }
  return (
    <Link
      {...(disc.kind === "album"
        ? { to: "/albums/$album", params: { album: disc.id } }
        : { to: "/artists/$artist", params: { artist: disc.id } })}
      aria-label={`Apri ${disc.name}`}
      tabIndex={open ? 0 : -1}
      className="shelf-cover"
    >
      {art}
    </Link>
  );
}

/** A shelf of records: tap one and it comes forward, tap it again to open it. */
export const LetterShelf = memo(function LetterShelf({
  letter,
  title,
  discs,
  open,
  closing,
  playingDisc,
  playing,
  onTurn,
  onPick,
  onAll,
}: {
  letter: string;
  /** Written on the shelf instead of its letter. */
  title?: string;
  discs: Disc[];
  open: string | null;
  closing: string | null;
  playingDisc: string | null;
  playing: boolean;
  onTurn: (id: string | null) => void;
  /** Songs and filters have no page of their own: the sleeve plays or chooses them. */
  onPick?: (id: string) => void;
  /** Opens everything found as a page. */
  onAll?: () => void;
}) {
  const section = useRef<HTMLElement>(null);
  const row = useRef<HTMLUListElement>(null);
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

  // Bring the turned record fully into view, once it has its whole width.
  const first = useRef(true);
  useEffect(() => {
    const wait = first.current ? 0 : 380;
    first.current = false;
    if (!open) return;
    const timer = setTimeout(() => {
      const list = row.current;
      const slot = list?.querySelector<HTMLElement>('[data-open="true"]');
      if (!list || !slot) return;
      list.scrollTo({
        left: slot.offsetLeft - (list.clientWidth - slot.offsetWidth) / 2,
        behavior: wait ? "smooth" : "instant",
      });
    }, wait);
    return () => clearTimeout(timer);
  }, [open]);

  // Only the records near the ones on screen are drawn: a shelf can hold a hundred covers.
  const total = Math.min(discs.length, MOST);
  const [reached, setReached] = useState(AHEAD * 2);
  const drawn = Math.min(total, Math.max(reached, discs.findIndex((d) => d.id === open) + AHEAD));
  const rest = total - drawn;
  function draw() {
    const list = row.current;
    if (!list || rest <= 0) return;
    const slot = parseFloat(getComputedStyle(list).getPropertyValue("--slot")) || 74;
    const needed = Math.ceil((list.scrollLeft + list.clientWidth) / slot) + AHEAD;
    if (needed > drawn) setReached(needed + AHEAD);
  }
  const latest = useRef(onTurn);
  useEffect(() => {
    latest.current = onTurn;
  }, [onTurn]);
  const turn = useCallback((id: string) => latest.current(id), []);

  const shown = discs.find((disc) => disc.id === open);
  return (
    <section
      ref={section}
      id={sectionId(letter)}
      data-letter={letter}

      className="letter-shelf"
    >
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
        onScroll={draw}
        className="shelf-row"
        aria-label={title ?? `Dischi con ${letter}`}
      >
        {filled &&
          discs.slice(0, drawn).map((disc) => {
            const isOpen = disc.id === open;
            const isPlaying = playing && playingDisc === disc.id;
            return (
              <li key={disc.id} className="shelf-slot" data-open={isOpen}>
                <Standing
                  disc={disc}
                  open={isOpen}
                  current={playingDisc === disc.id}
                  onTurn={turn}
                />
                {(isOpen || disc.id === closing) && (
                  <Sleeve disc={disc} open={isOpen} playing={isPlaying} onPick={onPick} />
                )}
              </li>
            );
          })}
        {rest > 0 && (
          <li
            aria-hidden
            className="shelf-rest"
            style={{ "--rest": filled ? rest : 0 } as CSSProperties}
          />
        )}
      </ul>
      <div aria-hidden className="shelf-board" />
      {shown && (
        <p className="shelf-caption" aria-live="polite">
          <span className="block truncate font-semibold">{shown.name}</span>
          <span className="block truncate opacity-75">
            {shown.kind === "album" ? `${shown.detail} · ${countLabel(shown.count)}` : shown.detail}
          </span>
        </p>
      )}
    </section>
  );
});
