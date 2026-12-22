import { createFileRoute, Link } from "@tanstack/react-router";
import { Disc3 } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";

import { Cover, hueOf, VinylRecord } from "@/components/Cover";
import { usePlayer } from "@/components/player/PlayerProvider";
import { EmptyState, ListSkeleton, Page, PageTitle } from "@/components/PageParts";
import { useCoverColor } from "@/hooks/use-cover-color";
import { useTracks } from "@/hooks/use-library";
import { albumIdOf, countLabel, groupAlbums, type AlbumGroup } from "@/lib/music";

export const Route = createFileRoute("/albums/")({
  validateSearch: (search: Record<string, unknown>): { album?: string } =>
    typeof search["album"] === "string" ? { album: search["album"] } : {},
  head: () => ({
    meta: [
      { title: "Album — Onda" },
      { name: "description", content: "Sfoglia i tuoi album sullo scaffale dei dischi di Onda e gira un dorso per vederne la copertina." },
      { property: "og:title", content: "Album — Onda" },
      { property: "og:description", content: "Sfoglia la tua musica copertina per copertina." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Albums,
});

/** Distance between two neighbouring spines, in pixels: how far a finger moves per record. */
const PITCH = 10;

function Spine({ album, open, playing, current, onTurn }: {
  album: AlbumGroup;
  open: boolean;
  playing: boolean;
  current: boolean;
  onTurn: (slot: HTMLElement | null) => void;
}) {
  const color = useCoverColor(album.coverId);
  return (
    <button
      type="button"
      aria-label={`${album.name} — ${album.artist}`}
      aria-expanded={open}
      tabIndex={open ? -1 : 0}
      className="record-spine"
      style={{ [color ? "--spine" : "--hue"]: color ? color.background : hueOf(album.name) } as CSSProperties}
      data-ink={color?.light ? "dark" : "light"}
      data-playing={playing}
      onClick={(event) => onTurn(event.currentTarget.closest("li"))}
    >
      <span className="spine-title">{album.name}</span>
      <span className="spine-artist">{album.artist}</span>
      {current && <span aria-hidden className="spine-playing" />}
    </button>
  );
}

function Albums() {
  const { tracks, isLoading } = useTracks();
  const player = usePlayer();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const albums = useMemo(() => groupAlbums(tracks), [tracks]);
  const playingAlbum = player.current ? albumIdOf(player.current) : null;
  const [open, setOpen] = useState<string | null>(search.album ?? null);
  // The record just put back keeps its cover while it turns to its spine again.
  const [closing, setClosing] = useState<string | null>(null);
  const [focus, setFocus] = useState(0);
  const shelf = useRef<HTMLUListElement>(null);
  const placed = useRef(false);
  const selected = albums.find((album) => album.id === open);
  const shown = selected ?? albums[focus];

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
  }, [fan, open, albums.length]);

  // Coming back to the page: bring the record that was turned back to the middle.
  useEffect(() => {
    if (placed.current || albums.length === 0) return;
    placed.current = true;
    const at = albums.findIndex((album) => album.id === (open ?? playingAlbum));
    shelf.current?.children[at]?.scrollIntoView({ inline: "center", block: "nearest" });
  }, [albums, open, playingAlbum]);

  function turn(id: string | null, slot?: HTMLElement | null) {
    setClosing(open);
    setOpen(id);
    void navigate({ to: ".", search: id ? { album: id } : {}, replace: true });
    // Centre it once the sleeve has finished turning and has its full width.
    if (slot) window.setTimeout(() => slot.scrollIntoView({ inline: "center", block: "nearest", behavior: "smooth" }), 460);
  }

  return (
    <Page>
      <PageTitle
        title="Album"
        subtitle={albums.length === 1 ? "1 album" : `${albums.length} album`}
      />
      {isLoading ? (
        <ListSkeleton />
      ) : !shown ? (
        <EmptyState
          icon={<Disc3 />}
          title="Ancora nessun album"
          text="Quando aggiungi dei brani, qui li trovi raccolti per album con la loro copertina."
        />
      ) : (
        <>
          <div className="record-shelf-frame">
            <ul
              ref={shelf}
              className="record-shelf"
              aria-label="Scaffale degli album"
              onScroll={fan}
              onKeyDown={(event) => {
                if (event.key === "Escape" && open) turn(null);
              }}
            >
              {albums.map((album) => {
                const isOpen = album.id === open;
                const playing = player.playing && playingAlbum === album.id;
                return (
                  <li key={album.id} className="shelf-slot" data-open={isOpen}>
                    <div className="shelf-lean">
                    <Spine
                      album={album}
                      open={isOpen}
                      playing={playing}
                      current={playingAlbum === album.id}
                      onTurn={(slot) => turn(album.id, slot)}
                    />
                    <Link
                      to="/albums/$album"
                      params={{ album: album.id }}
                      aria-label={`Apri l’album ${album.name}`}
                      tabIndex={isOpen ? 0 : -1}
                      className="shelf-cover"
                    >
                      {(isOpen || album.id === closing) && (
                        <>
                          <span className="shelf-vinyl">
                            <VinylRecord coverId={album.coverId} seed={album.name} playing={playing} />
                          </span>
                          <span className="shelf-cover-art">
                            <Cover coverId={album.coverId} seed={album.name} priority className="w-full rounded-none" />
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
              {shown.artist} · {countLabel(shown.tracks.length)}
            </p>
            <p className="mt-1 text-xs text-primary">
              {selected ? "Tocca la copertina per aprire l’album" : "Sfoglia i dorsi e tocca un disco per girarlo"}
            </p>
          </div>
        </>
      )}
    </Page>
  );
}
