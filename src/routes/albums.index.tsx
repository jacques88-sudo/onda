import { createFileRoute, Link } from "@tanstack/react-router";
import { Disc3, Headphones, MicVocal } from "lucide-react";
import { useCallback, useMemo } from "react";

import { EmptyState, ListSkeleton, Page } from "@/components/PageParts";
import { usePlayer } from "@/components/player/PlayerProvider";
import { FoundShelves } from "@/components/shelf/FoundShelves";
import { LetterShelves } from "@/components/shelf/LetterShelves";
import { FilterChips, FilterList, SearchBar, type SetSearch } from "@/components/shelf/SearchBar";
import { Button } from "@/components/ui/button";
import { useArtistImages, useTracks } from "@/hooks/use-library";
import { useSetting } from "@/hooks/use-settings";
import { artistKey } from "@/lib/db";
import {
  albumIdOf,
  artistOf,
  compareShelf,
  groupAlbums,
  groupArtists,
  letterOf,
} from "@/lib/music";
import {
  activeFilters,
  albumDisc,
  artistDisc,
  parseShelfSearch,
  searchShelf,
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
  const { tracks, isLoading } = useTracks();
  const images = useArtistImages();
  const player = usePlayer();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const [saved, save, ready] = useSetting("shelf");
  const view: View = saved === "artists" ? "artists" : "albums";
  const byArtist = view === "artists";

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
      <div className="mb-2 flex items-baseline justify-between gap-3 pr-4">
        <h1 className="text-3xl font-bold">Scaffale</h1>
        {browsing && <p className="text-sm text-muted-foreground">{counted}</p>}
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
      )}
      {isLoading || !ready ? (
        <ListSkeleton />
      ) : discs.length === 0 ? (
        <EmptyState
          icon={<Disc3 />}
          title="Lo scaffale è vuoto"
          text="Quando aggiungi la tua musica, qui trovi i dischi da sfogliare per album o per artista."
        />
      ) : browse ? (
        <FilterList tracks={tracks} search={search} setSearch={setSearch} />
      ) : found ? (
        <FoundShelves found={found} title={title} search={search} setSearch={setSearch} />
      ) : (
        <LetterShelves
          key={view}
          letters={letters}
          playingDisc={playing}
          playing={player.playing}
        />
      )}
    </Page>
  );
}
