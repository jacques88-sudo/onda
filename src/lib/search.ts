import { looseKey } from "@/lib/cleanup";
import {
  albumOf,
  artistOf,
  groupAlbums,
  groupArtists,
  matchesGenre,
  type AlbumGroup,
  type ArtistGroup,
  type Track,
} from "@/lib/music";

export const LENGTHS = {
  short: "Meno di 3 min",
  medium: "Da 3 a 6 min",
  long: "Più di 6 min",
} as const;
export type LengthFilter = keyof typeof LENGTHS;
export const isLength = (value: unknown): value is LengthFilter =>
  typeof value === "string" && value in LENGTHS;

export interface SearchFilters {
  q?: string;
  genre?: string;
  /** First year of the decade, such as 1980. */
  decade?: number;
  year?: number;
  liked?: boolean;
  length?: LengthFilter;
}

export const decadeOf = (year: number | null): number | null =>
  year && year >= 1000 && year <= 2100 ? Math.floor(year / 10) * 10 : null;
export const decadeLabel = (decade: number) => `Anni ${decade}`;

/** Decades that have at least one track, oldest first. */
export function listDecades(tracks: readonly Track[]): number[] {
  const decades = new Set<number>();
  for (const track of tracks) {
    const decade = decadeOf(track.year);
    if (decade !== null) decades.add(decade);
  }
  return [...decades].sort((a, b) => a - b);
}

export interface YearGroup {
  year: number;
  count: number;
  seconds: number;
  coverId: string | null;
}

/** Years that have at least one track, the fullest year first. */
export function listYears(tracks: readonly Track[]): YearGroup[] {
  const years = new Map<number, YearGroup>();
  for (const track of tracks) {
    if (decadeOf(track.year) === null || track.year === null) continue;
    const group = years.get(track.year) ?? {
      year: track.year,
      count: 0,
      seconds: 0,
      coverId: null,
    };
    group.count += 1;
    group.seconds += track.duration_seconds;
    group.coverId ??= track.cover_id ?? null;
    years.set(track.year, group);
  }
  return [...years.values()].sort((a, b) => b.count - a.count || b.year - a.year);
}

export function fitsLength(seconds: number, length: LengthFilter): boolean {
  if (length === "short") return seconds < 180;
  if (length === "long") return seconds > 360;
  return seconds >= 180 && seconds <= 360;
}

const words = (q: string) => q.split(/\s+/).map(looseKey).filter(Boolean);
const hasWords = (text: string, needles: string[]) => {
  const key = looseKey(text);
  return needles.every((needle) => key.includes(needle));
};

export interface SearchResults {
  tracks: Track[];
  albums: AlbumGroup[];
  artists: ArtistGroup[];
}

/**
 * One search over tracks, albums and artists. The words can be in any order
 * and ignore case and accents; the other filters narrow all three lists.
 */
export function searchLibrary(tracks: readonly Track[], filters: SearchFilters): SearchResults {
  const base = tracks.filter(
    (t) =>
      matchesGenre(t, filters.genre ?? "") &&
      (filters.decade === undefined || decadeOf(t.year) === filters.decade) &&
      (filters.year === undefined || t.year === filters.year) &&
      (!filters.liked || t.liked) &&
      (!filters.length || fitsLength(t.duration_seconds, filters.length)),
  );
  const needles = words(filters.q ?? "");
  if (needles.length === 0) return { tracks: base, albums: [], artists: [] };
  return {
    tracks: base.filter((t) => hasWords(`${t.title} ${artistOf(t)} ${albumOf(t)}`, needles)),
    albums: groupAlbums(base).filter((album) => hasWords(`${album.name} ${album.artist}`, needles)),
    artists: groupArtists(base).filter((artist) => hasWords(artist.name, needles)),
  };
}
