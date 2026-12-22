import { Link } from "@tanstack/react-router";
import { Play } from "lucide-react";
import { memo, useEffect, useRef, useState, type CSSProperties } from "react";

import { Cover, hueOf, VinylRecord } from "@/components/Cover";
import { useCoverColor } from "@/hooks/use-cover-color";
import { countLabel } from "@/lib/music";
import { sectionId, type Disc } from "@/lib/shelf";
import { cn } from "@/lib/utils";

/** A one-letter search can find a thousand songs: the rest are behind "Vedi tutti". */
const MOST = 150;

function Spine({
  disc,
  open,
  playing,
  current,
  onTurn,
}: {
  disc: Disc;
  open: boolean;
  playing: boolean;
  current: boolean;
  onTurn: () => void;
}) {
  const color = useCoverColor(disc.coverId);
  return (
    <button
      type="button"
      aria-label={`${disc.name} — ${disc.detail}`}
      aria-expanded={open}
      tabIndex={open ? -1 : 0}
      className="record-spine"
      style={
        {
          [color ? "--spine" : "--hue"]: color ? color.background : hueOf(disc.name),
        } as CSSProperties
      }
      data-ink={color?.light ? "dark" : "light"}
      data-playing={playing}
      onClick={onTurn}
    >
      <span className="spine-title">{disc.name}</span>
      {current && <span aria-hidden className="spine-playing" />}
    </button>
  );
}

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
        <Cover coverId={disc.coverId} seed={disc.name} priority className="w-full rounded-none" />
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

/** A shelf of records: tap a spine and the sleeve turns, tap the sleeve to open it. */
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
  wide = false,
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
  /** Thicker spines, easier to read, for shelves with few records. */
  wide?: boolean;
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

  const shown = discs.find((disc) => disc.id === open);
  return (
    <section
      ref={section}
      id={sectionId(letter)}
      data-letter={letter}
      data-wide={wide}
      className="letter-shelf"
    >
      <h2 className="letter-shelf-name">
        {title ?? (letter === "0" ? "0-9" : letter)} <small>{discs.length}</small>
        {onAll && (
          <button type="button" className="letter-shelf-all" onClick={onAll}>
            Vedi tutti
          </button>
        )}
      </h2>
      <ul ref={row} className="shelf-row" aria-label={title ?? `Dischi con ${letter}`}>
        {filled &&
          discs.slice(0, MOST).map((disc) => {
            const isOpen = disc.id === open;
            const isPlaying = playing && playingDisc === disc.id;
            return (
              <li key={disc.id} className="shelf-slot" data-open={isOpen}>
                <Spine
                  disc={disc}
                  open={isOpen}
                  playing={isPlaying}
                  current={playingDisc === disc.id}
                  onTurn={() => onTurn(disc.id)}
                />
                {(isOpen || disc.id === closing) && (
                  <Sleeve disc={disc} open={isOpen} playing={isPlaying} onPick={onPick} />
                )}
              </li>
            );
          })}
      </ul>
      <div aria-hidden className="shelf-board" />
      {shown && (
        <p className={cn("mt-2 text-sm", title ? "pl-2.5" : "text-center")} aria-live="polite">
          <span className="block truncate font-semibold">{shown.name}</span>
          <span className="block truncate text-muted-foreground">
            {shown.kind === "album" ? `${shown.detail} · ${countLabel(shown.count)}` : shown.detail}
          </span>
        </p>
      )}
    </section>
  );
});
