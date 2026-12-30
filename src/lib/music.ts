import { queryOptions } from "@tanstack/react-query";

import {
  listArtistInfo,
  listCoverUrls,
  listHistory,
  listPlaylists,
  listPlays,
  listTracks,
  type Playlist,
  type PlayStat,
  type Track,
} from "@/lib/db";

export type { Playlist, PlayStat, Track };

const plain = (value: string) => value.trim().toLocaleLowerCase("it").replace(/\s+/g, " ");

export const UNKNOWN_ALBUM = "Album sconosciuto";
export const UNKNOWN_ARTIST = "Artista sconosciuto";

export const albumOf = (t: Track) => t.album.trim() || UNKNOWN_ALBUM;
export const artistOf = (t: Track) => t.artist.trim() || UNKNOWN_ARTIST;

/**
 * Tells apart albums that share a name, such as "Canzoni" by Mietta and by Lucio Dalla.
 * Disney films are one album each although every song has its own singers.
 */
export const albumIdOf = (t: Track) =>
  (t.genres ?? []).some((genre) => plain(genre) === "disney")
    ? albumOf(t)
    : `${albumOf(t)}|${plain(artistOf(t))}`;
/** The album name inside an id made by albumIdOf. */
export const albumNameOf = (id: string) =>
  id.includes("|") ? id.slice(0, id.lastIndexOf("|")) : id;

// The library lives on the device, so it never goes stale by itself.
const local = { staleTime: Infinity, gcTime: Infinity, networkMode: "always" } as const;

export const tracksQueryOptions = queryOptions({
  queryKey: ["tracks"],
  queryFn: listTracks,
  ...local,
});
export const playlistsQueryOptions = queryOptions({
  queryKey: ["playlists"],
  queryFn: listPlaylists,
  ...local,
});
export const coversQueryOptions = queryOptions({
  queryKey: ["covers"],
  queryFn: listCoverUrls,
  ...local,
});
export const artistInfoQueryOptions = queryOptions({
  queryKey: ["artist-info"],
  queryFn: listArtistInfo,
  ...local,
});

export const playsQueryOptions = queryOptions({
  queryKey: ["plays"],
  queryFn: listPlays,
  ...local,
});

export const historyQueryOptions = queryOptions({
  queryKey: ["history"],
  queryFn: listHistory,
  ...local,
});

export interface AlbumGroup {
  id: string;
  name: string;
  artist: string;
  coverId: string | null;
  year: number | null;
  tracks: Track[];
}

export interface ArtistGroup {
  name: string;
  coverId: string | null;
  tracks: Track[];
}

const collator = new Intl.Collator("it", { sensitivity: "base", numeric: true });
export const compareText = (a: string, b: string) => collator.compare(a, b);

/** "The Beatles" stands under B, the way record shops do it. */
const shelfName = (name: string) => name.trim().replace(/^the\s+(?=\S)/i, "");
export const LETTERS = [..."0ABCDEFGHIJKLMNOPQRSTUVWXYZ#"] as const;
/** The letter a name is found under: "0" for every number, "#" for symbols. */
export function letterOf(name: string): string {
  const first = shelfName(name).normalize("NFD").charAt(0).toUpperCase();
  if (/\d/.test(first)) return "0";
  return /[A-Z]/.test(first) ? first : "#";
}
export const compareShelf = (a: string, b: string) => compareText(shelfName(a), shelfName(b));

/**
 * The number of a song on its record: the one the listener wrote, then that of the catalogue,
 * then that of the file. None at all when nobody knows it: a made up one would look true.
 */
export function placeOnRecord(t: Track): { no: number | null; disc: number } {
  if (!t.edited?.includes("track_no") && t.listed?.no)
    return { no: t.listed.no, disc: t.listed.disc };
  return { no: t.track_no || null, disc: 1 };
}
const byPlace = (a: Track, b: Track) => {
  const x = placeOnRecord(a);
  const y = placeOnRecord(b);
  if (x.no === null || y.no === null) return Number(x.no === null) - Number(y.no === null);
  return x.disc - y.disc || x.no - y.no;
};

export function sortAlbumTracks(tracks: Track[]): Track[] {
  return [...tracks].sort((a, b) => byPlace(a, b) || compareText(a.title, b.title));
}

function groupBy(tracks: Track[], keyOf: (t: Track) => string): Map<string, Track[]> {
  const map = new Map<string, Track[]>();
  for (const t of tracks) {
    const key = keyOf(t);
    const list = map.get(key);
    if (list) list.push(t);
    else map.set(key, [t]);
  }
  return map;
}

export function groupAlbums(tracks: Track[]): AlbumGroup[] {
  return [...groupBy(tracks, albumIdOf).entries()]
    .map(([id, list]) => {
      const artists = [...new Map(list.map((t) => [plain(artistOf(t)), artistOf(t)])).values()];
      return {
        id,
        name: list[0] ? albumOf(list[0]) : UNKNOWN_ALBUM,
        artist: artists.length > 1 ? "Artisti vari" : (artists[0] ?? UNKNOWN_ARTIST),
        coverId: list.find((t) => t.cover_id)?.cover_id ?? null,
        year: list.find((t) => t.year)?.year ?? null,
        tracks: sortAlbumTracks(list),
      };
    })
    .sort((a, b) => compareText(a.name, b.name) || compareText(a.artist, b.artist));
}

export function groupArtists(tracks: Track[]): ArtistGroup[] {
  return [...groupBy(tracks, artistOf).entries()]
    .map(([name, list]) => ({
      name,
      coverId: list.find((t) => t.cover_id)?.cover_id ?? null,
      tracks: [...list].sort(
        (a, b) =>
          compareText(albumOf(a), albumOf(b)) || byPlace(a, b) || compareText(a.title, b.title),
      ),
    }))
    .sort((a, b) => compareText(a.name, b.name));
}

