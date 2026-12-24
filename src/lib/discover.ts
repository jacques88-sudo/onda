import { deezer } from "@/lib/catalogue";
import { norm, rows, str } from "@/lib/lookup";
import { matchesGenre, type Track } from "@/lib/music";

/**
 * "Scopri": every week a new list of songs the listener does not have, chosen from
 * artists close to the ones in the library. Only artist names are looked up online;
 * the list of tracks never leaves the device.
 */
/** Where a song kept by the listener was met. */
export type WantedSource = "shazam" | "spotify" | "list";

export interface Suggestion {
  /** Deezer id of the song; below zero while the catalogue has not recognised it. */
  id: number;
  title: string;
  artist: string;
  album: string;
  cover: string;
  seconds: number;
  /** Artist of the library this song comes from. */
  because: string;
  /** False when it is another song by an artist already in the library. */
  fresh: boolean;
  /** Missing for the songs that come from "Scopri". */
  from?: WantedSource;
  /** True once it has been searched in the catalogue. */
  looked?: boolean;
}

export interface DiscoverState {
  /** Monday of the week the list was made for. */
  week: string;
  songs: Suggestion[];
  /** Songs to look for, kept by the listener. */
  saved: Suggestion[];
  /** Songs already shown or refused, so they never come back. */
  proposed: string[];
  /** Artists the latest lists started from: others get their turn first. */
  recentSeeds: string[];
  /** Week of the latest list that came ready made: see weekly.ts. */
  received?: string;
}

export const EMPTY_DISCOVER: DiscoverState = {
  week: "",
  songs: [],
  saved: [],
  proposed: [],
  recentSeeds: [],
};

export const LIST_SIZE = 30;
/** How many of them are unheard songs by artists already in the library. */
const FAMILIAR = 5;
const HISTORY = 3000;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const strings = (value: unknown) =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];

const SOURCES = new Set<string>(["shazam", "spotify", "list"] satisfies WantedSource[]);

function readSuggestions(value: unknown): Suggestion[] {
  if (!Array.isArray(value)) return [];
  return (value as unknown[]).flatMap((v): Suggestion[] => {
    if (!isRecord(v) || typeof v["id"] !== "number" || !str(v["title"])) return [];
    return [
      {
        id: v["id"],
        title: str(v["title"]),
        artist: str(v["artist"]),
        album: str(v["album"]),
        cover: str(v["cover"]).startsWith("https://") ? str(v["cover"]) : "",
        seconds: typeof v["seconds"] === "number" ? v["seconds"] : 0,
        because: str(v["because"]),
        fresh: v["fresh"] !== false,
        ...(SOURCES.has(str(v["from"])) ? { from: str(v["from"]) as WantedSource } : {}),
        ...(v["looked"] === true ? { looked: true } : {}),
      },
    ];
  });
}

export function normalizeDiscover(value: unknown): DiscoverState {
  if (!isRecord(value)) return EMPTY_DISCOVER;
  return {
    week: str(value["week"]),
    songs: readSuggestions(value["songs"]),
    saved: readSuggestions(value["saved"]),
    proposed: strings(value["proposed"]),
    recentSeeds: strings(value["recentSeeds"]),
    ...(str(value["received"]) ? { received: str(value["received"]) } : {}),
  };
}

/** The Monday of a date, as 2026-12-21. */
export function weekOf(date: Date): string {
  const monday = new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate() - ((date.getDay() + 6) % 7),
  );
  const two = (n: number) => String(n).padStart(2, "0");
  return `${monday.getFullYear()}-${two(monday.getMonth() + 1)}-${two(monday.getDate())}`;
}

/** "Song - 2011 Remaster" and "Song (feat. X)" are the same song as "Song". */
export const songKey = (artist: string, title: string) =>
  `${norm(artist)}|${norm(title.replace(/\s[-–]\s.*$/, "").replace(/\s(feat\.?|ft\.?)\s.*$/i, ""))}`;

export const ownedKeys = (tracks: readonly Track[]) =>
  new Set(tracks.map((t) => songKey(t.artist, t.title)));

/** Seasonal and children's music would pull the whole list its way. */
const LEFT_OUT = ["Natale", "Disney", "Bambini"];
const NOT_ARTISTS = new Set(["", "various artists", "artisti vari", "artista sconosciuto", "vari"]);
export const OTHER_VERSION =
  /karaoke|tribute|made famous|instrumental|strumentale|sped up|slowed|\blive\b|remix/i;

/**
 * Artists to start from, in random order. An artist with many tracks comes up more
 * often, but less than in proportion, so a big discography does not take over.
 */
export function pickSeeds(
  tracks: readonly Track[],
  recent: readonly string[],
  random: () => number = Math.random,
): string[] {
  const counts = new Map<string, { name: string; count: number }>();
  for (const track of tracks) {
    if (LEFT_OUT.some((genre) => matchesGenre(track, genre))) continue;
    const key = norm(track.artist);
    if (NOT_ARTISTS.has(key)) continue;
    const entry = counts.get(key) ?? { name: track.artist.trim(), count: 0 };
    entry.count++;
    counts.set(key, entry);
  }
  const late = new Set(recent);
  return [...counts.entries()]
    .map(([key, { name, count }]) => ({
      name,
      late: late.has(key),
      draw: Math.pow(random(), 1 / Math.sqrt(count)),
    }))
    .sort((a, b) => Number(a.late) - Number(b.late) || b.draw - a.draw)
    .map((seed) => seed.name);
}

