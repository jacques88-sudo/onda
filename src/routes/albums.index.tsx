import { createFileRoute, Link } from "@tanstack/react-router";
import { Disc3, Headphones, MicVocal } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";

import { Cover, hueOf, VinylRecord } from "@/components/Cover";
import { usePlayer } from "@/components/player/PlayerProvider";
import { EmptyState, ListSkeleton, Page, PageTitle } from "@/components/PageParts";
import { useCoverColor } from "@/hooks/use-cover-color";
import { Button } from "@/components/ui/button";
import { useArtistImages, useTracks } from "@/hooks/use-library";
import { useSetting } from "@/hooks/use-settings";
import { artistKey } from "@/lib/db";
import { albumIdOf, artistOf, countLabel, groupAlbums, groupArtists } from "@/lib/music";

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

/** Distance between two neighbouring spines, in pixels: how far a finger moves per record. */
const PITCH = 10;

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
  onTurn: (slot: HTMLElement | null) => void;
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
      onClick={(event) => onTurn(event.currentTarget.closest("li"))}
    >
      <span className="spine-title">{disc.name}</span>
      <span className="spine-artist">{disc.detail}</span>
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
        <Shelf key={view} view={view} discs={discs} playingDisc={playing} />
      )}
    </Page>
  );
}

function Shelf({
  view,
  discs,
  playingDisc,
}: {
  view: View;
  discs: Disc[];
  playingDisc: string | null;
}) {
  const player = usePlayer();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const [open, setOpen] = useState<string | null>(search.disc ?? null);
  // The record just put back keeps its cover while it turns to its spine again.
  const [closing, setClosing] = useState<string | null>(null);
  const [focus, setFocus] = useState(0);
  const shelf = useRef<HTMLUListElement>(null);
  const placed = useRef(false);
  const selected = discs.find((disc) => disc.id === open);
  const shown = selected ?? discs[focus];

  // Lean every sleeve away from the middle of the shelf and stand the middle one up.
  const fan = useCallback(() => {
    const list = shelf.current;
    if (!list) return;
    const middle = list.scrollLeft + list.clientWidth / 2;
    const slots = [...list.children] as HTMLElement[];
    const leans = slots.map((slot) => (slot.offsetLeft + slot.offsetWidth / 2 - middle) / PITCH);
    let nearest = 0;
    leans.forEach((lean, i) => {
      if (Math.abs(lean) < Math.abs(leans[nearest] ?? Infinity)) nearest = i;
      const clamped = Math.max(-1, Math.min(1, lean));
      slots[i]?.style.setProperty("--lean", clamped.toFixed(3));
      slots[i]?.style.setProperty("--stand", (1 - Math.abs(clamped)).toFixed(3));
    });
    slots.forEach((slot, i) => {
      slot.dataset["focus"] = String(i === nearest);
    });
    setFocus(nearest);
  }, []);

  // Keep fanning while a sleeve turns, because its width pushes the others along.
  useEffect(() => {
    let frame = 0;
    const until = performance.now() + 520;
    const tick = () => {
      fan();
      if (performance.now() < until) frame = requestAnimationFrame(tick);
    };
    tick();
    window.addEventListener("resize", fan);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", fan);
    };
  }, [fan, open, discs.length]);

  // Coming back to the page: bring the record that was turned back to the middle.
  useEffect(() => {
    if (placed.current || discs.length === 0) return;
    placed.current = true;
    const at = discs.findIndex((disc) => disc.id === (open ?? playingDisc));
    shelf.current?.children[at]?.scrollIntoView({ inline: "center", block: "nearest" });
  }, [discs, open, playingDisc]);

  function turn(id: string | null, slot?: HTMLElement | null) {
    setClosing(open);
    setOpen(id);
    void navigate({ to: ".", search: id ? { disc: id } : {}, replace: true });
    // Centre it once the sleeve has finished turning and has its full width.
    if (slot)
      window.setTimeout(
        () => slot.scrollIntoView({ inline: "center", block: "nearest", behavior: "smooth" }),
        460,
      );
  }

  if (!shown) return null;
  return (
    <>
      <div className="record-shelf-frame">
        <ul
          ref={shelf}
          className="record-shelf"
          aria-label="Scaffale dei dischi"
          onScroll={fan}
          onKeyDown={(event) => {
            if (event.key === "Escape" && open) turn(null);
          }}
        >
          {discs.map((disc) => {
            const isOpen = disc.id === open;
            const playing = player.playing && playingDisc === disc.id;
            return (
              <li key={disc.id} className="shelf-slot" data-open={isOpen}>
                <div className="shelf-lean">
                  <Spine
                    disc={disc}
                    open={isOpen}
                    playing={playing}
                    current={playingDisc === disc.id}
                    onTurn={(slot) => turn(disc.id, slot)}
                  />
                  <Link
                    {...(view === "albums"
                      ? { to: "/albums/$album", params: { album: disc.id } }
                      : { to: "/artists/$artist", params: { artist: disc.id } })}
                    aria-label={`Apri ${disc.name}`}
                    tabIndex={isOpen ? 0 : -1}
                    className="shelf-cover"
                  >
                    {(isOpen || disc.id === closing) && (
                      <>
                        <span className="shelf-vinyl">
                          <VinylRecord coverId={disc.coverId} seed={disc.name} playing={playing} />
                        </span>
                        <span className="shelf-cover-art">
                          <Cover
                            coverId={disc.coverId}
                            seed={disc.name}
                            priority
                            className="w-full rounded-none"
                          />
                        </span>
                      </>
                    )}
                  </Link>
                </div>
              </li>
            );
          })}
        </ul>
      </div>
      <div className="mt-4 text-center" aria-live="polite">
        <h2 className="truncate text-xl font-bold">{shown.name}</h2>
        <p className="truncate text-sm text-muted-foreground">
          {view === "albums" ? `${shown.detail} · ${countLabel(shown.count)}` : shown.detail}
        </p>
        <p className="mt-1 text-xs text-primary">
          {selected
            ? view === "albums"
              ? "Tocca la copertina per aprire l’album"
              : "Tocca la foto per aprire l’artista"
            : "Sfoglia i dorsi e tocca un disco per girarlo"}
        </p>
      </div>
    </>
  );
}
