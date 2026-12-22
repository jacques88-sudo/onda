import { albumOf, artistOf, UNKNOWN_ALBUM, UNKNOWN_ARTIST, type Track } from "@/lib/music";

/** A name without case, accents, punctuation and spaces: "AC/DC" and "ac dc" give the same key. */
export function looseKey(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLocaleLowerCase("it")
    .replace(/[^\p{L}\p{N}]+/gu, "");
}

export interface NameVariant {
  name: string;
  tracks: Track[];
}

/** The same album or artist written in slightly different ways. */
export interface SplitName {
  key: string;
  /** Most used spelling first. */
  variants: NameVariant[];
}

function splitNames(
  tracks: readonly Track[],
  nameOf: (t: Track) => string,
  unknown: string,
): SplitName[] {
  const groups = new Map<string, Map<string, Track[]>>();
  for (const track of tracks) {
    const name = nameOf(track);
    if (name === unknown) continue;
    const key = looseKey(name);
    if (!key) continue;
    const variants = groups.get(key) ?? new Map<string, Track[]>();
    variants.set(name, [...(variants.get(name) ?? []), track]);
    groups.set(key, variants);
  }
  return [...groups.entries()]
    .filter(([, variants]) => variants.size > 1)
    .map(([key, variants]) => ({
      key,
      variants: [...variants.entries()]
        .map(([name, list]) => ({ name, tracks: list }))
        .sort((a, b) => b.tracks.length - a.tracks.length || a.name.localeCompare(b.name, "it")),
    }))
    .sort((a, b) => a.key.localeCompare(b.key, "it"));
}

export const splitAlbums = (tracks: readonly Track[]) => splitNames(tracks, albumOf, UNKNOWN_ALBUM);
export const splitArtists = (tracks: readonly Track[]) =>
  splitNames(tracks, artistOf, UNKNOWN_ARTIST);

export const withoutYear = (tracks: readonly Track[]) => tracks.filter((t) => !t.year);
export const withoutGenre = (tracks: readonly Track[]) =>
  tracks.filter((t) => !(t.genres ?? []).some((genre) => genre.trim()));

/**
 * Tracks that may be the same song twice: same title and artist (small spelling
 * differences ignored) lasting the same time within three seconds, whatever the
 * album. The listener decides what to do with them.
 */
export function possibleDuplicates(tracks: readonly Track[]): Track[][] {
  const byName = new Map<string, Track[]>();
  for (const track of tracks) {
    const title = looseKey(track.title);
    if (!title) continue;
    const key = `${title}|${looseKey(track.artist)}`;
    byName.set(key, [...(byName.get(key) ?? []), track]);
  }
  const groups: Track[][] = [];
  for (const list of byName.values()) {
    if (list.length < 2) continue;
    const sorted = [...list].sort((a, b) => a.duration_seconds - b.duration_seconds);
    let group: Track[] = [];
    for (const track of sorted) {
      const last = group[group.length - 1];
      if (last && track.duration_seconds - last.duration_seconds > 3) {
        if (group.length > 1) groups.push(group);
        group = [];
      }
      group.push(track);
    }
    if (group.length > 1) groups.push(group);
  }
  return groups.sort((a, b) => (a[0]?.title ?? "").localeCompare(b[0]?.title ?? "", "it"));
}
