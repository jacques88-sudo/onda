import { songKey } from "@/lib/discover";
import { rows, str } from "@/lib/lookup";
import { isNative } from "@/lib/native";
import type { Found } from "@/lib/wanted";

/**
 * Songs for "Da avere" put together elsewhere, from what the listener met on Shazam, and
 * published next to the app. Each one is handed over once: taken out, it does not come back.
 */
export const HANDED = "handed-songs";

export const readHandedList = (value: unknown): Found[] =>
  rows(value, "songs").flatMap((s) => {
    const artist = str(s?.["artist"]).trim();
    const title = str(s?.["title"]).trim();
    return artist && title ? [{ artist, title, album: "" }] : [];
  });

export const normalizeHanded = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];

/** As written in the list: the catalogue may later change how the song is called. */
const keyOf = (song: Found) => songKey(song.artist, song.title);

/** The songs not handed over yet, and what to remember once they are. */
export function notHanded(
  list: readonly Found[],
  handed: readonly string[],
): { songs: Found[]; handed: string[] } {
  const known = new Set(handed);
  const songs = list.filter((song) => !known.has(keyOf(song)) && known.add(keyOf(song)));
  return { songs, handed: [...known] };
}

/** Made for the owner of the Android app, like the list of the week: see weekly.ts. */
export async function fetchHanded(): Promise<Found[]> {
  if (!isNative) return [];
  try {
    const answer = await fetch(`${import.meta.env.BASE_URL}da-avere.json`, {
      cache: "no-cache",
      signal: AbortSignal.timeout(8000),
    });
    return answer.ok ? readHandedList(await answer.json()) : [];
  } catch {
    return [];
  }
}
