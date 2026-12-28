import { createFileRoute, Link } from "@tanstack/react-router";
import { Disc3, Heart, ListMusic, MicVocal, Music2, Search, SearchX } from "lucide-react";
import { useMemo } from "react";

import { ImportButton } from "@/components/ImportButton";
import { EmptyState, ListSkeleton, Page, PageTitle, PlayButtons } from "@/components/PageParts";
import { TrackList } from "@/components/TrackList";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useTracks } from "@/hooks/use-library";
import {
  albumOf,
  artistOf,
  compareText,
  factsLabel,
  listGenres,
  matchesGenre,
  type Track,
} from "@/lib/music";

const SORTS = {
  recent: "Aggiunti di recente",
  title: "Titolo",
  artist: "Artista",
  album: "Album",
} as const;
type Sort = keyof typeof SORTS;
const isSort = (v: string | undefined): v is Sort => v !== undefined && v in SORTS;

export const Route = createFileRoute("/local")({
  validateSearch: (
    search: Record<string, unknown>,
  ): { q?: string; sort?: string; genre?: string } => {
    const q = search["q"];
    const sort = search["sort"];
    const genre = search["genre"];
    return {
      ...(typeof q === "string" && q ? { q: q.slice(0, 100) } : {}),
      ...(typeof sort === "string" && sort ? { sort } : {}),
      ...(typeof genre === "string" && genre ? { genre: genre.slice(0, 300) } : {}),
    };
  },
  head: () => ({
    meta: [
      { title: "Onda — I tuoi brani" },
      {
        name: "description",
        content:
          "Ascolta i tuoi brani con Onda: importa i file audio sul dispositivo, crea playlist e riproduci la tua musica anche senza rete.",
      },
      { property: "og:title", content: "Onda — I tuoi brani" },
      {
        property: "og:description",
        content:
          "Il lettore installabile per ascoltare la tua musica, salvata sul tuo dispositivo.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Library,
});

function sortTracks(tracks: Track[], sort: Sort): Track[] {
  if (sort === "recent") return tracks;
  const key = sort === "title" ? (t: Track) => t.title : sort === "artist" ? artistOf : albumOf;
  return [...tracks].sort((a, b) => compareText(key(a), key(b)) || compareText(a.title, b.title));
}

function Library() {
  const { tracks, isLoading } = useTracks();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const q = search.q ?? "";
  const genre = search.genre ?? "";
  const genres = useMemo(() => listGenres(tracks), [tracks]);
  const sort: Sort = isSort(search.sort) ? search.sort : "recent";

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const filtered = needle
      ? tracks.filter((t) => `${t.title} ${t.artist} ${t.album}`.toLowerCase().includes(needle))
      : tracks;
    return sortTracks(
      filtered.filter((track) => matchesGenre(track, genre)),
      sort,
    );
  }, [tracks, q, sort, genre]);

  const setSearch = (patch: { q?: string; sort?: string; genre?: string }) =>
    void navigate({
      to: ".",
      replace: true,
      search: (prev) => {
        const next = { ...prev, ...patch };
        if (!next.q) delete next.q;
        if (!next.genre) delete next.genre;
        if (!next.sort || next.sort === "recent") delete next.sort;
        return next;
      },
    });

  return (
    <Page>
      <PageTitle
        title="Brani"
        subtitle={tracks.length > 0 ? factsLabel(tracks) : "La tua musica, sul tuo dispositivo"}
      />

      <nav
        aria-label="La tua libreria"
        className="library-shortcuts mb-6 grid grid-cols-4 gap-2 sm:gap-3"
      >
        <Link to="/albums" className="library-shortcut">
          <Disc3 aria-hidden />
          <span>Album</span>
        </Link>
        <Link to="/playlists" className="library-shortcut">
          <ListMusic aria-hidden />
          <span>Playlist</span>
        </Link>
        <Link to="/artists" className="library-shortcut">
          <MicVocal aria-hidden />
          <span>Artisti</span>
        </Link>
        <Link to="/favorites" className="library-shortcut">
          <Heart aria-hidden />
          <span>Preferiti</span>
        </Link>
      </nav>

      {isLoading ? (
        <ListSkeleton />
      ) : tracks.length === 0 ? (
        <EmptyState
          icon={<Music2 />}
          title="Aggiungi i tuoi primi brani"
          text="Scegli i file audio dal telefono o dal computer: restano salvati su questo dispositivo e si ascoltano anche senza rete. Copertine e artisti li cerco io online."
          action={
            <ImportButton
              size="lg"
              className="rounded-full bg-brand px-7 font-semibold text-primary-foreground shadow-glow hover:opacity-90"
            />
          }
        />
      ) : (
        <>
          <div className="library-filters mb-5 grid grid-cols-2 gap-2 sm:grid-cols-[minmax(0,1fr)_auto_auto]">
            <div className="relative col-span-2 sm:col-span-1">
              <Search
                aria-hidden
                className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground"
              />
              <Input
                type="search"
                value={q}
                onChange={(e) => setSearch({ q: e.target.value })}
                placeholder="Cerca per titolo, artista o album"
                aria-label="Cerca nei brani"
                className="h-11 rounded-full border-transparent bg-secondary pl-10"
              />
            </div>
            <Select
              value={genre || "__all__"}
              onValueChange={(value) => setSearch({ genre: value === "__all__" ? "" : value })}
            >
              <SelectTrigger
                aria-label="Genere musicale"
                className="h-11 w-full rounded-full border-transparent bg-secondary px-4 sm:w-48"
              >
                <SelectValue placeholder="Tutti i generi" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__all__">Tutti i generi</SelectItem>
                {genres.map((value) => (
                  <SelectItem key={value} value={value}>
                    {value}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={sort} onValueChange={(value) => setSearch({ sort: value })}>
              <SelectTrigger
                aria-label="Ordina per"
                className="h-11 rounded-full border-transparent bg-secondary px-4 sm:w-56"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Object.entries(SORTS).map(([value, label]) => (
                  <SelectItem key={value} value={value}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {shown.length === 0 ? (
            <EmptyState
              icon={<SearchX />}
              title="Nessun risultato"
              text={
                q
                  ? `Non ho trovato brani per "${q}" con questi filtri. Prova un’altra parola o genere.`
                  : "Nessun brano di questo genere. Scegli Tutti i generi per tornare alla libreria."
              }
            />
          ) : (
            <>
              <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-sm font-bold text-primary">
                  I tuoi brani{" "}
                  <span className="ml-1 font-normal text-muted-foreground">({shown.length})</span>
                </h2>
                <PlayButtons tracks={shown} />
              </div>
              <TrackList tracks={shown} />
            </>
          )}
        </>
      )}
    </Page>
  );
}
