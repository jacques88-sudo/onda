import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { Crop, Pause, Play, SkipForward, X } from "lucide-react";
import {
  memo,
  useCallback,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";

import { Cover } from "@/components/Cover";
import { PlaceNumber } from "@/components/PlaceNumber";
import { usePlayer } from "@/components/player/PlayerProvider";
import { LetterRail } from "@/components/shelf/LetterShelves";
import { SpineCanvas, useShelfScale } from "@/components/shelf/SpineCanvas";
import { SpineCutter } from "@/components/shelf/SpineCutter";
import { useTracks } from "@/hooks/use-library";
import { useNear } from "@/hooks/use-near";
import { usePlaces } from "@/hooks/use-places";
import { useSetting } from "@/hooks/use-settings";
import { hashOf, useSpineArt, useSpineColors } from "@/hooks/use-spine";
import { albumIdOf, countLabel, factsLabel } from "@/lib/music";
import { formatDuration } from "@/lib/queue";
import { vinylPicture } from "@/lib/record-art";
import { letterRows, sectionId, type SpineShelfOf, type Standing } from "@/lib/shelf";
import {
  normalizeCuts,
  SPINE_CUTS,
  printedSpine,
  SPINE_SOURCE,
  type SpineCut,
  type SpineCuts,
} from "@/lib/spine";
import { spineTilt, spineWidth } from "@/lib/spine-paint";

/** Songs listed beside an open record: enough to go on, whatever the filter found. */
const LISTED = 60;
/** Spines on one shelf: the rest are behind "Vedi tutti". */
const MOST = 150;
/** Lettering framed on a cover belongs to the album, not to one of its songs. */
const cutOf = (record: Standing, cuts: SpineCuts) =>
  record.kind === "album" && record.album ? cuts[record.album] : undefined;
const PAD = 10;

/** On these the large name is the artist's or the filter's, with how many songs under it. */
const isGroup = ({ kind }: Standing) => kind === "artist" || kind === "filter";
const label = (record: Standing) => {
  const { name, artist } = record;
  return isGroup(record) ? `${artist}, ${name}` : `${name}, ${artist}`;
};

/** A record seen from its side: touched, it turns to show its cover. */
const Spine = memo(function Spine({
  record,
  width,
  scale,
  cut,
  playing,
  hidden,
  onOpen,
}: {
  record: Standing;
  /** On a phone; `scale` makes it what is seen. */
  width: number;
  scale: number;
  cut: SpineCut | undefined;
  playing: boolean;
  /** Behind the open record. */
  hidden: boolean;
  onOpen: (id: string) => void;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  const plain = useSpineColors(record.coverId, record.key);
  const printed = !cut && record.kind === "album" ? printedSpine(record.artist, record.name) : null;
  const art = useSpineArt(ref, record, !cut && !printed);
  const [broken, setBroken] = useState<string | null>(null);
  const spine = art.spine !== broken ? art.spine : null;
  const logo = art.logo && art.logo.src !== broken ? art.logo : null;
  const colors = cut ?? printed ?? plain;
  const seed = hashOf(record.key);
  return (
    <button
      ref={ref}
      type="button"
      className="spine"
      data-current={playing}
      tabIndex={hidden ? -1 : 0}
      aria-hidden={hidden}
      aria-label={`Apri ${label(record)}`}
      onClick={() => onOpen(record.key)}
      style={
        {
          "--card": colors.back,
          width: width * scale,
          rotate: `${spineTilt(seed)}deg`,
        } as CSSProperties
      }
    >
      <SpineCanvas
        width={width}
        scale={scale}
        coverId={record.coverId}
        look={{
          seed,
          colors,
          artist: record.artist,
          name: record.name,
          count: isGroup(record) ? countLabel(record.tracks.length) : undefined,
          printed,
          pieces: cut?.pieces,
          logo,
          spine,
        }}
        onBroken={setBroken}
      />
    </button>
  );
});

/** The record out of the shelf: its cover standing, the vinyl coming out, its songs. */
function OpenRecord({
  record,
  width,
  leaving,
  onClose,
  onCut,
  onPick,
}: {
  record: Standing;
  width: number;
  leaving: boolean;
  onClose: () => void;
  onCut: () => void;
  /** Chooses the filter this record stands for. */
  onPick?: ((key: string) => void) | undefined;
}) {
  const player = usePlayer();
  const { back } = useSpineColors(record.coverId, record.key);
  const [out, setOut] = useState(false);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setOut(true));
    return () => cancelAnimationFrame(frame);
  }, []);
  const { tracks, from } = record;
  // The whole album, also when a search shows only some of its songs.
  const { tracks: library } = useTracks();
  const album = record.kind === "album" ? record.album : null;
  usePlaces(
    useMemo(
      () => (album === null ? undefined : library.filter((t) => albumIdOf(t) === album)),
      [library, album],
    ),
  );
  const at = player.current
    ? tracks.findIndex((track, i) => i >= from && track.id === player.current?.id)
    : -1;
  const sounding = at >= 0 && player.playing;
  const play = (index: number) =>
    index === at ? player.toggle() : player.playTracks(tracks, index);
  const track = tracks[from];
  const pick = () => onPick?.(record.key);
  const several = record.artist === "Artisti vari";
  const page =
    record.album === null
      ? ({ to: "/artists/$artist", params: { artist: record.artist } } as const)
      : ({ to: "/albums/$album", params: { album: record.album } } as const);
  const picture = (
    <>
      <span className="record-wax">
        <span className="record-label" data-playing={sounding}>
          <Cover coverId={record.coverId} seed={record.key} priority round person={false} />
        </span>
      </span>
      <span className="record-sleeve">
        <Cover coverId={record.coverId} seed={record.key} priority className="rounded-[2px]" />
      </span>
    </>
  );
  return (
    <div
      className="record-open"
      role="group"
      aria-label={label(record)}
      data-out={out && !leaving}
      data-leaving={leaving}
      data-kind={record.kind}
      inert={leaving}
      style={{ width, "--card": back } as CSSProperties}
      onKeyDown={(event) => {
        if (event.key === "Escape") onClose();
      }}
    >
      <div className="record-name">
        {record.kind === "filter" ? (
          <button type="button" className="record-title" onClick={pick}>
            {record.artist}
          </button>
        ) : (
          <Link {...page} className="record-title">
            {record.kind === "artist" ? record.artist : record.name}
          </Link>
        )}
        {several || isGroup(record) ? (
          <span className="record-artist">{isGroup(record) ? record.name : record.artist}</span>
        ) : (
          <Link
            to="/artists/$artist"
            params={{ artist: record.artist }}
            className="record-artist underline"
          >
            {record.artist}
          </Link>
        )}
        {record.kind === "album" && (
          <span className="record-about">
            {[record.year, factsLabel(tracks)].filter(Boolean).join(" · ")}
          </span>
        )}
        {record.kind === "track" && track?.album.trim() && (
          <Link {...page} className="record-artist underline">
            {track.album}
          </Link>
        )}
      </div>
      <button type="button" className="record-shut" aria-label="Rimetti a posto" onClick={onClose}>
        <X aria-hidden />
      </button>
      {record.kind === "filter" ? (
        <button type="button" className="record-set" tabIndex={-1} aria-hidden onClick={pick}>
          {picture}
        </button>
      ) : (
        <Link {...page} className="record-set" tabIndex={-1} aria-hidden>
          {picture}
        </Link>
      )}
      <ol className="record-songs">
        {tracks.slice(from, from + LISTED).map((track, i) => (
          <li key={track.id}>
            <button
              type="button"
              aria-current={from + i === at}
              onPointerDown={() => player.warm(track)}
              onClick={() => play(from + i)}
            >
              <span>{album === null ? i + 1 : <PlaceNumber track={track} />}</span>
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
          aria-label={sounding ? "Pausa" : `Ascolta ${label(record)}`}
          onPointerDown={() => track && player.warm(track)}
          onClick={() => play(Math.max(from, at))}
        >
          {sounding ? <Pause aria-hidden /> : <Play aria-hidden />}
        </button>
        <button
          type="button"
          aria-label="Brano successivo"
          onClick={() => (at >= 0 ? player.next() : play(Math.min(from + 1, tracks.length - 1)))}
        >
          <SkipForward aria-hidden />
        </button>
        <span className="record-facts">
          {record.year}
          {record.year && record.kind === "album" ? " · " : ""}
          {record.kind === "album" && factsLabel(tracks)}
        </span>
        {record.kind === "filter" && (
          <button type="button" className="record-pick" onClick={pick}>
            Scegli
          </button>
        )}
        {record.kind === "album" && record.coverId && (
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
  id,
  title,
  records,
  total,
  open,
  playing,
  cuts,
  onOpen,
  onSeen,
  onCut,
  onAll,
  onPick,
}: {
  id: string;
  title: string;
  records: Standing[];
  /** How many there are, when not all of them stand here. */
  total: number;
  open: string | null;
  playing: string | null;
  cuts: SpineCuts;
  onOpen: (id: string | null) => void;
  /** Whether the open record is on screen. */
  onSeen: (seen: boolean) => void;
  onCut: (record: Standing) => void;
  /** Opens everything found as a page. */
  onAll?: (() => void) | undefined;
  onPick?: ((key: string) => void) | undefined;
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
  const scale = useShelfScale();
  const panel = Math.min(room - 34, 640 * scale);

  // The record going back stays drawn until its place has closed.
  const [last, setLast] = useState(open);
  const [leaving, setLeaving] = useState<string | null>(null);
  if (open !== last) {
    setLeaving(last);
    setLast(open);
  }
  const widths = useMemo(
    () =>
      records.map(
        (record) =>
          scale *
          spineWidth(
            hashOf(record.key),
            record.kind === "track" ? 1 : record.tracks.length,
            isGroup(record) || Boolean(cutOf(record, cuts)),
          ),
      ),
    [records, cuts, scale],
  );
  const before = useRef<string | null>(null);
  const settled = useRef("");

  useLayoutEffect(() => {
    const list = row.current;
    if (!list || !filled || panel <= 0) return;
    const was = before.current;
    before.current = open;
    const from = records.findIndex((record) => record.key === was);
    const to = records.findIndex((record) => record.key === open);
    const focus = to >= 0 ? to : from;
    const slots = list.children as HTMLCollectionOf<HTMLElement>;
    const slot = slots[focus];
    if (!slot) {
      // Something changed while a record was going back: it is simply in its place.
      Array.from(slots).forEach((one, i) => (one.style.width = `${widths[i]!}px`));
      setLeaving(null);
      return;
    }
    // The library is read again now and then: nothing moves when nothing changed place.
    const place = `${to} ${panel} ${room} ${widths.join()}`;
    if (from === to && settled.current === place) return;
    settled.current = "";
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
      settled.current = place;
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
  }, [open, filled, panel, room, records, widths]);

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
      id={sectionId(id)}
      data-letter={id}
      data-open={open !== null}
      className="letter-shelf spine-shelf"
    >
      <h2 className="letter-shelf-name">
        {title} <small>{total}</small>
      </h2>
      {onAll && (
        <button type="button" className="letter-shelf-all" onClick={onAll}>
          Vedi tutti
        </button>
      )}
      <ul
        ref={row}
        className="spine-row"
        aria-label={title.length === 1 ? `Dischi con ${title}` : title}
      >
        {filled &&
          records.map((record, i) => {
            const shown = record.key === open || record.key === leaving;
            return (
              <li
                key={record.key}
                className="spine-slot"
                style={{ width: record.key === open && panel > 0 ? panel : widths[i] }}
              >
                <Spine
                  record={record}
                  width={widths[i]! / scale}
                  scale={scale}
                  cut={cutOf(record, cuts)}
                  playing={record.key === playing}
                  hidden={record.key === open}
                  onOpen={onOpen}
                />
                {shown && panel > 0 && (
                  <OpenRecord
                    record={record}
                    width={panel / scale}
                    leaving={record.key !== open}
                    onClose={() => onOpen(null)}
                    onCut={() => onCut(record)}
                    onPick={onPick}
                  />
                )}
              </li>
            );
          })}
      </ul>
    </section>
  );
});

/** Shelves of records seen from their side; one at a time is taken out. */
export function SpineRows({
  shelves,
  current,
  disc,
  onTurn,
  onSeen,
  onPick,
}: {
  shelves: readonly SpineShelfOf[];
  /** Keys of the records with the song that is playing. */
  current: readonly string[];
  /** The record that is out. */
  disc: string | undefined;
  onTurn: (key: string | null) => void;
  onSeen?: (seen: boolean) => void;
  /** Chooses a filter by its record. */
  onPick?: (key: string) => void;
}) {
  const [open, setOpen] = useState<string | null>(disc ?? null);
  // Another search puts back the record that was out.
  const [given, setGiven] = useState(disc);
  if (disc !== given) {
    setGiven(disc);
    setOpen(disc ?? null);
  }
  const [raw, save] = useSetting(SPINE_CUTS);
  const cuts = useMemo(() => normalizeCuts(raw), [raw]);
  const [cutting, setCutting] = useState<Standing | null>(null);

  const latest = useRef({ onTurn, onSeen, onPick });
  useEffect(() => {
    latest.current = { onTurn, onSeen, onPick };
  });
  const turn = useCallback((key: string | null) => {
    setOpen(key);
    latest.current.onTurn(key);
  }, []);
  const pick = useCallback((key: string) => latest.current.onPick?.(key), []);
  const see = useCallback((seen: boolean) => latest.current.onSeen?.(seen), []);

  // The shelves follow the words being typed when there is time: the keyboard comes first.
  const later = useDeferredValue(shelves);
  const shown = useMemo(
    () =>
      later.map((shelf) => ({
        ...shelf,
        stand: shelf.onAll ? shelf.records.slice(0, MOST) : shelf.records,
      })),
    [later],
  );
  // Coming back from an album or an artist: show the shelf it was taken from.
  const placed = useRef(false);
  useLayoutEffect(() => {
    if (placed.current) return;
    placed.current = true;
    const from = shown.find(({ stand }) => stand.some(({ key }) => key === open));
    if (from) document.getElementById(sectionId(from.id))?.scrollIntoView({ block: "center" });
  }, [shown, open]);

  const [pictures] = useState(() => ({ "--vinyl-disc": vinylPicture() }) as CSSProperties);
  const cutId = cutting?.album;
  return (
    <div className={onSeen && "beside-rail"} style={pictures}>
      {shown.map(({ id, title, records, stand, onAll }) => {
        if (stand.length === 0) return null;
        return (
          <SpineShelf
            key={id}
            id={id}
            title={title}
            records={stand}
            total={records.length}
            open={stand.find(({ key }) => key === open)?.key ?? null}
            playing={stand.find(({ key }) => current.includes(key))?.key ?? null}
            cuts={cuts}
            onOpen={turn}
            onSeen={see}
            onCut={setCutting}
            onAll={onAll}
            onPick={pick}
          />
        );
      })}
      <p className="pt-2 pr-4 text-xs text-muted-foreground">
        Dorsi e nomi degli artisti da{" "}
        <a href={SPINE_SOURCE} target="_blank" rel="noreferrer" className="underline">
          TheAudioDB
        </a>
      </p>
      {cutting && cutId && (
        <SpineCutter
          album={cutting}
          cut={cuts[cutId]}
          onClose={() => setCutting(null)}
          onSave={(cut) => {
            const { [cutId]: _, ...others } = cuts;
            void save(cut ? { ...others, [cutId]: cut } : others);
            setCutting(null);
          }}
        />
      )}
    </div>
  );
}

/** The whole library as it stands in a real shelf, with the column of letters at the side. */
export function SpineShelves({
  letters,
  current,
}: {
  letters: ReadonlyMap<string, Standing[]>;
  /** Key of the record with the song that is playing. */
  current: readonly string[];
}) {
  const { disc } = useSearch({ from: "/albums/" });
  const navigate = useNavigate({ from: "/albums/" });
  const [seen, setSeen] = useState(false);
  const shelves = useMemo(() => letterRows(letters), [letters]);
  return (
    <>
      <SpineRows
        shelves={shelves}
        current={current}
        disc={disc}
        onSeen={setSeen}
        onTurn={(key) =>
          void navigate({
            to: ".",
            search: key === null ? {} : { disc: key },
            replace: true,
            resetScroll: false,
          })
        }
      />
      <LetterRail letters={letters} away={seen} />
    </>
  );
}
