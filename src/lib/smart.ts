import { songKey } from "@/lib/discover";
import { shuffleForToday } from "@/lib/mixes";
import { matchesGenre, type PlayStat, type Track } from "@/lib/music";
import { byTempo } from "@/lib/tempo";

/** "Playlist intelligenti": a few rules, and the list keeps itself up to date. */
export const HEARD = {
  any: { label: "Non importa", days: 0 },
  week: { label: "Non ascoltati da una settimana", days: 7 },
  month: { label: "Non ascoltati da un mese", days: 30 },
  quarter: { label: "Non ascoltati da tre mesi", days: 91 },
  year: { label: "Non ascoltati da un anno", days: 365 },
  never: { label: "Mai ascoltati", days: Infinity },
} as const;
export type Heard = keyof typeof HEARD;

export const ORDERS = {
  shuffle: "A caso, diversi ogni giorno",
  least: "Prima i meno ascoltati",
  most: "Prima i più ascoltati",
  added: "Prima gli ultimi aggiunti",
  year: "Dal più vecchio al più nuovo",
  tempo: "Per ritmo, dal più lento",
} as const;
export type Order = keyof typeof ORDERS;

export const LIMITS = [25, 50, 100, 0] as const;

export interface SmartPlaylist {
  id: string;
  name: string;
  /** Any of these; empty for all. */
  genres: string[];
  /** First years of the decades, such as 1990; empty for all. */
  decades: number[];
  /** Only this artist; empty for all. */
  artist: string;
  /** Songs left out by the listener, as `songKey` writes them. */
  excluded: string[];
  heard: Heard;
  liked: boolean;
  order: Order;
  /** 0 for no limit. */
  limit: number;
}

export const NEW_SMART: Omit<SmartPlaylist, "id"> = {
  name: "",
  genres: [],
  decades: [],
  artist: "",
  excluded: [],
  heard: "any",
  liked: false,
  order: "shuffle",
  limit: 50,
};

/** Put among the listener's own as soon as there is music for them; then theirs to change. */
export const READY_MADE: readonly SmartPlaylist[] = [
  { ...NEW_SMART, id: "natale", name: "Natale", genres: ["Natale"], limit: 0 },
  {
    ...NEW_SMART,
    id: "pruzzifrugola",
    name: "Pruzzifrugola",
    genres: ["Bambini", "Disney"],
    excluded: [songKey("Spectra", "Ken il guerriero")],
    limit: 0,
  },
];

/** The ready-made playlists to add now: never given before, and with some music in them. */
export function readyToGive(
  playlists: readonly SmartPlaylist[],
  given: readonly unknown[],
  tracks: readonly Track[],
): SmartPlaylist[] {
  return READY_MADE.filter(
    ({ id, genres }) =>
      !given.includes(id) &&
      !playlists.some((p) => p.id === id) &&
      tracks.some((t) => genres.some((genre) => matchesGenre(t, genre))),
  );
}

export function normalizeSmart(value: unknown): SmartPlaylist[] {
  if (!Array.isArray(value)) return [];
  return (value as unknown[]).flatMap((v): SmartPlaylist[] => {
    if (typeof v !== "object" || v === null) return [];
    const r = v as Record<string, unknown>;
    if (typeof r["id"] !== "string" || typeof r["name"] !== "string") return [];
    const list = (key: string) => (Array.isArray(r[key]) ? (r[key] as unknown[]) : []);
    const { heard, order, limit } = r;
    return [
      {
        id: r["id"],
        name: r["name"],
        genres: list("genres").filter((g): g is string => typeof g === "string"),
        decades: list("decades").filter((d): d is number => typeof d === "number"),
        artist: typeof r["artist"] === "string" ? r["artist"] : "",
        excluded: list("excluded").filter((k): k is string => typeof k === "string"),
        heard: typeof heard === "string" && heard in HEARD ? (heard as Heard) : "any",
        liked: r["liked"] === true,
        order: typeof order === "string" && order in ORDERS ? (order as Order) : "shuffle",
        limit: (LIMITS as readonly unknown[]).includes(limit) ? (limit as number) : 50,
      },
    ];
  });
}

/** The songs that follow the rules at this moment. */
export function smartTracks(
  rules: Omit<SmartPlaylist, "name">,
  tracks: readonly Track[],
  plays: readonly PlayStat[],
  now: number = Date.now(),
): Track[] {
  const stats = new Map(plays.map((p) => [p.id, p]));
  const count = (t: Track) => stats.get(t.id)?.count ?? 0;
  const { days } = HEARD[rules.heard];
  const artist = rules.artist.trim().toLocaleLowerCase("it");
  const excluded = new Set(rules.excluded);
  const found = tracks.filter((t) => {
    if (rules.liked && !t.liked) return false;
    if (rules.genres.length > 0 && !rules.genres.some((genre) => matchesGenre(t, genre)))
      return false;
    if (rules.decades.length > 0 && !rules.decades.includes(Math.floor((t.year ?? 0) / 10) * 10))
      return false;
    if (artist && t.artist.trim().toLocaleLowerCase("it") !== artist) return false;
    if (excluded.size > 0 && excluded.has(songKey(t.artist, t.title))) return false;
    // A song never listened to has not been heard for a month either.
    const last = stats.get(t.id)?.last_played;
    return days === 0 || last === undefined || now - last > days * 86_400_000;
  });
  if (rules.order === "tempo") {
    // Cut first, or only the slowest songs would ever be in.
    const some = shuffleForToday(found, rules.id, now);
    return byTempo(rules.limit > 0 ? some.slice(0, rules.limit) : some);
  }
  const sorted =
    rules.order === "shuffle"
      ? shuffleForToday(found, rules.id, now)
      : [...found].sort((a, b) => {
          if (rules.order === "least") return count(a) - count(b) || b.created_at - a.created_at;
          if (rules.order === "most") return count(b) - count(a) || b.created_at - a.created_at;
          if (rules.order === "added") return b.created_at - a.created_at;
          return (a.year ?? 9999) - (b.year ?? 9999) || a.title.localeCompare(b.title);
        });
  return rules.limit > 0 ? sorted.slice(0, rules.limit) : sorted;
}

const joined = (words: string[]) =>
  words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} e ${words.at(-1)}`;

/** The rules in words, such as "Rock · Anni 1990 · Non ascoltati da un mese". */
export function describeSmart(rules: Omit<SmartPlaylist, "id" | "name">): string {
  return (
    [
      rules.artist,
      joined(rules.genres),
      rules.decades.length > 0 ? `Anni ${joined([...rules.decades].sort().map(String))}` : "",
      rules.liked ? "Preferiti" : "",
      rules.heard === "any" ? "" : HEARD[rules.heard].label,
    ]
      .filter(Boolean)
      .join(" · ") || "Tutta la libreria"
  );
}