const shuffled = <T>(list: readonly T[], random: () => number): T[] =>
  list
    .map((item) => ({ item, at: random() }))
    .sort((a, b) => a.at - b.at)
    .map(({ item }) => item);

export class DiscoverError extends Error {}

/** Makes the list of the week. Takes about a minute, because the catalogue is asked gently. */
export async function makeDiscover(
  tracks: readonly Track[],
  previous: DiscoverState,
  week: string,
  onProgress: (found: number) => void = () => undefined,
  ask: (path: string) => Promise<unknown> = deezer,
  random: () => number = Math.random,
): Promise<DiscoverState> {
  const seeds = pickSeeds(tracks, previous.recentSeeds, random);
  if (seeds.length === 0) throw new DiscoverError("no artists");
  const libraryArtists = new Set(tracks.map((t) => norm(t.artist)));
  const taken = new Set([
    ...ownedKeys(tracks),
    ...previous.proposed,
    ...previous.saved.map((s) => songKey(s.artist, s.title)),
  ]);
  const usedArtists = new Set<string>();
  const songs: Suggestion[] = [];
  const used: string[] = [];
  let failures = 0;

  const idOf = async (name: string): Promise<number | null> => {
    const found = rows(
      await ask(`search/artist?limit=5&q=${encodeURIComponent(name)}`),
      "data",
    ).find((r) => norm(str(r["name"])) === norm(name));
    return typeof found?.["id"] === "number" ? found["id"] : null;
  };

  /** One song among the best known of an artist that is not in the library nor already proposed. */
  const songOf = async (
    artistId: number,
    because: string,
    fresh: boolean,
  ): Promise<Suggestion | null> => {
    const top = rows(await ask(`artist/${artistId}/top?limit=${fresh ? 10 : 50}`), "data").filter(
      (r) => {
        const artist = isRecord(r["artist"]) ? r["artist"] : {};
        return (
          artist["id"] === artistId &&
          typeof r["id"] === "number" &&
          !OTHER_VERSION.test(str(r["title"])) &&
          !taken.has(songKey(str(artist["name"]), str(r["title"])))
        );
      },
    );
    const song = shuffled(top.slice(0, 5), random)[0];
    if (!song) return null;
    const artist = str((song["artist"] as Record<string, unknown>)["name"]);
    const album = isRecord(song["album"]) ? song["album"] : {};
    taken.add(songKey(artist, str(song["title"])));
    return {
      id: song["id"] as number,
      title: str(song["title"]),
      artist,
      album: str(album["title"]),
      cover: str(album["cover_medium"]),
      seconds: typeof song["duration"] === "number" ? song["duration"] : 0,
      because,
      fresh,
    };
  };

  for (const seed of seeds) {
    if (songs.length >= LIST_SIZE) break;
    if (failures >= 5) break;
    try {
      const id = await idOf(seed);
      if (id === null) continue;
      const familiar = songs.filter((s) => !s.fresh).length;
      // One in six comes from an artist already in the library.
      const wantFamiliar = familiar < FAMILIAR && familiar < Math.floor((songs.length + 1) / 6);
      let song: Suggestion | null = null;
      if (wantFamiliar) song = await songOf(id, seed, false);
      else {
        const close = rows(await ask(`artist/${id}/related?limit=20`), "data").filter((r) => {
          const key = norm(str(r["name"]));
          return key && !libraryArtists.has(key) && !usedArtists.has(key);
        });
        for (const artist of shuffled(close.slice(0, 10), random).slice(0, 2)) {
          usedArtists.add(norm(str(artist["name"])));
          song = await songOf(Number(artist["id"]), seed, true);
          if (song) break;
        }
      }
      failures = 0;
      used.push(norm(seed));
      if (song) {
        songs.push(song);
        onProgress(songs.length);
      }
    } catch {
      failures++;
    }
  }
  if (songs.length === 0 || (failures >= 5 && songs.length < LIST_SIZE / 2)) {
    throw new DiscoverError("catalogue unavailable");
  }

  return {
    ...previous,
    week,
    songs: shuffled(songs, random),
    proposed: [...previous.proposed, ...songs.map((s) => songKey(s.artist, s.title))].slice(
      -HISTORY,
    ),
    // The latest 120 rest for about a month; they only go last, so nobody is ever left out.
    recentSeeds: [...previous.recentSeeds, ...used].slice(-120),
  };
}

/** A 30 second taste of a song. The link lasts only a while, so it is asked for each time. */
export async function previewUrl(id: number): Promise<string | null> {
  const song = await deezer(`track/${id}`);
  const url = isRecord(song) ? str(song["preview"]) : "";
  return url.startsWith("https://") ? url : null;
}
