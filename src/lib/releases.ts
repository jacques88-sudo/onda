import { deezer } from "@/lib/catalogue";
import { artistIdOf, norm, rows, str } from "@/lib/lookup";
import { isLoved } from "@/lib/loved-artists";
import { matchesGenre, type Track } from "@/lib/music";

/** "Novità": records that came out lately by the artists of the library. */
export interface Release {
  /** Deezer id of the record. */
  id: number;
  title: string;
  artist: string;
  cover: string;
  /** Day it came out, as 2026-12-18. */
  date: string;
  kind: "album" | "ep" | "single";
}

export interface ReleasesState {
  items: Release[];
  /** Deezer id of each artist by name; 0 when the catalogue does not know it. */
  ids: Record<string, number>;
  /** When each artist was last looked at. */
  checked: Record<string, number>;
  /** Missing while the ids may still belong to namesakes: they are then found again. */
  sure?: boolean;
}

/** Forgets what was found of an artist, who turned out to be a namesake of the right one. */
export function correctArtist(state: ReleasesState, name: string): ReleasesState {
  const key = norm(name);
  const without = (values: Record<string, number>) =>
    Object.fromEntries(Object.entries(values).filter(([other]) => other !== key));
  return {
    ...state,
    ids: without(state.ids),
    checked: without(state.checked),
    items: state.items.filter((item) => norm(item.artist) !== key),
  };
}

export const EMPTY_RELEASES: ReleasesState = { items: [], ids: {}, checked: {} };
export const RELEASE_DAYS = 120;
const DAY = 86_400_000;

/** Midnight of the last Friday, the day records come out: all the artists are looked at again then. */
export function lastFriday(now: number = Date.now()): number {
  const day = new Date(now);
  day.setHours(0, 0, 0, 0);
  day.setDate(day.getDate() - ((day.getDay() + 2) % 7));
  return day.getTime();
}

const NOT_ARTISTS = new Set(["", "various artists", "artisti vari", "artista sconosciuto", "vari"]);
const LEFT_OUT = ["Natale", "Disney", "Bambini"];

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const numbers = (value: unknown): Record<string, number> =>
  isRecord(value)
    ? Object.fromEntries(
        Object.entries(value).filter((e): e is [string, number] => typeof e[1] === "number"),
      )
    : {};
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export function normalizeReleases(value: unknown): ReleasesState {
  if (!isRecord(value)) return EMPTY_RELEASES;
  const items = Array.isArray(value["items"]) ? (value["items"] as unknown[]) : [];
  return {
    items: items.filter(
      (v): v is Release =>
        isRecord(v) &&
        typeof v["id"] === "number" &&
        typeof v["title"] === "string" &&
        typeof v["artist"] === "string" &&
        typeof v["cover"] === "string" &&
        DATE.test(str(v["date"])),
    ),
    ids: value["sure"] === true ? numbers(value["ids"]) : {},
    checked: numbers(value["checked"]),
    sure: true,
  };
}

/**
 * Artists still to be looked at this week, those with more songs in the library first: the ones
 * with a heart, or all of them while there are no hearts.
 */
export function dueArtists(
  tracks: readonly Track[],
  state: ReleasesState,
  loved: readonly string[] = [],
  now: number = Date.now(),
): string[] {
  const counts = new Map<string, { name: string; count: number }>();
  for (const track of tracks) {
    const key = norm(track.artist);
    if (NOT_ARTISTS.has(key)) continue;
    if (loved.length === 0 && LEFT_OUT.some((genre) => matchesGenre(track, genre))) continue;
    const entry = counts.get(key) ?? { name: track.artist.trim(), count: 0 };
    entry.count++;
    counts.set(key, entry);
  }
  const friday = lastFriday(now);
  return [...counts.entries()]
    .filter(([key]) => (state.checked[key] ?? 0) < friday)
    .filter(([, { name }]) => loved.length === 0 || isLoved(loved, name))
    .sort((a, b) => b[1].count - a[1].count)
    .map(([, { name }]) => name);
}

