import { songKey, type Suggestion } from "@/lib/discover";
import { rows, str } from "@/lib/lookup";
import { isNative } from "@/lib/native";
import type { Found } from "@/lib/wanted";

/**
 * Songs for "Da avere" put together elsewhere, from what the listener met on Shazam, and
 * published next to the app. Each one is handed over once: taken out, it does not come back.
 */
export const HANDED = "handed-songs";

export interface HandedList {
  songs: Found[];
  /** Asked for by the listener, who has only a version that is not the right one. */
  anyway: Found[];
  /** Songs handed over by mistake, to be taken back once. */
  withdrawn: Found[];
}

const EMPTY: HandedList = { songs: [], anyway: [], withdrawn: [] };

const readSongs = (value: unknown, key: string): Found[] =>
  rows(value, key).flatMap((s) => {
    const artist = str(s?.["artist"]).trim();
    const title = str(s?.["title"]).trim();
    return artist && title ? [{ artist, title, album: str(s?.["album"]).trim() }] : [];
  });

export const readHandedList = (value: unknown): HandedList => ({
  songs: readSongs(value, "songs"),
  // Apart from the others: earlier versions of Onda would drop them as already owned, for good.
  anyway: readSongs(value, "anyway"),
  withdrawn: readSongs(value, "withdrawn"),
});

export const normalizeHanded = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];

/** As written in the list: the catalogue may later change how the song is called. */
const keyOf = (song: Found) => songKey(song.artist, song.title);

/** What is still to be handed over or taken back, and what to remember once it is done. */
export function notHanded(
  list: HandedList,
  handed: readonly string[],
): HandedList & { handed: string[] } {
  const known = new Set(handed);
  const fresh = (mark: string) => !known.has(mark) && known.add(mark) !== undefined;
  // Remembered apart: once taken back, the listener may still put the song in by hand.
  const withdrawn = list.withdrawn.filter((song) => fresh(`withdrawn|${keyOf(song)}`));
  const songs = list.songs.filter((song) => fresh(keyOf(song)));
  const anyway = list.anyway.filter((song) => fresh(`anyway|${keyOf(song)}`));
  return { songs, anyway, withdrawn, handed: [...known] };
}

/** The list without the songs taken back. */
export function takeBack(saved: readonly Suggestion[], withdrawn: readonly Found[]): Suggestion[] {
  const gone = new Set(withdrawn.map(keyOf));
  return saved.filter((song) => !gone.has(songKey(song.artist, song.title)));
}

/** A remix is of no use to who has the song, unless they ask for it themselves. */
export const withoutRemix = ({ artist, title }: { artist: string; title: string }) => ({
  artist,
  title: title.replace(/\bremix\b/gi, " "),
});

/** Made for the owner of the Android app, like the list of the week: see weekly.ts. */
export async function fetchHanded(): Promise<HandedList> {
  if (!isNative) return EMPTY;
  try {
    const answer = await fetch(`${import.meta.env.BASE_URL}da-avere.json`, {
      cache: "no-cache",
      signal: AbortSignal.timeout(8000),
    });
    return answer.ok ? readHandedList(await answer.json()) : EMPTY;
  } catch {
    return EMPTY;
  }
}
