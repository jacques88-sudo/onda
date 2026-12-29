import { looseKey } from "@/lib/cleanup";
import {
  albumIdOf,
  artistOf,
  compareShelf,
  factsLabel,
  groupAlbums,
  groupArtists,
  letterOf,
  LETTERS,
  listGenres,
  matchesGenre,
} from "@/lib/music";
import type { AlbumGroup, ArtistGroup, Track } from "@/lib/music";
import {
  decadeLabel,
  fitsLength,
  isLength,
  LENGTHS,
  listYears,
  searchLibrary,
  type LengthFilter,
  type SearchFilters,
  type SearchResults,
} from "@/lib/search";

const isKey = <T extends object>(value: unknown, of: T): value is keyof T =>
  typeof value === "string" && Object.hasOwn(of, value);

/** One record on the shelf: an album, an artist with everything they have, a song, or a filter. */
export interface Disc {
  kind: "album" | "artist" | "track" | "filter";
  id: string;
  name: string;
  detail: string;
  coverId: string | null;
  count: number;
  /** The song itself, on the records that are one. */
  track?: Track;
  /** Of an album: how many songs and how long they last. */
  facts?: string;
  /** What a filter finds. */
  tracks?: Track[];
}

/** A record seen from its side: an album, everything of an artist, or a song. */
export interface Standing {
  /** Tells it apart from all the others on screen. */
  key: string;
  kind: "album" | "artist" | "track" | "filter";
  /** Of the album; the one the song is on, for a song. */
  album: string | null;
  name: string;
  artist: string;
  coverId: string | null;
  year: number | null;
  /** What it plays, from the song at `from` on. */
  tracks: Track[];
  from: number;
}

export const standingAlbum = (album: AlbumGroup, key = album.id): Standing => ({
  key,
  kind: "album",
  album: album.id,
  name: album.name,
  artist: album.artist,
  coverId: album.coverId,
  year: album.year,
  tracks: album.tracks,
  from: 0,
});
export const standingArtist = (artist: ArtistGroup, photo?: string | null): Standing => ({
  key: `artist:${artist.name}`,
  kind: "artist",
  album: null,
  name: factsLabel(artist.tracks),
  artist: artist.name,
  coverId: photo ?? artist.coverId,
  year: null,
  tracks: artist.tracks,
  from: 0,
});
/** A song goes on with those found after it. */
export const standingTrack = (track: Track, from: number, found: Track[]): Standing => ({
  key: `track:${track.id}`,
  kind: "track",
  album: albumIdOf(track),
  name: track.title,
  artist: artistOf(track),
  coverId: track.cover_id ?? null,
  year: track.year ?? null,
  tracks: found,
  from,
});

/** A genre, a year or a length, with all it finds. */
export const standingFilter = ({ id, name, detail, coverId, tracks = [] }: Disc): Standing => ({
  key: id,
  kind: "filter",
  album: null,
  name: detail,
  artist: name,
  coverId,
  year: null,
  tracks,
  from: 0,
});

/** The two halves of a library divided by where its music comes from. */
export const SIDES = { italian: "Italiani", foreign: "Stranieri" } as const;
export type Side = keyof typeof SIDES;
export const isSide = (value: unknown): value is Side => isKey(value, SIDES);

/** The half a song is filed in, by the name of one of its folders. */
function filedIn(track: Track): Side | null {
  const folders = (track.path?.toLocaleLowerCase("it").split("/") ?? []).slice(0, -1);
  if (folders.includes("italiani")) return "italian";
  return folders.includes("stranieri") ? "foreign" : null;
}

/** Whether an artist's songs are kept with the Italian ones. */
export const isFiledItalian = (tracks: readonly Track[]) =>
  tracks.some((track) => filedIn(track) === "italian");

/**
 * The songs of each half, or null when the library is not divided this way. Those kept elsewhere,
 * such as the Christmas ones, go with the others of their artist; with none, they are in neither.
 */
export function splitSides(tracks: readonly Track[]): Record<Side, Track[]> | null {
  const artists = new Map<string, Side>();
  for (const track of tracks) {
    const side = filedIn(track);
    if (side) artists.set(artistOf(track), side);
  }
  const sides: Record<Side, Track[]> = { italian: [], foreign: [] };
  for (const track of tracks) {
    const side = filedIn(track) ?? artists.get(artistOf(track));
    if (side) sides[side].push(track);
  }
  return sides.italian.length > 0 && sides.foreign.length > 0 ? sides : null;
}