/**
 * What to show: recent, still by artists of the library, not owned, one entry for each record.
 * With hearts, only the records of the artists who have one.
 */
export function shownReleases(
  items: readonly Release[],
  tracks: readonly Track[],
  loved: readonly string[] = [],
  now: number = Date.now(),
): Release[] {
  const artists = new Set(tracks.map((t) => norm(t.artist)));
  const owned = new Set(
    tracks.flatMap((t) => [
      `${norm(t.artist)}|${norm(t.album)}`,
      `${norm(t.artist)}|${norm(t.title)}`,
    ]),
  );
  const seen = new Set<string>();
  return [...items]
    .sort((a, b) => b.date.localeCompare(a.date) || a.artist.localeCompare(b.artist))
    .filter((item) => {
      const artist = norm(item.artist);
      const key = `${artist}|${norm(item.title) || item.id}`;
      const age = now - Date.parse(item.date);
      if (!artists.has(artist) || owned.has(key) || seen.has(key)) return false;
      if (age > RELEASE_DAYS * DAY || age < -DAY) return false;
      if (loved.length > 0 && !isLoved(loved, item.artist)) return false;
      seen.add(key);
      return true;
    });
}

async function releasesOf(
  name: string,
  known: number | undefined,
  owned: readonly string[],
  ask: (path: string) => Promise<unknown>,
  now: number,
): Promise<{ id: number; items: Release[] }> {
  const id = known ?? (await artistIdOf(name, owned, ask));
  if (id === 0) return { id, items: [] };
  const albums = rows(await ask(`artist/${id}/albums?limit=100`), "data");
  const items = albums.flatMap((r): Release[] => {
    const date = str(r["release_date"]);
    const kind = str(r["record_type"]);
    if (typeof r["id"] !== "number" || !DATE.test(date)) return [];
    if (kind !== "album" && kind !== "ep" && kind !== "single") return [];
    if (now - Date.parse(date) > RELEASE_DAYS * DAY) return [];
    const cover = str(r["cover_medium"]);
    return [
      {
        id: r["id"],
        title: str(r["title"]),
        artist: name,
        cover: cover.startsWith("https://") ? cover : "",
        date,
        kind,
      },
    ];
  });
  return { id, items };
}

export class ReleasesError extends Error {}

/**
 * Looks at every artist whose turn it is, one at a time, and reports now and then: what was
 * found is kept even when the listener closes the app halfway.
 */
export async function findReleases(
  artists: readonly string[],
  start: ReleasesState,
  onStep: (state: ReleasesState, done: number) => Promise<void> | void,
  ask: (path: string) => Promise<unknown> = deezer,
  now: number = Date.now(),
  albumsOf: (name: string) => readonly string[] = () => [],
  /** False for an artist nobody waits for any more, as when the hearts change halfway. */
  wanted: (name: string) => boolean = () => true,
): Promise<ReleasesState> {
  let state = start;
  let failures = 0;
  for (const [i, name] of artists.entries()) {
    if (!wanted(name)) continue;
    const key = norm(name);
    try {
      const found = await releasesOf(name, state.ids[key], albumsOf(name), ask, now);
      failures = 0;
      state = {
        sure: true,
        ids: { ...state.ids, [key]: found.id },
        checked: { ...state.checked, [key]: now },
        items: [...state.items.filter((item) => norm(item.artist) !== key), ...found.items],
      };
    } catch {
      if (++failures >= 5) {
        await onStep(state, i);
        throw new ReleasesError("catalogue unavailable");
      }
    }
    if ((i + 1) % 8 === 0) await onStep(state, i + 1);
  }
  await onStep(state, artists.length);
  return state;
}

/** A 30 second taste of a record: its first song that has one. */
export async function releasePreview(id: number): Promise<string | null> {
  const songs = rows(await deezer(`album/${id}/tracks?limit=5`), "data");
  return songs.map((s) => str(s["preview"])).find((url) => url.startsWith("https://")) ?? null;
}
