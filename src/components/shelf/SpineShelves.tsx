import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { Crop, Pause, Play, SkipForward, X } from "lucide-react";
import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";

import { Cover } from "@/components/Cover";
import { usePlayer } from "@/components/player/PlayerProvider";
import { LetterRail } from "@/components/shelf/LetterShelves";
import { CutLettering, Lying } from "@/components/shelf/Lettering";
import { SpineCutter } from "@/components/shelf/SpineCutter";
import { useNear } from "@/hooks/use-near";
import { useSetting } from "@/hooks/use-settings";
import { hashOf, useSpineArt, useSpineColors } from "@/hooks/use-spine";
import { countLabel, LETTERS, type AlbumGroup } from "@/lib/music";
import { formatDuration } from "@/lib/queue";
import { cardPicture, vinylPicture } from "@/lib/record-art";
import { sectionId } from "@/lib/shelf";
import {
  cardFor,
  normalizeCuts,
  SPINE_CUTS,
  SPINE_SOURCE,
  type SpineCut,
  type SpineCuts,
} from "@/lib/spine";

/** How wide a spine is: with a drawn name on it, or thin with plain lettering. */
const WIDE = 24;
const widthOf = (album: AlbumGroup) =>
  album.tracks.length > 14 ? 19 : 15 + (hashOf(album.id) % 3);
const PAD = 10;

/** A record seen from its side: touched, it turns to show its cover. */
const Spine = memo(function Spine({
  album,
  width,
  cut,
  playing,
  hidden,
  onOpen,
}: {
  album: AlbumGroup;
  width: number;
  cut: SpineCut | undefined;
  playing: boolean;
  /** Behind the open record. */
  hidden: boolean;
  onOpen: (id: string) => void;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  const plain = useSpineColors(album.coverId, album.id);
  const art = useSpineArt(ref, album, !cut);
  const [broken, setBroken] = useState<string | null>(null);
  const spine = art.spine !== broken ? art.spine : null;
  const logo = art.logo && art.logo.src !== broken ? art.logo : null;
  const colors = cut ?? (logo && !spine ? cardFor(plain, logo.dark) : plain);
  const seed = hashOf(album.id);
  const year = album.year && <em>{album.year}</em>;
  return (
    <button
      ref={ref}
      type="button"
      className="spine"
      data-current={playing}
      data-face={seed % 2}
      tabIndex={hidden ? -1 : 0}
      aria-hidden={hidden}
      aria-label={`Apri ${album.name}, ${album.artist}`}
      onClick={() => onOpen(album.id)}
      style={
        {
          "--card": colors.back,
          "--ink": colors.ink,
          "--at": `${-(seed % 170)}px`,
          width,
        } as CSSProperties
      }
    >
      {spine && !cut ? (
        <img
          src={spine}
          alt=""
          referrerPolicy="no-referrer"
          className="spine-real"
          onError={() => setBroken(spine)}
        />
      ) : (
        <span className="spine-text">
          {cut ? (
            <CutLettering pieces={cut.pieces} />
          ) : logo ? (
            <>
              <Lying
                piece={logo}
                thick={Math.min(width - 3, 100 / logo.ratio)}
                onBroken={() => setBroken(logo.src)}
              />
              <i>{album.name}</i>
            </>
          ) : (
            <>
              <b>{album.artist}</b>
              <i>{album.name}</i>
            </>
          )}
          {year}
        </span>
      )}
    </button>
  );
});

/** The record out of the shelf: its cover standing, the vinyl coming out, its songs. */
function OpenRecord({
  album,
  width,
  leaving,
  onClose,
  onCut,
}: {
  album: AlbumGroup;
  width: number;
  leaving: boolean;
  onClose: () => void;
  onCut: () => void;
}) {
  const player = usePlayer();
  const { back } = useSpineColors(album.coverId, album.id);
  const [out, setOut] = useState(false);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setOut(true));
    return () => cancelAnimationFrame(frame);
  }, []);
  const at = player.current
    ? album.tracks.findIndex((track) => track.id === player.current?.id)
    : -1;
  const sounding = at >= 0 && player.playing;
  const play = (index: number) =>
    index === at ? player.toggle() : player.playTracks(album.tracks, index);
  const several = album.artist === "Artisti vari";
  return (
    <div
      className="record-open"
      role="group"
      aria-label={`${album.name}, ${album.artist}`}
      data-out={out && !leaving}
      data-leaving={leaving}
      inert={leaving}
      style={{ width, "--card": back } as CSSProperties}
      onKeyDown={(event) => {
        if (event.key === "Escape") onClose();
      }}
    >
      <div className="record-name">
        <Link to="/albums/$album" params={{ album: album.id }} className="record-title">
          {album.name}
        </Link>
        {several ? (
          <span className="record-artist">{album.artist}</span>
        ) : (
          <Link
            to="/artists/$artist"
            params={{ artist: album.artist }}
            className="record-artist underline"
          >
            {album.artist}
          </Link>
        )}
      </div>
      <button type="button" className="record-shut" aria-label="Rimetti a posto" onClick={onClose}>
        <X aria-hidden />
      </button>
      <Link
        to="/albums/$album"
        params={{ album: album.id }}
        className="record-set"
        tabIndex={-1}
        aria-hidden
      >
        <span className="record-wax">
          <span className="record-label" data-playing={sounding}>
            <Cover coverId={album.coverId} seed={album.name} priority round person={false} />
          </span>
        </span>
        <span className="record-sleeve">
          <Cover coverId={album.coverId} seed={album.name} priority className="rounded-[2px]" />
        </span>
      </Link>
      <ol className="record-songs">
        {album.tracks.map((track, i) => (
          <li key={track.id}>
            <button
              type="button"
              aria-current={i === at}
              onPointerDown={() => player.warm(track)}
              onClick={() => play(i)}
            >
              <span>{i + 1}</span>
              <span>{track.title}</span>
              <span>{formatDuration(track.duration_seconds)}</span>
            </button>
          </li>
        ))}
      </ol>
      <div className="record-keys">
        <button
          type="button"
          className="record-play"
          aria-label={sounding ? "Pausa" : `Ascolta ${album.name}`}
          onClick={() => play(Math.max(0, at))}
        >
          {sounding ? <Pause aria-hidden /> : <Play aria-hidden />}
        </button>
        <button
          type="button"
          aria-label="Brano successivo"
          onClick={() => (at >= 0 ? player.next() : play(Math.min(1, album.tracks.length - 1)))}
        >
          <SkipForward aria-hidden />
        </button>
        <span className="record-facts">
          {album.year ? `${album.year} · ` : ""}
          {countLabel(album.tracks.length)}
        </span>
        {album.coverId && (
          <button type="button" aria-label="Scritta sul dorso" onClick={onCut}>
            <Crop aria-hidden />
          </button>
        )}
      </div>
    </div>
  );
}

