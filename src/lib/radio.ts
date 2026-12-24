import { deezer } from "@/lib/catalogue";
import { songKey } from "@/lib/discover";
import { heardOf } from "@/lib/hear";
import { norm, rows, str } from "@/lib/lookup";
import { genresOf, matchesGenre, shelfOf, UNKNOWN_GENRE, type Track } from "@/lib/music";

/** "Radio da un brano": songs of the library that go well after the chosen one. */
export const RADIO_SIZE = 80;
/** Songs of other artists between two of the same one. */
const APART = 5;
const PER_ARTIST = 6;

/** Music for a moment of its own: it comes up only when the radio starts from it. */
const OWN_MOMENT = ["Natale", "Disney", "Bambini"];

const words = (genre: string) =>
  genre
    .toLowerCase()
    .split(/[^\p{L}\p{N}&]+/u)
    .filter(Boolean);

/** From 0 to 1: the same genre, or genres with a word in common such as Rock and Pop rock. */
function genreCloseness(a: Track, b: Track): number {
  const first = genresOf(a).filter((g) => g !== UNKNOWN_GENRE);
  const second = genresOf(b).filter((g) => g !== UNKNOWN_GENRE);
  let best = 0;
  for (const x of first) {
    for (const y of second) {
      if (x.toLowerCase() === y.toLowerCase()) return 1;
      const left = new Set(words(x));
      const right = words(y);
      const shared = right.filter((w) => left.has(w)).length;
      if (shared > 0) best = Math.max(best, shared / Math.max(left.size, right.length));
    }
  }
  return best;
}

/**
 * From 0 to 1: the same rhythm, as a DJ hears it. Twice or half as fast goes well too, but less;
 * nothing is said of songs without a beat or not listened to yet.
 */
export function rhythmCloseness(a: Track, b: Track): number {
  const first = heardOf(a).bpm;
  const second = heardOf(b).bpm;
  if (!first || !second) return 0;
  const away = Math.abs(Math.log2(first / second));
  // A fifth faster or slower is already another pace.
  const near = (distance: number) => Math.max(0, 1 - distance / Math.log2(1.2));
  return Math.max(near(away), 0.6 * near(Math.abs(away - 1)));
}

/** How well a song follows the chosen one. */
export function closeness(from: Track, to: Track, related: ReadonlySet<string>): number {
  let score = 4 * genreCloseness(from, to);
  if (from.year && to.year) score += 2.5 * Math.max(0, 1 - Math.abs(from.year - to.year) / 20);
  score += 2.5 * rhythmCloseness(from, to);
  if (shelfOf(from) && shelfOf(from) === shelfOf(to)) score += 2;
  if (norm(from.artist) === norm(to.artist)) score += 2;
  else if (related.has(norm(to.artist))) score += 4;
  if (to.liked) score += 0.5;
  return score;
}

export function makeRadio(
  from: Track,
  library: readonly Track[],
  related: ReadonlySet<string> = new Set(),
  random: () => number = Math.random,
): Track[] {
  const moment = OWN_MOMENT.find((genre) => matchesGenre(from, genre));
  const songs = new Set([songKey(from.artist, from.title)]);
  const ranked = library
    .filter((t) =>
      moment ? matchesGenre(t, moment) : !OWN_MOMENT.some((genre) => matchesGenre(t, genre)),
    )
    // A little chance, so the same song does not always make the same radio.
    .map((track) => ({ track, score: closeness(from, track, related) + random() * 2 }))
    .sort((a, b) => b.score - a.score)
    .map(({ track }) => track);

  const chosen: Track[] = [];
  const counts = new Map([[norm(from.artist), 1]]);
  for (const track of ranked) {
    if (chosen.length >= RADIO_SIZE) break;
    const song = songKey(track.artist, track.title);
    const artist = norm(track.artist);
    const count = counts.get(artist) ?? 0;
    if (track.id === from.id || songs.has(song) || (count >= PER_ARTIST && !moment)) continue;
    songs.add(song);
    counts.set(artist, count + 1);
    chosen.push(track);
  }

  // The closest first, but never the same artist twice in a row while there are others.
  const list: Track[] = [];
  const recent = [norm(from.artist)];
  while (chosen.length > 0) {
    const free = chosen.findIndex((t) => !recent.includes(norm(t.artist)));
    const [track] = chosen.splice(Math.max(0, free), 1);
    if (!track) break;
    list.push(track);
    recent.push(norm(track.artist));
    if (recent.length > APART) recent.shift();
  }
  return list;
}

/** Songs of a playlist that say what it sounds like: more would only take longer. */
const SAMPLE = 25;

/** Songs of the library that would go well in a playlist, the best first. */
export function ideasFor(
  playlist: readonly Track[],
  library: readonly Track[],
  random: () => number = Math.random,
): Track[] {
  if (playlist.length === 0) return [];
  const sample = [...playlist]
    .map((track) => ({ track, at: random() }))
    .sort((a, b) => a.at - b.at)
    .slice(0, SAMPLE)
    .map(({ track }) => track);
  const ids = new Set(playlist.map((t) => t.id));
  const songs = new Set(playlist.map((t) => songKey(t.artist, t.title)));
  const moment = OWN_MOMENT.filter(
    (genre) => sample.filter((t) => matchesGenre(t, genre)).length > sample.length / 2,
  );
  const ranked = library
    .filter((t) => {
      if (ids.has(t.id) || songs.has(songKey(t.artist, t.title))) return false;
      return moment.length > 0
        ? moment.some((genre) => matchesGenre(t, genre))
        : !OWN_MOMENT.some((genre) => matchesGenre(t, genre));
    })
    .map((track) => ({
      track,
      score:
        sample.reduce((sum, from) => sum + closeness(from, track, new Set()), 0) / sample.length +
        random() * 1.5,
    }))
    .sort((a, b) => b.score - a.score);
  const list: Track[] = [];
  const artists = new Set<string>();
  for (const { track } of ranked) {
    // One for each artist, or the most present one would take all the places.
    if (artists.has(norm(track.artist))) continue;
    artists.add(norm(track.artist));
    list.push(track);
  }
  return list;
}

/** Artists close to one, asked by name alone; empty when the catalogue cannot be reached. */
export async function relatedArtists(
  name: string,
  ask: (path: string) => Promise<unknown> = deezer,
): Promise<Set<string>> {
  try {
    const found = rows(
      await ask(`search/artist?limit=5&q=${encodeURIComponent(name)}`),
      "data",
    ).find((r) => norm(str(r["name"])) === norm(name));
    if (typeof found?.["id"] !== "number") return new Set();
    const close = rows(await ask(`artist/${found["id"]}/related?limit=50`), "data");
    return new Set(close.map((r) => norm(str(r["name"]))).filter(Boolean));
  } catch {
    return new Set();
  }
}
