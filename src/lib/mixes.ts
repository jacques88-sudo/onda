import { decadeLabel, decadeOf } from "@/lib/search";
import { genresOf, UNKNOWN_GENRE, type PlayStat, type Track } from "@/lib/music";

export interface Mix {
  id: string;
  name: string;
  text: string;
  tracks: Track[];
}

/** A mix needs a few tracks to be worth opening. */
export const MIX_MIN = 4;
export const MIX_SIZE = 50;
/** A track is forgotten when it was listened to, but not in the last two months. */
export const FORGOTTEN_DAYS = 60;
const DAY = 86_400_000;

function seeded(seed: string): () => number {
  let h = 1779033703;
  for (let i = 0; i < seed.length; i++) {
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  return () => {
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  };
}

/** The same order for a whole day, a new one the day after. */
export function shuffleForToday(
  tracks: readonly Track[],
  name: string,
  now: number = Date.now(),
): Track[] {
  const random = seeded(`${name}-${Math.floor(now / DAY)}`);
  const list = [...tracks].sort((a, b) => a.id.localeCompare(b.id));
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    const a = list[i] as Track;
    list[i] = list[j] as Track;
    list[j] = a;
  }
  return list;
}

/**
 * Mixes made on the device from the library and the listening history: tracks
 * not heard for a while, one mix per decade and one per genre.
 */
export function buildMixes(
  tracks: readonly Track[],
  plays: readonly PlayStat[],
  now: number = Date.now(),
): Mix[] {
  const stats = new Map(plays.map((p) => [p.id, p]));
  const mixes: Mix[] = [];

  const forgotten = tracks
    .filter((t) => {
      const stat = stats.get(t.id);
      return stat !== undefined && stat.count > 0 && now - stat.last_played > FORGOTTEN_DAYS * DAY;
    })
    .sort((a, b) => (stats.get(b.id)?.count ?? 0) - (stats.get(a.id)?.count ?? 0))
    .slice(0, MIX_SIZE);
  if (forgotten.length > 0) {
    mixes.push({
      id: "forgotten",
      name: "Brani dimenticati",
      text: "Li ascoltavi, ma non li senti da più di due mesi",
      tracks: forgotten,
    });
  }

  const decades = new Map<number, Track[]>();
  const genres = new Map<string, { name: string; tracks: Track[] }>();
  for (const track of tracks) {
    const decade = decadeOf(track.year);
    if (decade !== null) decades.set(decade, [...(decades.get(decade) ?? []), track]);
    for (const genre of genresOf(track)) {
      if (genre === UNKNOWN_GENRE) continue;
      const key = genre.toLocaleLowerCase("it");
      const entry = genres.get(key) ?? { name: genre, tracks: [] };
      entry.tracks.push(track);
      genres.set(key, entry);
    }
  }

  for (const [decade, list] of [...decades.entries()].sort((a, b) => b[0] - a[0])) {
    if (list.length < MIX_MIN) continue;
    mixes.push({
      id: `decade-${decade}`,
      name: `Mix ${decadeLabel(decade).toLowerCase()}`,
      text: `Una selezione dei tuoi brani degli ${decadeLabel(decade).toLowerCase()}`,
      tracks: shuffleForToday(list, `decade-${decade}`, now).slice(0, MIX_SIZE),
    });
  }

  const topGenres = [...genres.entries()]
    .filter(([, entry]) => entry.tracks.length >= MIX_MIN)
    .sort((a, b) => b[1].tracks.length - a[1].tracks.length)
    .slice(0, 8);
  for (const [key, entry] of topGenres) {
    mixes.push({
      id: `genre-${key}`,
      name: `Mix ${entry.name}`,
      text: `Una selezione dei tuoi brani ${entry.name}`,
      tracks: shuffleForToday(entry.tracks, `genre-${key}`, now).slice(0, MIX_SIZE),
    });
  }
  return mixes;
}