const TIME = 380;

const SpineShelf = memo(function SpineShelf({
  letter,
  albums,
  open,
  playingAlbum,
  cuts,
  onOpen,
  onSeen,
  onCut,
}: {
  letter: string;
  albums: AlbumGroup[];
  open: string | null;
  playingAlbum: string | null;
  cuts: SpineCuts;
  onOpen: (id: string | null) => void;
  /** Whether the open record is on screen. */
  onSeen: (seen: boolean) => void;
  onCut: (album: AlbumGroup) => void;
}) {
  const section = useRef<HTMLElement>(null);
  const row = useRef<HTMLUListElement>(null);
  const filled = useNear(section, open !== null);
  const [room, setRoom] = useState(0);
  useLayoutEffect(() => {
    const list = row.current;
    if (!list) return;
    const measure = () => setRoom(list.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(list);
    return () => observer.disconnect();
  }, []);
  // A spine at each side stays in sight, so the record is still in its place.
  const panel = Math.min(room - 34, 640);

  // The record going back stays drawn until its place has closed.
  const [last, setLast] = useState(open);
  const [leaving, setLeaving] = useState<string | null>(null);
  if (open !== last) {
    setLeaving(last);
    setLast(open);
  }
  const widths = useMemo(
    () => albums.map((album) => (cuts[album.id] ? WIDE : widthOf(album))),
    [albums, cuts],
  );
  const before = useRef<string | null>(null);

  useLayoutEffect(() => {
    const list = row.current;
    if (!list || !filled || panel <= 0) return;
    const was = before.current;
    before.current = open;
    const from = albums.findIndex((album) => album.id === was);
    const to = albums.findIndex((album) => album.id === open);
    const focus = to >= 0 ? to : from;
    const slots = list.children as HTMLCollectionOf<HTMLElement>;
    const slot = slots[focus];
    if (!slot) {
      // Something changed while a record was going back: it is simply in its place.
      Array.from(slots).forEach((one, i) => (one.style.width = `${widths[i]!}px`));
      setLeaving(null);
      return;
    }
    const sizes = (opened: number) => widths.map((width, i) => (i === opened ? panel : width));
    const start = (all: number[]) => all.slice(0, focus).reduce((sum, width) => sum + width, PAD);
    const [old, next] = [sizes(from), sizes(to)];
    // Set before anything is measured, or the row would lose its place.
    for (const i of [from, to]) if (slots[i]) slots[i].style.width = `${old[i]}px`;
    const x0 = start(old) - list.scrollLeft;
    const total = next.reduce((sum, width) => sum + width, PAD * 5);
    const left = start(next);
    const middle = left - (room - next[focus]!) / 2;
    const x1 = left - Math.max(0, Math.min(total - room, middle));
    const set = (e: number) => {
      for (const i of [from, to])
        if (slots[i]) slots[i].style.width = `${old[i]! + (next[i]! - old[i]!) * e}px`;
      list.scrollLeft = left + (start(old) - left) * (1 - e) - (x0 + (x1 - x0) * e);
    };
    const still = from === to || matchMedia("(prefers-reduced-motion: reduce)").matches;
    let frame = 0;
    const end = () => {
      set(1);
      setLeaving(null);
    };
    if (still) end();
    else {
      set(0);
      const began = performance.now();
      const step = (now: number) => {
        const t = Math.min(1, Math.max(0, (now - began) / TIME));
        if (t === 1) return end();
        set(1 - (1 - t) ** 3);
        frame = requestAnimationFrame(step);
      };
      frame = requestAnimationFrame(step);
    }
    if (to >= 0 && from !== to)
      section.current?.scrollIntoView({ block: "nearest", behavior: still ? "instant" : "smooth" });
    return () => cancelAnimationFrame(frame);
  }, [open, filled, panel, room, albums, widths]);

  useEffect(() => {
    const node = row.current;
    if (!node || open === null) return;
    const observer = new IntersectionObserver((entries) =>
      onSeen(entries.at(-1)?.isIntersecting === true),
    );
    observer.observe(node);
    return () => {
      observer.disconnect();
      onSeen(false);
    };
  }, [open, onSeen]);

  return (
    <section
      ref={section}
      id={sectionId(letter)}
      data-letter={letter}
      data-open={open !== null}
      className="letter-shelf spine-shelf"
    >
      <h2 className="letter-shelf-name">
        {letter === "0" ? "0-9" : letter} <small>{albums.length}</small>
      </h2>
      <ul ref={row} className="spine-row" aria-label={`Dischi con ${letter}`}>
        {filled &&
          albums.map((album, i) => {
            const shown = album.id === open || album.id === leaving;
            return (
              <li
                key={album.id}
                className="spine-slot"
                style={{ width: album.id === open && panel > 0 ? panel : widths[i] }}
              >
                <Spine
                  album={album}
                  width={widths[i]!}
                  cut={cuts[album.id]}
                  playing={album.id === playingAlbum}
                  hidden={album.id === open}
                  onOpen={onOpen}
                />
                {shown && panel > 0 && (
                  <OpenRecord
                    album={album}
                    width={panel}
                    leaving={album.id !== open}
                    onClose={() => onOpen(null)}
                    onCut={() => onCut(album)}
                  />
                )}
              </li>
            );
          })}
      </ul>
    </section>
  );
});

/** The albums as they stand in a real shelf, seen from their side, one shelf a letter. */
export function SpineShelves({
  letters,
  playingAlbum,
}: {
  letters: ReadonlyMap<string, AlbumGroup[]>;
  playingAlbum: string | null;
}) {
  const { disc } = useSearch({ from: "/albums/" });
  const navigate = useNavigate({ from: "/albums/" });
  const [open, setOpen] = useState<string | null>(disc ?? null);
  const [seen, setSeen] = useState(false);
  const [raw, save] = useSetting(SPINE_CUTS);
  const cuts = useMemo(() => normalizeCuts(raw), [raw]);
  const [cutting, setCutting] = useState<AlbumGroup | null>(null);

  const turn = useCallback(
    (id: string | null) => {
      setOpen(id);
      void navigate({
        to: ".",
        search: id === null ? {} : { disc: id },
        replace: true,
        resetScroll: false,
      });
    },
    [navigate],
  );

  // Coming back from an album or an artist: show the shelf it was taken from.
  const placed = useRef(false);
  useLayoutEffect(() => {
    if (placed.current) return;
    placed.current = true;
    const from = [...letters].find(([, albums]) => albums.some((album) => album.id === open));
    if (from) document.getElementById(sectionId(from[0]))?.scrollIntoView({ block: "center" });
  }, [letters, open]);

  const [pictures] = useState(
    () => ({ "--grain": cardPicture(), "--vinyl-disc": vinylPicture() }) as CSSProperties,
  );
  return (
    <>
      <div className="beside-rail" style={pictures}>
        {LETTERS.map((letter) => {
          const albums = letters.get(letter);
          if (!albums) return null;
          const has = (id: string | null) =>
            id !== null && albums.some((album) => album.id === id) ? id : null;
          return (
            <SpineShelf
              key={letter}
              letter={letter}
              albums={albums}
              open={has(open)}
              playingAlbum={has(playingAlbum)}
              cuts={cuts}
              onOpen={turn}
              onSeen={setSeen}
              onCut={setCutting}
            />
          );
        })}
        <p className="pt-2 pr-4 text-xs text-muted-foreground">
          Dorsi e nomi degli artisti da{" "}
          <a href={SPINE_SOURCE} target="_blank" rel="noreferrer" className="underline">
            TheAudioDB
          </a>
        </p>
      </div>
      <LetterRail letters={letters} away={seen} />
      {cutting && (
        <SpineCutter
          album={cutting}
          cut={cuts[cutting.id]}
          onClose={() => setCutting(null)}
          onSave={(cut) => {
            const { [cutting.id]: _, ...others } = cuts;
            void save(cut ? { ...others, [cutting.id]: cut } : others);
            setCutting(null);
          }}
        />
      )}
    </>
  );
}
