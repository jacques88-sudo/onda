import { createFileRoute, Link } from "@tanstack/react-router";
import { ChevronsUp, Disc3, Headphones, MicVocal } from "lucide-react";
import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent,
} from "react";

import { Cover, hueOf, VinylRecord } from "@/components/Cover";
import { usePlayer } from "@/components/player/PlayerProvider";
import { EmptyState, ListSkeleton, Page, PageTitle } from "@/components/PageParts";
import { useCoverColor } from "@/hooks/use-cover-color";
import { Button } from "@/components/ui/button";
import { useArtistImages, useTracks } from "@/hooks/use-library";
import { useSetting } from "@/hooks/use-settings";
import { artistKey } from "@/lib/db";
import {
  albumIdOf,
  artistOf,
  compareShelf,
  countLabel,
  groupAlbums,
  groupArtists,
  letterOf,
  LETTERS,
} from "@/lib/music";

export const Route = createFileRoute("/albums/")({
  validateSearch: (search: Record<string, unknown>): { disc?: string } =>
    typeof search["disc"] === "string" ? { disc: search["disc"] } : {},
  head: () => ({
    meta: [
      { title: "Scaffale — Onda" },
      {
        name: "description",
        content:
          "Sfoglia i tuoi album sullo scaffale dei dischi di Onda e gira un dorso per vederne la copertina.",
      },
      { property: "og:title", content: "Scaffale — Onda" },
      { property: "og:description", content: "Sfoglia la tua musica copertina per copertina." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: ShelfPage,
});

type View = "albums" | "artists";

/** One record on the shelf: an album, or an artist with everything they have. */
interface Disc {
  id: string;
  name: string;
  detail: string;
  coverId: string | null;
  count: number;
}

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

function ShelfPage() {
  const { tracks, isLoading } = useTracks();
  const images = useArtistImages();
  const player = usePlayer();
  const navigate = Route.useNavigate();
  const [saved, save, ready] = useSetting("shelf");
  const view: View = saved === "artists" ? "artists" : "albums";
  const byArtist = view === "artists";

  const discs = useMemo<Disc[]>(
    () =>
      byArtist
        ? groupArtists(tracks).map((artist) => ({
            id: artist.name,
            name: artist.name,
            detail: countLabel(artist.tracks.length),
            coverId: images[artistKey(artist.name)] ?? artist.coverId,
            count: artist.tracks.length,
          }))
        : groupAlbums(tracks).map((album) => ({
            id: album.id,
            name: album.name,
            detail: album.artist,
            coverId: album.coverId,
            count: album.tracks.length,
          })),
    [tracks, images, byArtist],
  );
  const current = player.current;
  const playing = !current ? null : byArtist ? artistOf(current) : albumIdOf(current);

  const letters = useMemo(() => {
    const groups = new Map<string, Disc[]>();
    for (const disc of discs) {
      const letter = letterOf(disc.name);
      groups.set(letter, [...(groups.get(letter) ?? []), disc]);
    }
    for (const list of groups.values()) list.sort((a, b) => compareShelf(a.name, b.name));
    return groups;
  }, [discs]);
  function show(next: View) {
    if (next === view) return;
    void navigate({ to: ".", search: {}, replace: true });
    void save(next);
  }

  const counted = byArtist
    ? discs.length === 1
      ? "1 artista"
      : `${discs.length} artisti`
    : `${discs.length} album`;

  return (
    <Page>
      <PageTitle title="Scaffale" subtitle={counted} />
      <div className="mb-5 flex flex-wrap items-center justify-between gap-2">
        <div
          role="group"
          aria-label="Dischi dello scaffale"
          className="flex rounded-full bg-secondary p-1"
        >
          {(
            [
              ["albums", "Album", Disc3],
              ["artists", "Artisti", MicVocal],
            ] as const
          ).map(([id, label, Icon]) => (
            <Button
              key={id}
              type="button"
              variant={view === id ? "default" : "ghost"}
              aria-pressed={view === id}
              className="h-10 rounded-full px-4"
              onClick={() => show(id)}
            >
              <Icon /> {label}
            </Button>
          ))}
        </div>
        <Button asChild variant="ghost" className="h-10 rounded-full px-3 text-primary">
          <Link to="/local">
            <Headphones /> Tutti i brani
          </Link>
        </Button>
      </div>
      {isLoading || !ready ? (
        <ListSkeleton />
      ) : discs.length === 0 ? (
        <EmptyState
          icon={<Disc3 />}
          title="Lo scaffale è vuoto"
          text="Quando aggiungi la tua musica, qui trovi i dischi da sfogliare per album o per artista."
        />
      ) : (
        <Shelves
          key={view}
          view={view}
          letters={letters}
          playingDisc={playing}
          playing={player.playing}
        />
      )}
    </Page>
  );
}

const sectionId = (letter: string) => `scaffale-${letter === "#" ? "simboli" : letter}`;

/** One shelf under the other, a letter each, with the column of letters at the side. */
function Shelves({
  view,
  letters,
  playingDisc,
  playing,
}: {
  view: View;
  letters: Map<string, Disc[]>;
  playingDisc: string | null;
  playing: boolean;
}) {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const [open, setOpen] = useState<string | null>(search.disc ?? null);
  // The record just put back keeps its cover while it turns to its spine again.
  const [closing, setClosing] = useState<string | null>(null);
  const openNow = useRef(open);

  const turn = useCallback(
    (id: string | null) => {
      setClosing(openNow.current);
      openNow.current = id;
      setOpen(id);
      void navigate({
        to: ".",
        search: id ? { disc: id } : {},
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
    const from = [...letters].find(([, discs]) => discs.some((disc) => disc.id === open));
    if (from) document.getElementById(sectionId(from[0]))?.scrollIntoView({ block: "center" });
  }, [letters, open]);

  return (
    <>
      <div
        className="pr-3 md:pr-6"
        onKeyDown={(event) => {
          if (event.key === "Escape" && open) turn(null);
        }}
      >
        {LETTERS.map((letter) => {
          const discs = letters.get(letter);
          if (!discs) return null;
          const has = (id: string | null) => id !== null && discs.some((disc) => disc.id === id);
          return (
            <LetterShelf
              key={letter}
              view={view}
              letter={letter}
              discs={discs}
              open={has(open) ? open : null}
              closing={has(closing) ? closing : null}
              playingDisc={has(playingDisc) ? playingDisc : null}
              playing={has(playingDisc) && playing}
              onTurn={turn}
            />
          );
        })}
      </div>
      <LetterRail letters={letters} />
    </>
  );
}

const LetterShelf = memo(function LetterShelf({
  view,
  letter,
  discs,
  open,
  closing,
  playingDisc,
  playing,
  onTurn,
}: {
  view: View;
  letter: string;
  discs: Disc[];
  open: string | null;
  closing: string | null;
  playingDisc: string | null;
  playing: boolean;
  onTurn: (id: string | null) => void;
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
    <section ref={section} id={sectionId(letter)} data-letter={letter} className="letter-shelf">
      <h2 className="letter-shelf-name">
        {letter === "0" ? "0-9" : letter} <small>{discs.length}</small>
      </h2>
      <ul ref={row} className="shelf-row" aria-label={`Dischi con ${letter}`}>
        {filled &&
          discs.map((disc) => {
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
                  <Link
                    {...(view === "albums"
                      ? { to: "/albums/$album", params: { album: disc.id } }
                      : { to: "/artists/$artist", params: { artist: disc.id } })}
                    aria-label={`Apri ${disc.name}`}
                    tabIndex={isOpen ? 0 : -1}
                    className="shelf-cover"
                  >
                    <span className="shelf-vinyl">
                      <VinylRecord coverId={disc.coverId} seed={disc.name} playing={isPlaying} />
                    </span>
                    <span className="shelf-cover-art">
                      <Cover
                        coverId={disc.coverId}
                        seed={disc.name}
                        priority
                        className="w-full rounded-none"
                      />
                    </span>
                  </Link>
                )}
              </li>
            );
          })}
      </ul>
      <div aria-hidden className="shelf-board" />
      {shown && (
        <p className="mt-2 text-center text-sm" aria-live="polite">
          <span className="block truncate font-semibold">{shown.name}</span>
          <span className="block truncate text-muted-foreground">
            {view === "albums" ? `${shown.detail} · ${countLabel(shown.count)}` : shown.detail}
          </span>
        </p>
      )}
    </section>
  );
});

/** Touch a letter, or slide along them, to jump to its shelf. */
function LetterRail({ letters }: { letters: Map<string, Disc[]> }) {
  const { current } = usePlayer();
  const rail = useRef<HTMLElement>(null);
  const [here, setHere] = useState<string | null>(null);
  const [held, setHeld] = useState<string | null>(null);

  // Mark the letter of the shelf at the top of the screen.
  useEffect(() => {
    let frame = 0;
    const look = () => {
      frame = 0;
      let found: string | null = null;
      for (const node of document.querySelectorAll<HTMLElement>(".letter-shelf")) {
        if (node.getBoundingClientRect().top > 160) break;
        found = node.dataset["letter"] ?? null;
      }
      setHere(found);
    };
    const onScroll = () => {
      frame ||= requestAnimationFrame(look);
    };
    look();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll);
    };
  }, [letters]);

  /** A letter without records leads to the next one that has some. */
  function jump(index: number) {
    if (index < 0) {
      window.scrollTo({ top: 0, behavior: "instant" });
      return;
    }
    const target =
      LETTERS.slice(index).find((l) => letters.has(l)) ?? LETTERS.findLast((l) => letters.has(l));
    if (target) document.getElementById(sectionId(target))?.scrollIntoView({ behavior: "instant" });
  }

  function follow(event: PointerEvent<HTMLElement>) {
    const box = rail.current?.getBoundingClientRect();
    if (!box) return;
    const rows = LETTERS.length + 1;
    const at = Math.floor(((event.clientY - box.top) / box.height) * rows);
    const index = Math.max(0, Math.min(rows - 1, at)) - 1;
    const letter = index < 0 ? "↑" : (LETTERS[index] ?? null);
    if (letter === held) return;
    setHeld(letter);
    jump(index);
  }

  return (
    <>
      <nav
        ref={rail}
        aria-label="Vai alla lettera"
        className="letter-rail"
        style={{ "--rail-player": current ? "var(--player-h)" : "0px" } as CSSProperties}
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId);
          follow(event);
        }}
        onPointerMove={(event) => {
          if (held !== null) follow(event);
        }}
        onPointerUp={() => setHeld(null)}
        onPointerCancel={() => setHeld(null)}
      >
        <button type="button" aria-label="Torna in cima" onClick={() => jump(-1)}>
          <ChevronsUp aria-hidden />
        </button>
        {LETTERS.map((letter, i) => (
          <button
            key={letter}
            type="button"
            data-here={letter === here}
            data-empty={!letters.has(letter)}
            onClick={() => jump(i)}
          >
            {letter}
          </button>
        ))}
      </nav>
      {held !== null && (
        <div aria-hidden className="letter-bubble">
          {held}
        </div>
      )}
    </>
  );
}
