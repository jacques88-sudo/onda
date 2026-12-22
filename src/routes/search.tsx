import { createFileRoute, Link } from "@tanstack/react-router";
import {
  ArrowLeft,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  Clock,
  Disc3,
  Guitar,
  Heart,
  Music2,
  Play,
  Radio,
  Search,
  SearchX,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { useMemo } from "react";

import { Cover } from "@/components/Cover";
import { EmptyState, ListSkeleton, Page, PlayButtons } from "@/components/PageParts";
import { TrackList } from "@/components/TrackList";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { usePlayer } from "@/components/player/PlayerProvider";
import { useArtistImages, useTracks } from "@/hooks/use-library";
import { artistKey } from "@/lib/db";
import {
  countLabel,
  groupArtists,
  listGenres,
  matchesGenre,
  totalDurationLabel,
} from "@/lib/music";
import {
  decadeLabel,
  fitsLength,
  isLength,
  LENGTHS,
  listYears,
  searchLibrary,
  type LengthFilter,
} from "@/lib/search";

const BROWSE = { menu: "Filtri", genre: "Generi", year: "Anni", length: "Durata" } as const;
type Browse = keyof typeof BROWSE;
const isBrowse = (value: unknown): value is Browse => typeof value === "string" && value in BROWSE;

interface SearchParams {
  q?: string;
  genre?: string;
  decade?: number;
  year?: number;
  liked?: boolean;
  length?: LengthFilter;
  /** The filter list on screen: the menu of filters, or the values of one. */
  browse?: Browse;
}

export const Route = createFileRoute("/search")({
  validateSearch: (search: Record<string, unknown>): SearchParams => {
    const decade = Number(search["decade"]);
    const year = Number(search["year"]);
    const length = search["length"];
    const browse = search["browse"];
    return {
      ...(typeof search["q"] === "string" && search["q"] ? { q: search["q"].slice(0, 100) } : {}),
      ...(typeof search["genre"] === "string" && search["genre"]
        ? { genre: search["genre"].slice(0, 300) }
        : {}),
      ...(Number.isInteger(decade) && decade >= 1000 && decade <= 2100 ? { decade } : {}),
      ...(search["liked"] === true || search["liked"] === "true" ? { liked: true } : {}),
      ...(Number.isInteger(year) && year >= 1000 && year <= 2100 ? { year } : {}),
      ...(isLength(length) ? { length } : {}),
      ...(isBrowse(browse) ? { browse } : {}),
    };
  },
  head: () => ({
    meta: [
      { title: "Cerca musica — Onda" },
      {
        name: "description",
        content:
          "Cerca brani, artisti e album nella tua libreria locale o esplora i generi musicali su Onda.",
      },
      { property: "og:title", content: "Cerca musica — Onda" },
      {
        property: "og:description",
        content: "Trova la tua musica per titolo, artista, album e genere.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: SearchMusic,
});

function SearchMusic() {
  const { tracks, isLoading } = useTracks();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const q = search.q ?? "";
  const genre = search.genre ?? "";
  const { decade, year, liked, length, browse } = search;
  const filtersOpen = browse !== undefined;
  const activeCount =
    Number(Boolean(genre)) +
    Number(decade !== undefined) +
    Number(year !== undefined) +
    Number(liked === true) +
    Number(length !== undefined);
  const typed = q.trim() !== "";
  /** Filters alone open the category screen: radio for all of it, or one artist. */
  const category = !typed && activeCount > 0;
  const onlyGenre = category && activeCount === 1 && Boolean(genre);
  const categoryTitle = [
    genre,
    decade !== undefined ? decadeLabel(decade) : "",
    year?.toString() ?? "",
    length ? LENGTHS[length] : "",
    liked ? "Preferiti" : "",
  ]
    .filter(Boolean)
    .join(" · ");
  const genres = useMemo(() => listGenres(tracks), [tracks]);
  const years = useMemo(() => listYears(tracks), [tracks]);
  const found = useMemo(() => searchLibrary(tracks, search), [tracks, search]);
  const shown = found.tracks;
  const player = usePlayer();
  const images = useArtistImages();
  const artists = useMemo(() => (category ? groupArtists(shown) : []), [shown, category]);
  /** Opening a list or picking from it adds a step the back button undoes. */
  const setSearch = (
    patch: { [K in keyof SearchParams]: SearchParams[K] | undefined },
    step = false,
  ) =>
    void navigate({
      to: ".",
      replace: !step,
      search: (prev) => {
        const next: SearchParams = {};
        const merged = { ...prev, ...patch };
        if (merged.q) next.q = merged.q;
        if (merged.genre) next.genre = merged.genre;
        if (merged.decade !== undefined) next.decade = merged.decade;
        if (merged.year !== undefined) next.year = merged.year;
        if (merged.liked) next.liked = true;
        if (merged.length) next.length = merged.length;
        if (merged.browse) next.browse = merged.browse;
        return next;
      },
    });
  const clear = () =>
    setSearch({
      q: undefined,
      genre: undefined,
      decade: undefined,
      year: undefined,
      liked: undefined,
      length: undefined,
      browse: undefined,
    });
  const resetFilters = () =>
    setSearch({
      genre: undefined,
      decade: undefined,
      year: undefined,
      liked: undefined,
      length: undefined,
    });
  const coverOf = (list: typeof tracks) => list.find((t) => t.cover_id)?.cover_id ?? null;
  const tiles =
    browse === "genre"
      ? genres.map((value) => {
          const list = tracks.filter((t) => matchesGenre(t, value));
          return {
            key: value,
            name: value,
            list: list.length,
            text: countLabel(list.length),
            coverId: coverOf(list),
            pick: () => setSearch({ genre: value, browse: undefined }, true),
          };
        })
      : browse === "year"
        ? years.map((group) => ({
            key: group.year.toString(),
            name: group.year.toString(),
            list: group.count,
            text: `${countLabel(group.count)} · ${totalDurationLabel(
              tracks.filter((t) => t.year === group.year),
            )}`,
            coverId: group.coverId,
            pick: () => setSearch({ year: group.year, decade: undefined, browse: undefined }, true),
          }))
        : browse === "length"
          ? (Object.keys(LENGTHS) as LengthFilter[]).map((value) => {
              const list = tracks.filter((t) => fitsLength(t.duration_seconds, value));
              return {
                key: value,
                name: LENGTHS[value],
                list: list.length,
                text: countLabel(list.length),
                coverId: coverOf(list),
                pick: () => setSearch({ length: value, browse: undefined }, true),
              };
            })
          : [];
  const menu = [
    { id: "genre", label: "Generi", icon: Guitar, value: genre },
    { id: "year", label: "Anni", icon: CalendarDays, value: year?.toString() ?? "" },
    { id: "length", label: "Durata", icon: Clock, value: length ? LENGTHS[length] : "" },
  ] as const;
  const total = shown.length + found.albums.length + found.artists.length;
  return (
    <Page>
      <h1 className="mb-5 text-3xl font-bold">Cerca</h1>
      <div className="search-panel">
        <div className="relative">
          <Search
            aria-hidden
            className="pointer-events-none absolute top-1/2 left-4 size-6 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            type="search"
            value={q}
            onChange={(e) => setSearch({ q: e.target.value })}
            aria-label="Cerca musica"
            placeholder="Cerca musica..."
            className="h-14 rounded-xl border-transparent bg-card pl-13 pr-4 text-lg shadow-none"
          />
        </div>
        <p className="mt-3 text-xs text-muted-foreground">
          Brani, artisti e album su questo dispositivo
        </p>
        <div className="mt-4 border-t border-border pt-3">
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              className="h-10 min-w-0 flex-1 justify-start rounded-xl px-3"
              aria-label="Filtri"
              aria-expanded={filtersOpen}
              aria-controls="search-filters"
              onClick={() => setSearch({ browse: filtersOpen ? undefined : "menu" }, !filtersOpen)}
            >
              <SlidersHorizontal aria-hidden className="size-4" />
              <span>Filtri</span>
              {activeCount > 0 && (
                <span
                  className="rounded-full bg-primary px-2 py-0.5 text-xs font-semibold text-primary-foreground"
                  aria-label={`${activeCount} filtri attivi`}
                >
                  {activeCount}
                </span>
              )}
              <ChevronDown
                aria-hidden
                className={`ml-auto size-4 transition-transform ${filtersOpen ? "rotate-180" : ""}`}
              />
            </Button>
            {activeCount > 0 && (
              <Button type="button" variant="ghost" size="sm" onClick={resetFilters}>
                Azzera
              </Button>
            )}
          </div>
          {browse === "menu" && (
            <ul id="search-filters" aria-label="Filtri di ricerca" className="filter-menu">
              {menu.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    className="filter-row"
                    onClick={() => setSearch({ browse: item.id }, true)}
                  >
                    <span className="filter-row-icon">
                      <item.icon aria-hidden />
                    </span>
                    <span className="truncate text-left text-lg font-semibold">{item.label}</span>
                    <span className="truncate text-sm text-primary">{item.value}</span>
                    <ChevronRight aria-hidden className="size-5 text-muted-foreground" />
                  </button>
                </li>
              ))}
              <li>
                <button
                  type="button"
                  className="filter-row"
                  aria-pressed={liked === true}
                  onClick={() => setSearch({ liked: liked ? undefined : true, browse: undefined })}
                >
                  <span className="filter-row-icon">
                    <Heart aria-hidden />
                  </span>
                  <span className="truncate text-left text-lg font-semibold">Preferiti</span>
                  <span className="truncate text-sm text-primary">{liked ? "Attivo" : ""}</span>
                  <span />
                </button>
              </li>
            </ul>
          )}
          {activeCount > 0 && (
            <ul aria-label="Filtri attivi" className="mt-3 flex flex-wrap gap-2">
              {genre && (
                <li>
                  <button
                    type="button"
                    className="search-chip gap-1.5"
                    data-selected="true"
                    aria-label={`Rimuovi filtro genere ${genre}`}
                    onClick={() => setSearch({ genre: undefined })}
                  >
                    {genre}
                    <X aria-hidden className="size-3.5" />
                  </button>
                </li>
              )}
              {decade !== undefined && (
                <li>
                  <button
                    type="button"
                    className="search-chip gap-1.5"
                    data-selected="true"
                    aria-label={`Rimuovi filtro ${decadeLabel(decade)}`}
                    onClick={() => setSearch({ decade: undefined })}
                  >
                    {decadeLabel(decade)}
                    <X aria-hidden className="size-3.5" />
                  </button>
                </li>
              )}
              {year !== undefined && (
                <li>
                  <button
                    type="button"
                    className="search-chip gap-1.5"
                    data-selected="true"
                    aria-label={`Rimuovi filtro anno ${year}`}
                    onClick={() => setSearch({ year: undefined })}
                  >
                    {year}
                    <X aria-hidden className="size-3.5" />
                  </button>
                </li>
              )}
              {length && (
                <li>
                  <button
                    type="button"
                    className="search-chip gap-1.5"
                    data-selected="true"
                    aria-label={`Rimuovi filtro durata ${LENGTHS[length]}`}
                    onClick={() => setSearch({ length: undefined })}
                  >
                    {LENGTHS[length]}
                    <X aria-hidden className="size-3.5" />
                  </button>
                </li>
              )}
              {liked && (
                <li>
                  <button
                    type="button"
                    className="search-chip gap-1.5"
                    data-selected="true"
                    aria-label="Rimuovi filtro preferiti"
                    onClick={() => setSearch({ liked: undefined })}
                  >
                    Preferiti
                    <X aria-hidden className="size-3.5" />
                  </button>
                </li>
              )}
            </ul>
          )}
        </div>
      </div>
      {isLoading ? (
        <ListSkeleton />
      ) : browse && browse !== "menu" ? (
        <section aria-label={BROWSE[browse]} className="mt-6">
          <div className="mb-4 grid grid-cols-[auto_minmax(0,1fr)] items-center gap-2">
            <Button
              variant="ghost"
              size="icon"
              aria-label="Torna ai filtri"
              onClick={() => setSearch({ browse: "menu" })}
            >
              <ArrowLeft />
            </Button>
            <h2 className="truncate text-2xl font-bold uppercase">{BROWSE[browse]}</h2>
          </div>
          {tiles.length ? (
            <ul className="artist-tiles">
              {tiles.map((tile) => (
                <li key={tile.key}>
                  <button type="button" className="artist-tile w-full" onClick={tile.pick}>
                    <Cover coverId={tile.coverId} seed={tile.name} className="artist-tile-art" />
                    <span className="artist-tile-name">
                      <span>
                        <span className="block">{tile.name}</span>
                        <span className="mt-1 block text-xs font-normal">{tile.text}</span>
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState
              icon={<SearchX />}
              title="Ancora niente qui"
              text={
                browse === "year"
                  ? "Nessun brano ha l'anno indicato: puoi aggiungerlo dalle informazioni del brano."
                  : "Aggiungi brani in Locale per vederli raggruppati qui."
              }
            />
          )}
        </section>
      ) : category ? (
        <section aria-label={`Artisti: ${categoryTitle}`} className="mt-6">
          <div className="mb-4 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
            <h2 className="truncate text-2xl font-bold uppercase">{categoryTitle}</h2>
            <Button variant="ghost" size="sm" onClick={clear}>
              <X /> {onlyGenre ? "Tutti i generi" : "Chiudi"}
            </Button>
          </div>
          {shown.length ? (
            <>
              <button
                type="button"
                className="radio-card"
                onClick={() =>
                  player.playTracks(shown, Math.floor(Math.random() * shown.length), {
                    shuffle: true,
                  })
                }
              >
                <span className="radio-card-icon">
                  <Radio aria-hidden />
                </span>
                <span className="min-w-0 text-left">
                  <span className="block truncate text-lg font-semibold">Modalità Radio</span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {countLabel(shown.length)} in ordine casuale
                  </span>
                </span>
                <Play aria-hidden className="size-5 fill-current text-primary" />
              </button>
              <ul className="artist-tiles">
                {artists.map((artist) => (
                  <li key={artist.name}>
                    <Link
                      to="/artists/$artist"
                      params={{ artist: artist.name }}
                      className="artist-tile"
                    >
                      <Cover
                        coverId={images[artistKey(artist.name)] ?? artist.coverId}
                        seed={artist.name}
                        className="artist-tile-art"
                      />
                      <span className="artist-tile-name">{artist.name}</span>
                    </Link>
                  </li>
                ))}
              </ul>
              {onlyGenre ? (
                <Link
                  to="/local"
                  search={{ genre }}
                  className="mt-6 inline-flex text-sm font-medium text-primary hover:underline"
                >
                  Vedi tutti i brani di questo genere
                </Link>
              ) : (
                <section aria-label="Brani della categoria" className="mt-7">
                  <h3 className="mb-3 text-lg font-semibold">
                    Brani{" "}
                    <span className="text-sm font-normal text-muted-foreground">
                      ({shown.length})
                    </span>
                  </h3>
                  <TrackList tracks={shown} />
                </section>
              )}
            </>
          ) : (
            <EmptyState
              icon={<SearchX />}
              title="Nessun brano"
              text="Non ci sono brani così nella tua libreria: togli un filtro."
            />
          )}
        </section>
      ) : typed ? (
        <section aria-label="Risultati della ricerca" className="mt-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-xl font-bold">
              Risultati <span className="text-sm font-normal text-muted-foreground">({total})</span>
            </h2>
            <Button variant="ghost" size="sm" onClick={clear}>
              <X /> Cancella filtri
            </Button>
          </div>
          {total === 0 && (
            <EmptyState
              icon={<SearchX />}
              title="Nessun risultato"
              text="Non c'è nulla di corrispondente nella tua libreria. Prova un'altra parola o togli un filtro."
            />
          )}
          {found.artists.length > 0 && (
            <section aria-label="Artisti trovati" className="mb-6">
              <h3 className="mb-3 text-lg font-semibold">Artisti</h3>
              <ul className="-mx-4 flex gap-3 overflow-x-auto px-4 pb-1">
                {found.artists.slice(0, 20).map((artist) => (
                  <li key={artist.name} className="w-24 shrink-0">
                    <Link
                      to="/artists/$artist"
                      params={{ artist: artist.name }}
                      className="block rounded-xl text-center focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <Cover
                        coverId={images[artistKey(artist.name)] ?? artist.coverId}
                        seed={artist.name}
                        className="w-full rounded-full"
                      />
                      <span className="mt-2 block truncate text-sm font-medium">{artist.name}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {found.albums.length > 0 && (
            <section aria-label="Album trovati" className="mb-6">
              <h3 className="mb-3 text-lg font-semibold">Album</h3>
              <ul className="album-tiles">
                {found.albums.slice(0, 20).map((album) => (
                  <li key={album.id}>
                    <Link to="/albums/$album" params={{ album: album.id }} className="album-tile">
                      <Cover
                        coverId={album.coverId}
                        seed={album.name}
                        className="w-full rounded-none"
                      />
                      <span className="album-tile-name">{album.name}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {shown.length > 0 && (
            <section aria-label="Brani trovati">
              <h3 className="mb-3 text-lg font-semibold">
                Brani{" "}
                <span className="text-sm font-normal text-muted-foreground">({shown.length})</span>
              </h3>
              <div className="mb-4">
                <PlayButtons tracks={shown} />
              </div>
              <TrackList tracks={shown} />
            </section>
          )}
        </section>
      ) : (
        <section className="mt-7" aria-label="Esplora i generi">
          <h2 className="mb-4 text-2xl font-bold">Esplora i generi</h2>
          {genres.length ? (
            <ul className="genre-grid">
              {genres.map((value) => {
                const genreTracks = tracks.filter((t) => matchesGenre(t, value));
                const cover = genreTracks.find((t) => t.cover_id)?.cover_id;
                return (
                  <li key={value}>
                    <Link
                      to="/search"
                      search={{ genre: value }}
                      aria-label={`Esplora ${value}`}
                      className="genre-tile"
                    >
                      <span className="genre-name">{value}</span>
                      <span className="genre-count">
                        {genreTracks.length} {genreTracks.length === 1 ? "brano" : "brani"}
                      </span>
                      {cover ? (
                        <Cover coverId={cover} seed={value} className="genre-art" />
                      ) : (
                        <Disc3 aria-hidden className="genre-symbol" />
                      )}
                    </Link>
                  </li>
                );
              })}
            </ul>
          ) : (
            <EmptyState
              icon={<Music2 />}
              title="I tuoi generi, tutti qui"
              text="Aggiungi brani in Locale: vedrai i generi letti dai file e quelli che assegni dalle informazioni dei brani."
              action={
                <Link
                  to="/local"
                  className="inline-flex rounded-full bg-primary px-5 py-3 text-sm font-semibold text-primary-foreground"
                >
                  Apri Locale
                </Link>
              }
            />
          )}
        </section>
      )}
    </Page>
  );
}