/** What stands on each letter, in order. */
export function byLetter<T>(all: readonly T[], nameOf: (one: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const one of all) {
    const letter = letterOf(nameOf(one));
    const group = groups.get(letter);
    if (group) group.push(one);
    else groups.set(letter, [one]);
  }
  for (const list of groups.values()) list.sort((a, b) => compareShelf(nameOf(a), nameOf(b)));
  return groups;
}
/** Artists stand by their name, the others by their title. */
export const standingByLetter = (records: readonly Standing[]) =>
  byLetter(records, ({ kind, artist, name }) => (kind === "artist" ? artist : name));

/** A shelf of records seen from their side. */
export interface SpineShelfOf {
  id: string;
  title: string;
  records: Standing[];
  /** Opens everything on the shelf as a page. */
  onAll?: () => void;
}

/** One shelf a letter. */
export const letterRows = (letters: ReadonlyMap<string, Standing[]>): SpineShelfOf[] =>
  LETTERS.map((letter) => ({
    id: letter,
    title: letter === "0" ? "0-9" : letter,
    records: letters.get(letter) ?? [],
  }));

/** The record a shelf shows in front at first: one with a couple of others on both sides. */
export const startAt = (total: number) => Math.max(0, Math.min(2, Math.floor((total - 1) / 2)));

export const albumDisc = (album: AlbumGroup): Disc => ({
  kind: "album",
  id: album.id,
  name: album.name,
  detail: album.artist,
  coverId: album.coverId,
  count: album.tracks.length,
  facts: factsLabel(album.tracks),
});
export const artistDisc = (artist: ArtistGroup, photo?: string | null): Disc => ({
  kind: "artist",
  id: artist.name,
  name: artist.name,
  detail: factsLabel(artist.tracks),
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
  track,
});

const filterDisc = (id: string, name: string, tracks: Track[]): Disc => ({
  kind: "filter",
  id,
  name,
  detail: factsLabel(tracks),
  coverId: tracks.find((track) => track.cover_id)?.cover_id ?? null,
  count: tracks.length,
  tracks,
});

/** How many genres stand together before a new shelf starts. */
const GENRES_A_SHELF = 10;

export interface FilterShelf {
  id: string;
  title: string;
  discs: Disc[];
}

/** The values of a filter on their shelves: genres by letter, years by decade. */
export function filterShelves(tracks: Track[], browse: "genre" | "year" | "length"): FilterShelf[] {
  if (browse === "length") {
    const discs = (Object.keys(LENGTHS) as LengthFilter[]).map((length) =>
      filterDisc(
        length,
        LENGTHS[length],
        tracks.filter((track) => fitsLength(track.duration_seconds, length)),
      ),
    );
    return [{ id: "length", title: "Quanto dura", discs: discs.filter((disc) => disc.count > 0) }];
  }
  if (browse === "year") {
    const decades = new Map<number, Disc[]>();
    for (const { year } of listYears(tracks).sort((a, b) => a.year - b.year)) {
      const decade = Math.floor(year / 10) * 10;
      const ofYear = tracks.filter((track) => track.year === year);
      const disc = filterDisc(String(year), String(year), ofYear);
      decades.set(decade, [...(decades.get(decade) ?? []), disc]);
    }
    return [...decades]
      .reverse()
      .map(([decade, discs]) => ({ id: String(decade), title: decadeLabel(decade), discs }));
  }
  // A letter has only a genre or two: neighbouring letters share a shelf.
  const letters = new Map<string, Disc[]>();
  for (const genre of listGenres(tracks)) {
    const ofGenre = tracks.filter((track) => matchesGenre(track, genre));
    const letter = letterOf(genre);
    letters.set(letter, [...(letters.get(letter) ?? []), filterDisc(genre, genre, ofGenre)]);
  }
  const shelves: { from: string; to: string; discs: Disc[] }[] = [];
  for (const letter of LETTERS) {
    const discs = letters.get(letter);
    if (!discs) continue;
    const last = shelves.at(-1);
    if (last && last.discs.length + discs.length <= GENRES_A_SHELF) {
      last.to = letter;
      last.discs.push(...discs);
    } else shelves.push({ from: letter, to: letter, discs: [...discs] });
  }
  return shelves.map(({ from, to, discs }) => ({
    id: from,
    title: from === to ? from : `${from} - ${to}`,
    discs,
  }));
}

export const FOLDERS = { artists: "Artisti", albums: "Album", tracks: "Brani" } as const;
export type Folder = keyof typeof FOLDERS;

export const BROWSE = {
  menu: "Filtri",
  genre: "Generi",
  year: "Anni",
  length: "Durata",
} as const;
export type Browse = keyof typeof BROWSE;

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
