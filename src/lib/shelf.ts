import { looseKey } from "@/lib/cleanup";
import {
  albumIdOf,
  artistOf,
  countLabel,
  groupAlbums,
  groupArtists,
  listGenres,
} from "@/lib/music";
import type { AlbumGroup, ArtistGroup, Track } from "@/lib/music";
import {
  decadeLabel,
  isLength,
  LENGTHS,
  searchLibrary,
  type LengthFilter,
  type SearchFilters,
  type SearchResults,
} from "@/lib/search";

/** One record on the shelf: an album, an artist with everything they have, or a song. */
export interface Disc {
  kind: "album" | "artist" | "track";
  id: string;
  name: string;
  detail: string;
  coverId: string | null;
  count: number;
}

export const albumDisc = (album: AlbumGroup): Disc => ({
  kind: "album",
  id: album.id,
  name: album.name,
  detail: album.artist,
  coverId: album.coverId,
  count: album.tracks.length,
});
export const artistDisc = (artist: ArtistGroup, photo?: string | null): Disc => ({
  kind: "artist",
  id: artist.name,
  name: artist.name,
  detail: countLabel(artist.tracks.length),
  coverId: photo ?? artist.coverId,
  count: artist.tracks.length,
});
export const trackDisc = (track: Track): Disc => ({
  kind: "track",
  id: track.id,
  name: track.title,
  detail: artistOf(track),
  coverId: track.cover_id ?? null,
  count: 1,
});

export const FOLDERS = { artists: "Artisti", albums: "Album", tracks: "Brani" } as const;
export type Folder = keyof typeof FOLDERS;

export const BROWSE = {
  menu: "Filtri",
  genre: "Generi",
  year: "Anni",
  length: "Durata",
} as const;
export type Browse = keyof typeof BROWSE;

const isKey = <T extends object>(value: unknown, of: T): value is keyof T =>
  typeof value === "string" && Object.hasOwn(of, value);

export interface ShelfSearch {
  /** The record turned to show its cover. */
  disc?: string;
  q?: string;
  genre?: string;
  decade?: number;
  year?: number;
  liked?: boolean;
  length?: LengthFilter;
  /** The filter list on screen: the menu of filters, or the values of one. */
  browse?: Browse;
  /** The folder opened as a page. */
  folder?: Folder;
}

/** Reads the address of the shelf, leaving out whatever is empty or not valid. */
export function parseShelfSearch(search: Record<string, unknown>): ShelfSearch {
  const { disc, q, genre, length, browse, folder } = search;
  const decade = Number(search["decade"]);
  const year = Number(search["year"]);
  const isYear = (value: number) => Number.isInteger(value) && value >= 1000 && value <= 2100;
  return {
    ...(typeof disc === "string" && disc ? { disc } : {}),
    // An all-digit word, such as 1984, is read back from the address as a number.
    ...((typeof q === "string" && q) || typeof q === "number"
      ? { q: String(q).slice(0, 100) }
      : {}),
    ...(typeof genre === "string" && genre ? { genre: genre.slice(0, 300) } : {}),
    ...(isYear(decade) ? { decade } : {}),
    ...(isYear(year) ? { year } : {}),
    ...(search["liked"] === true || search["liked"] === "true" ? { liked: true } : {}),
    ...(isLength(length) ? { length } : {}),
    ...(isKey(browse, BROWSE) ? { browse } : {}),
    ...(isKey(folder, FOLDERS) ? { folder } : {}),
  };
}

export interface Found extends SearchResults {
  /** The genre that was typed as a word. */
  genre: string | null;
  /** Whether it shows as one folder a shelf, or as single records. */
  folders: boolean;
  /** For a typed genre: what has that word in its own name, such as "Rock DJ". */
  named: SearchResults;
}

const NOTHING: SearchResults = { artists: [], albums: [], tracks: [] };

/** What the words and the filters find, or null when there are none. */
export function searchShelf(tracks: readonly Track[], filters: SearchFilters): Found | null {
  const q = filters.q?.trim() ?? "";
  const { q: _, ...rest } = filters;
  const filtered = Object.values(rest).some((value) => value !== undefined && value !== "");
  if (!q && !filtered) return null;

  const genre =
    q && !filters.genre
      ? (listGenres([...tracks]).find((name) => looseKey(name) === looseKey(q)) ?? null)
      : null;
  if (q && genre === null)
    return { ...searchLibrary(tracks, filters), genre, folders: false, named: NOTHING };

  const all = searchLibrary(tracks, { ...rest, ...(genre ? { genre } : {}) }).tracks;
  let named = NOTHING;
  if (genre) {
    const hits = searchLibrary(tracks, filters);
    const songs = hits.tracks.filter((track) => looseKey(track.title).includes(looseKey(q)));
    // A single often shares its name with its song: once is enough.
    const singles = new Set(songs.map(albumIdOf));
    named = {
      artists: hits.artists,
      albums: hits.albums.filter(
        (album) => !singles.has(album.id) && looseKey(album.name).includes(looseKey(q)),
      ),
      tracks: songs,
    };
  }
  return {
    tracks: all,
    albums: groupAlbums(all),
    artists: groupArtists(all),
    genre,
    folders: true,
    named,
  };
}

/** The filters in use, each with what takes it away. */
export function activeFilters({ genre, decade, year, length, liked }: ShelfSearch) {
  const list: { key: keyof ShelfSearch; label: string }[] = [];
  if (genre) list.push({ key: "genre", label: genre });
  if (decade !== undefined) list.push({ key: "decade", label: decadeLabel(decade) });
  if (year !== undefined) list.push({ key: "year", label: String(year) });
  if (length) list.push({ key: "length", label: LENGTHS[length] });
  if (liked) list.push({ key: "liked", label: "Preferiti" });
  return list;
}

/** The id of a shelf in the page, to jump to it. */
export const sectionId = (letter: string) => `scaffale-${letter === "#" ? "simboli" : letter}`;