/** How long some songs last together, to the second when they are few: empty when nobody knows. */
export function totalDurationLabel(tracks: readonly Track[]): string {
  const seconds = Math.round(tracks.reduce((sum, t) => sum + (t.duration_seconds || 0), 0));
  if (seconds <= 0) return "";
  if (seconds < 600) {
    const [minutes, rest] = [Math.floor(seconds / 60), seconds % 60];
    return [minutes && `${minutes} min`, rest && `${rest} s`].filter(Boolean).join(" ");
  }
  const minutes = Math.round(seconds / 60);
  const [hours, rest] = [Math.floor(minutes / 60), minutes % 60];
  return [hours && `${hours} h`, rest && `${rest} min`].filter(Boolean).join(" ");
}

/** How many songs, and how long they last. */
export const factsLabel = (tracks: readonly Track[]): string =>
  [countLabel(tracks.length), totalDurationLabel(tracks)].filter(Boolean).join(" · ");

export function countLabel(n: number): string {
  return n === 1 ? "1 brano" : `${n} brani`;
}

export function sizeLabel(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  return mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${Math.round(mb)} MB`;
}

export const UNKNOWN_GENRE = "Genere non indicato";
/** Semicolons separate genres without splitting names such as R&B or Pop/Rock. */
export function parseGenreInput(value: string): string[] {
  const unique = new Map<string, string>();
  for (const part of value.split(";")) {
    const genre = part.trim().slice(0, 300);
    const key = genre.toLocaleLowerCase("it");
    if (genre && !unique.has(key)) unique.set(key, genre);
  }
  return [...unique.values()];
}
export function genresOf(track: Track): string[] {
  const genres = (track.genres ?? []).map((genre) => genre.trim()).filter(Boolean);
  return genres.length ? genres : [UNKNOWN_GENRE];
}
/** The first folder, such as "Italiani" or "Stranieri": it says how the listener divides music. */
export function shelfOf(track: Track): string {
  // What comes from the Mac has the same folders, inside one of its own.
  const parts = track.path?.replace(/^Onda\//, "").split("/") ?? [];
  return parts.length > 2 ? (parts[0] ?? "") : "";
}
export function listGenres(tracks: Track[]): string[] {
  const unique = new Map<string, string>();
  for (const track of tracks) {
    for (const genre of genresOf(track)) {
      const key = genre.toLocaleLowerCase("it");
      if (!unique.has(key)) unique.set(key, genre);
    }
  }
  return [...unique.values()].sort(compareText);
}
export function matchesGenre(track: Track, genre: string): boolean {
  return (
    !genre ||
    genresOf(track).some((value) => value.toLocaleLowerCase("it") === genre.toLocaleLowerCase("it"))
  );
}

/* ---------- same recording twice ---------- */

export type TrackIdentity = Pick<
  Track,
  "title" | "artist" | "album" | "duration_seconds" | "size_bytes"
>;

const nameKey = (t: TrackIdentity) => `${plain(t.title)}|${plain(t.artist)}|${plain(t.album)}`;

/**
 * Finds a track that is the same recording as a candidate: the very same file
 * (same size and length), or the same title, artist and album lasting the same
 * time within two seconds.
 */
export function duplicateIndex<T extends TrackIdentity>(tracks: readonly T[]) {
  const bySize = new Map<number, T[]>();
  const byName = new Map<string, T[]>();
  const add = (track: T) => {
    bySize.set(track.size_bytes, [...(bySize.get(track.size_bytes) ?? []), track]);
    const key = nameKey(track);
    byName.set(key, [...(byName.get(key) ?? []), track]);
  };
  tracks.forEach(add);
  const find = (candidate: TrackIdentity): T | undefined => {
    const near = (limit: number) => (t: T) =>
      Math.abs(t.duration_seconds - candidate.duration_seconds) <= limit;
    return (
      bySize.get(candidate.size_bytes)?.find(near(1)) ??
      byName.get(nameKey(candidate))?.find(near(2))
    );
  };
  return { add, find };
}

/* ---------- automatic playlists ---------- */

export const AUTO_PLAYLISTS = {
  recent: { name: "Ascoltati di recente", text: "Gli ultimi brani che hai ascoltato" },
  top: { name: "I più ascoltati", text: "I brani che ascolti più spesso" },
  added: { name: "Aggiunti di recente", text: "Gli ultimi brani aggiunti alla libreria" },
  never: { name: "Mai ascoltati", text: "Brani che non hai ancora ascoltato" },
} as const;
export type AutoPlaylistKind = keyof typeof AUTO_PLAYLISTS;
export const isAutoPlaylist = (value: string): value is AutoPlaylistKind => value in AUTO_PLAYLISTS;

export function autoPlaylistTracks(
  kind: AutoPlaylistKind,
  tracks: readonly Track[],
  plays: readonly PlayStat[],
  limit = 50,
): Track[] {
  const stats = new Map(plays.map((p) => [p.id, p]));
  const played = tracks.filter((t) => (stats.get(t.id)?.count ?? 0) > 0);
  const last = (t: Track) => stats.get(t.id)?.last_played ?? 0;
  const count = (t: Track) => stats.get(t.id)?.count ?? 0;
  if (kind === "recent") return played.sort((a, b) => last(b) - last(a)).slice(0, limit);
  if (kind === "top") {
    return played.sort((a, b) => count(b) - count(a) || last(b) - last(a)).slice(0, limit);
  }
  if (kind === "added") {
    return [...tracks].sort((a, b) => b.created_at - a.created_at).slice(0, limit);
  }
  return tracks.filter((t) => count(t) === 0);
}
