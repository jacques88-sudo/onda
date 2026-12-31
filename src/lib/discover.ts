import { deezer } from "@/lib/catalogue";
import { artistIdOf, norm, rows, str } from "@/lib/lookup";
import { genresOf, matchesGenre, shelfOf, UNKNOWN_GENRE, type Track } from "@/lib/music";

/**
 * "Scopri": every week a new list of songs the listener does not have, chosen from
 * artists close to the ones in the library. Only artist names are looked up online;
 * the list of tracks never leaves the device.
 */
/** Where a song kept by the listener was met. */
export type WantedSource = "shazam" | "spotify" | "list";

/** What joins the artist of a song to another: words of its own, or else they sound alike. */
export interface Tie {
  artist: string;
  text?: string;
}

export function readTies(value: unknown): Tie[] {
  if (!Array.isArray(value)) return [];
  return (value as unknown[]).flatMap((tie): Tie[] => {
    if (!isRecord(tie) || !str(tie["artist"]).trim()) return [];
    const text = str(tie["text"]).trim();
    return [{ artist: str(tie["artist"]).trim(), ...(text ? { text } : {}) }];
  });
}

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
  /** Known to bring here from one artist or another; said only of one in the library. */
  ties?: Tie[];
  /** False when it is another song by an artist already in the library. */
  fresh: boolean;
  /** Missing for the songs that come from "Scopri". */
  from?: WantedSource;
  /** True once it has been searched in the catalogue. */
  looked?: boolean;
  /** True once its album is the one it came out with, or the best that could be found. */
  placed?: boolean;
  /** True once its album was checked in the archive that knows when each one came out. */
  original?: boolean;
  /**
   * Asked for although the library has another version: the tracks there were then, by id, with
   * their seconds. Only a different one counts as the song having arrived.
   */
  despite?: Record<string, number>;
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
  /** What the lists are to start from, at most five: see `tasteOf`. Empty for everything. */
  tastes?: string[];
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
        ...(readTies(v["ties"]).length > 0 ? { ties: readTies(v["ties"]) } : {}),
        ...(v["looked"] === true ? { looked: true } : {}),
        ...(v["placed"] === true ? { placed: true } : {}),
        ...(v["original"] === true ? { original: true } : {}),
        ...(isRecord(v["despite"])
          ? {
              despite: Object.fromEntries(
                Object.entries(v["despite"]).filter(
                  (e): e is [string, number] => typeof e[1] === "number",
                ),
              ),
            }
          : {}),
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
    ...(strings(value["tastes"]).length > 0
      ? { tastes: strings(value["tastes"]).slice(0, MOST_TASTES) }
      : {}),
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
export const MOST_TASTES = 5;
/** A taste is a genre, or a folder the listener divides the music with, such as "Italiani". */
const FOLDER = "cartella:";
export const tasteName = (taste: string) =>
  taste.startsWith(FOLDER) ? taste.slice(FOLDER.length) : taste;

export const matchesTaste = (track: Track, taste: string) =>
  taste.startsWith(FOLDER)
    ? shelfOf(track) === taste.slice(FOLDER.length)
    : matchesGenre(track, taste);

/** The tastes to choose among, those with more music first. */
export function listTastes(tracks: readonly Track[]): { folders: string[]; genres: string[] } {
  const folders = new Map<string, number>();
  const genres = new Map<string, number>();
  const add = (counts: Map<string, number>, name: string) =>
    counts.set(name, (counts.get(name) ?? 0) + 1);
  for (const track of tracks) {
    if (LEFT_OUT.some((genre) => matchesGenre(track, genre))) continue;
    const folder = shelfOf(track);
    if (folder && !LEFT_OUT.includes(folder)) add(folders, FOLDER + folder);
    for (const genre of genresOf(track)) if (genre !== UNKNOWN_GENRE) add(genres, genre);
  }
  const names = (counts: Map<string, number>) =>
    [...counts].sort((a, b) => b[1] - a[1]).map(([name]) => name);
  // One folder alone divides nothing, and too many are not a choice.
  const some = folders.size > 1 && folders.size <= 6;
  return { folders: some ? names(folders) : [], genres: names(genres) };
}

const NOT_ARTISTS = new Set(["", "various artists", "artisti vari", "artista sconosciuto", "vari"]);
export const OTHER_VERSION =
  /karaoke|tribute|made famous|instrumental|strumentale|sped up|slowed|\blive\b|remix/i;

/** Listens that count as "these days", and how many of them say enough about a listener. */
const LATELY = 60 * 24 * 60 * 60 * 1000;
const ENOUGH_LISTENS = 40;

/** Listens of these days for each artist, by normalised name. */
export function listensByArtist(
  tracks: readonly Track[],
  history: readonly { track_id: string; at: number }[],
  now = Date.now(),
): Map<string, { name: string; count: number }> {
  const byId = new Map(tracks.map((t) => [t.id, t]));
  const listens = new Map<string, { name: string; count: number }>();
  for (const { track_id, at } of history) {
    const track = byId.get(track_id);
    if (!track || now - at > LATELY) continue;
    if (LEFT_OUT.some((genre) => matchesGenre(track, genre))) continue;
    const key = norm(track.artist);
    if (NOT_ARTISTS.has(key)) continue;
    const entry = listens.get(key) ?? { name: track.artist.trim(), count: 0 };
    entry.count++;
    listens.set(key, entry);
  }
  return listens;
}

export type Listens = ReturnType<typeof listensByArtist>;

/** What the listener sends to who prepares the list of the week: the phone alone knows it. */
export function describeTastes(tastes: readonly string[], listens: Listens): string {
  const most = [...listens.values()]
    .sort((a, b) => b.count - a.count)
    .slice(0, 15)
    .map(({ name, count }) => `${name} (${count})`);
  return [
    `Per la lista di Scopri: ${tastes.map(tasteName).join(", ") || "tutti i generi"}.`,
    ...(most.length > 0 ? [`In questo periodo ascolto: ${most.join(", ")}.`] : []),
  ].join("\n");
}

/**
 * Artists to start from, in random order. An artist with many tracks comes up more
 * often, but less than in proportion, so a big discography does not take over. Once
 * there are enough listens, they weigh as much as the library.
 */
export function pickSeeds(
  tracks: readonly Track[],
  recent: readonly string[],
  random: () => number = Math.random,
  listens: Listens = new Map(),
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
  const heard = (key: string) => listens.get(key)?.count ?? 0;
  let owned = 0;
  let played = 0;
  let total = 0;
  for (const [key, { count }] of counts) {
    owned += Math.sqrt(count);
    played += Math.sqrt(heard(key));
    total += heard(key);
  }
  const pull = played > 0 ? (Math.min(1, total / ENOUGH_LISTENS) * owned) / played : 0;
  return [...counts.entries()]
    .map(([key, { name, count }]) => ({
      name,
      late: late.has(key),
      draw: Math.pow(random(), 1 / (Math.sqrt(count) + pull * Math.sqrt(heard(key)))),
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
  listens: Listens = new Map(),
): Promise<DiscoverState> {
  const tastes = previous.tastes ?? [];
  const liked = tastes.length
    ? tracks.filter((track) => tastes.some((taste) => matchesTaste(track, taste)))
    : tracks;
  const seeds = pickSeeds(liked, previous.recentSeeds, random, listens);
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

  const albumsOf = (name: string) =>
    tracks.filter((t) => norm(t.artist) === norm(name)).map((t) => t.album);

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
      const id = await artistIdOf(seed, albumsOf(seed), ask);
      if (id === 0) continue;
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
