import type { Suggestion } from "@/lib/discover";
import { deezer } from "@/lib/catalogue";
import { norm, rows, str } from "@/lib/lookup";
import { addWanted, lookUpWanted, type Found } from "@/lib/wanted";

/** A notification of Shazam, as the Android app wrote it down. */
export interface Heard {
  title: string;
  text: string;
  big: string;
  sub: string;
  ticker: string;
}

export function readHeard(json: string): Heard[] {
  try {
    const list: unknown = JSON.parse(json);
    if (!Array.isArray(list)) return [];
    return list.map((item: unknown) => {
      const of = (typeof item === "object" && item ? item : {}) as Record<string, unknown>;
      const word = (key: string) => (typeof of[key] === "string" ? of[key].trim() : "");
      return {
        title: word("title"),
        text: word("text"),
        big: word("big"),
        sub: word("sub"),
        ticker: word("ticker"),
      };
    });
  } catch {
    return [];
  }
}

/** Shazam also shows cards with no song: the one to tap, and the one that says it is listening. */
const NO_SONG =
  /^(?:tocca |tap |fai clic|premi |auto[- ]?shazam|pop[- ]?up|in ascolto|ascolto|listening|sto ascoltando|ricerca|searching|nessun|no (?:result|match|connection)|non (?:abbiamo|siamo|è stato)|we couldn|could ?n.t|offline|sei offline)/i;
/** Words put before the song, as in "In riproduzione: Creep di Radiohead". */
const INTRO =
  /^(?:in riproduzione|ora in riproduzione|stai ascoltando|hai (?:shazammato|trovato|scoperto)|trovat[ao]|now playing|you(?:'ve)? (?:shazamed|found)|found|playing)\b[\s:·–-]*/i;

const clean = (words: string) =>
  words
    .replace(INTRO, "")
    .replace(/^["“«]+|["”»]+$/g, "")
    .trim();

/** The ways a card can be read, the most likely first. */
export function readings(card: Heard): Found[] {
  const title = /^shazam$/i.test(card.title) ? "" : clean(card.title);
  const text = clean(card.text);
  if ([title, text].some((words) => NO_SONG.test(words))) return [];
  const ways: Found[] = [];
  const add = (song: string, artist: string) => {
    if (!song || ways.some((w) => w.title === song && w.artist === artist)) return;
    ways.push({ title: song, artist, album: "" });
  };
  if (title && text) add(title, text);
  for (const words of [text, title, clean(card.big), clean(card.ticker)]) {
    // "Creep di Radiohead", "Creep - Radiohead", "Creep · Radiohead".
    const parts = /^(.+?)(?:\s+(?:di|by|de)\s+|\s+[-–—·•|]\s+|\n)(.+)$/s.exec(words);
    if (parts) add(parts[1]?.trim() ?? "", parts[2]?.trim() ?? "");
  }
  return ways;
}

/**
 * The song a card of Shazam speaks about. Its words are not fixed, so a reading counts only when
 * the catalogue knows that very song; null when none does. Fails when the catalogue is away.
 */
export async function recognise(
  card: Heard,
  ask: (path: string) => Promise<unknown> = deezer,
): Promise<Found | null> {
  for (const way of readings(card)) {
    const [asked] = addWanted([], [way], () => false, "shazam").saved;
    if (!asked) continue;
    const song: Suggestion = await lookUpWanted(asked, ask);
    if (song.id > 0) return { title: song.title, artist: song.artist, album: song.album };
  }
  // The catalogue may file the song under another name, as it does with guests: the usual card,
  // title above and artist below, is trusted when at least the artist exists.
  const [usual] = readings(card);
  if (!usual || usual.title !== clean(card.title) || usual.artist !== clean(card.text)) return null;
  const names = [usual.artist, ...usual.artist.split(/\s*(?:,|&|\bfeat\.?|\bft\.?|\bx\b)\s*/i)];
  for (const name of new Set(names.map(norm).filter(Boolean))) {
    const found = rows(await ask(`search/artist?limit=5&q=${encodeURIComponent(name)}`), "data");
    if (found.some((row) => norm(str(row["name"])) === name)) return usual;
  }
  return null;
}
