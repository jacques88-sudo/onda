import { createFileRoute, Link } from "@tanstack/react-router";
import { Disc3, Headphones, MicVocal, SearchX, type LucideIcon } from "lucide-react";
import { useCallback, useMemo } from "react";

import { EmptyState, ListSkeleton, Page } from "@/components/PageParts";
import { usePlayer } from "@/components/player/PlayerProvider";
import { FoundShelves } from "@/components/shelf/FoundShelves";
import { LetterShelves } from "@/components/shelf/LetterShelves";
import { SpineShelves } from "@/components/shelf/SpineShelves";
import { FilterChips, FilterList, SearchBar, type SetSearch } from "@/components/shelf/SearchBar";
import { Button } from "@/components/ui/button";
import { useArtistImages, useTracks } from "@/hooks/use-library";
import { useSetting } from "@/hooks/use-settings";
import { artistKey } from "@/lib/db";
import { albumIdOf, artistOf, groupAlbums, groupArtists } from "@/lib/music";
import {
  activeFilters,
  albumDisc,
  artistDisc,
  byLetter,
  isSide,
  parseShelfSearch,
  searchShelf,
  SIDES,
  splitSides,
  standingAlbum,
  standingArtist,
  standingByLetter,
  type Disc,
} from "@/lib/shelf";

export const Route = createFileRoute("/albums/")({
  validateSearch: parseShelfSearch,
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

function ShelfPage() {
  const { tracks: everything, isLoading } = useTracks();
  const images = useArtistImages();
  const player = usePlayer();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const [saved, save, ready] = useSetting("shelf");
  const view: View = saved === "artists" ? "artists" : "albums";
  const byArtist = view === "artists";
  /** Albums stand side by side as in a real shelf, or face the room one at a time. */
  const [faces, setFaces, facesReady] = useSetting("shelf-view");
  const onSide = faces !== "covers";

  /** Italian music, foreign music, or with neither chosen the whole library. */
  const sides = useMemo(() => splitSides(everything), [everything]);
  const [savedSide, setSide, sideReady] = useSetting("shelf-side");
  const side = sides && isSide(savedSide) ? savedSide : null;
  const tracks = side && sides ? sides[side] : everything;

  const { q, genre, decade, year, liked, length, browse } = search;
  const found = useMemo(
    () => searchShelf(tracks, parseShelfSearch({ q, genre, decade, year, liked, length })),
    [tracks, q, genre, decade, year, liked, length],
  );
  /** Letters are for browsing: they leave while searching or choosing a filter. */
  const browsing = !found && !browse;
  const title =
    found?.genre ??
    (q?.trim() ||
      activeFilters(search)
        .map((filter) => filter.label)
        .join(" · "));

  const setSearch = useCallback<SetSearch>(
    (patch, step = false) =>
      void navigate({
        to: ".",
        replace: !step,
        resetScroll: false,
        search: (prev) =>
          Object.fromEntries(
            Object.entries({ ...prev, ...patch }).filter(
              ([, value]) => value !== undefined && value !== "",
            ),
          ),
      }),
    [navigate],
  );

  const discs = useMemo<Disc[]>(
    () =>
      byArtist
        ? groupArtists(tracks).map((artist) => artistDisc(artist, images[artistKey(artist.name)]))
        : groupAlbums(tracks).map(albumDisc),
    [tracks, images, byArtist],
  );
  const current = player.current;
  const playing = !current ? null : byArtist ? artistOf(current) : albumIdOf(current);

  const letters = useMemo(() => byLetter(discs, ({ name }) => name), [discs]);
  const standing = useMemo(
    () =>
      standingByLetter(
        !onSide
          ? []
          : byArtist
            ? groupArtists(tracks).map((a) => standingArtist(a, images[artistKey(a.name)]))
            : groupAlbums(tracks).map((album) => standingAlbum(album)),
      ),
    [onSide, byArtist, tracks, images],
  );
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
    <Page wide={onSide && browse !== "menu" && search.folder !== "tracks"}>
      <div className="mb-2 flex min-h-12 items-center justify-between gap-3 pr-3">
        <div className="min-w-0">
          <h1 className="text-3xl font-bold">Scaffale</h1>
          {browsing && <p className="text-sm text-muted-foreground">{counted}</p>}
        </div>
        {sides && browse !== "menu" && (
          <Choice
            label="Quale musica"
            value={side}
            options={[
              ["italian", SIDES.italian],
              ["foreign", SIDES.foreign],
            ]}
            onChange={(next) => {
              setSearch({ disc: undefined });
              // Touching the one in use puts the whole library back.
              void setSide(next === side ? null : next);
            }}
          />
        )}
      </div>
      {tracks.length > 0 && <SearchBar search={search} setSearch={setSearch} rail={browsing} />}
      {found && !browse && (
        <FilterChips
          search={search}
          setSearch={setSearch}
          tracks={found.tracks}
          onPlay={() => player.playTracks(found.tracks, 0)}
        />
      )}
      {browsing && (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-2 pr-1">
          <Choice
            label="Dischi dello scaffale"
            value={view}
            options={[
              ["albums", "Album", Disc3],
              ["artists", "Artisti", MicVocal],
            ]}
            onChange={show}
          />
          <Button asChild variant="ghost" className="h-10 rounded-full px-3 text-primary">
            <Link to="/local">
              <Headphones /> Tutti i brani
            </Link>
          </Button>
        </div>
      )}
      {isLoading || !ready || !facesReady || !sideReady ? (
        <ListSkeleton />
      ) : discs.length === 0 ? (
        <EmptyState
          icon={<Disc3 />}
          title="Lo scaffale è vuoto"
          text="Quando aggiungi la tua musica, qui trovi i dischi da sfogliare per album o per artista."
        />
      ) : browse ? (
        <FilterList
          tracks={tracks}
          search={search}
          setSearch={setSearch}
          spines={onSide}
          onSpines={(next) => void setFaces(next ? "spines" : "covers")}
        />
      ) : found &&
        side &&
        found.tracks.length + found.albums.length + found.artists.length === 0 ? (
        <EmptyState
          icon={<SearchX />}
          title={`Niente tra gli ${SIDES[side].toLowerCase()}`}
          text="Stai guardando solo una parte della tua musica."
          action={
            <Button type="button" className="rounded-full" onClick={() => void setSide(null)}>
              Cerca in tutto lo scaffale
            </Button>
          }
        />
      ) : found ? (
        <FoundShelves
          found={found}
          title={title}
          search={search}
          setSearch={setSearch}
          spines={onSide}
        />
      ) : onSide ? (
        <SpineShelves
          key={`${view} ${side}`}
          letters={standing}
          current={playing === null ? [] : [byArtist ? `artist:${playing}` : playing]}
        />
      ) : (
        <LetterShelves key={`${view} ${side}`} letters={letters} playingDisc={playing} />
      )}
    </Page>
  );
}

/** Two ways side by side. */
function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  /** The one in use, or null for neither. */
  value: T | null;
  options: readonly (readonly [T, string, LucideIcon?])[];
  onChange: (value: T) => void;
}) {
  return (
    <div role="group" aria-label={label} className="flex rounded-full bg-secondary p-1">
      {options.map(([id, name, Icon]) => (
        <Button
          key={id}
          type="button"
          variant={value === id ? "default" : "ghost"}
          aria-pressed={value === id}
          className="h-10 rounded-full px-3"
          onClick={() => onChange(id)}
        >
          {Icon && <Icon />} {name}
        </Button>
      ))}
    </div>
  );
}
