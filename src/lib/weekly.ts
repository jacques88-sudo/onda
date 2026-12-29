import {
  ownedKeys,
  readTies,
  songKey,
  type DiscoverState,
  type Suggestion,
  type Tie,
} from "@/lib/discover";
import { norm, rows, str } from "@/lib/lookup";
import type { Track } from "@/lib/music";
import { isNative } from "@/lib/native";
import { lookUpWanted } from "@/lib/wanted";

/**
 * The list of the week made elsewhere and published next to the app, so the same songs can be
 * put in other places too. It holds only names; without it Onda makes a list of its own.
 */
export interface WeeklyList {
  week: string;
  songs: { artist: string; title: string; ties?: Tie[] }[];
}

export function readWeekly(value: unknown): WeeklyList | null {
  if (typeof value !== "object" || value === null) return null;
  const week = str((value as Record<string, unknown>)["week"]);
  const songs = rows(value, "songs").flatMap((s) => {
    const artist = str(s?.["artist"]).trim();
    const title = str(s?.["title"]).trim();
    const ties = readTies(s?.["ties"]);
    return artist && title ? [{ artist, title, ...(ties.length > 0 && { ties }) }] : [];
  });
  return /^\d{4}-\d{2}-\d{2}$/.test(week) && songs.length > 0 ? { week, songs } : null;
}

/** Made for the owner of the Android app: whoever opens the site gets songs chosen on their own music. */
export async function fetchWeekly(): Promise<WeeklyList | null> {
  if (!isNative) return null;
  try {
    const answer = await fetch(`${import.meta.env.BASE_URL}scopri.json`, {
      cache: "no-cache",
      signal: AbortSignal.timeout(8000),
    });
    return answer.ok ? readWeekly(await answer.json()) : null;
  } catch {
    return null;
  }
}

/** Gives a list received earlier the ties published since; the same list when there are none. */
export function addTies(songs: Suggestion[], list: WeeklyList): Suggestion[] {
  const ties = new Map(list.songs.map((song) => [norm(song.artist), song.ties]));
  const next = songs.map((song) => {
    const found = song.ties ? undefined : ties.get(norm(song.artist));
    return found ? { ...song, ties: found } : song;
  });
  return next.some((song, i) => song !== songs[i]) ? next : songs;
}

/** The songs of the list as "Scopri" shows them, without those the listener already has. */
export async function receiveWeekly(
  list: WeeklyList,
  tracks: readonly Track[],
  previous: DiscoverState,
  onProgress: (found: number) => void = () => undefined,
  lookUp: (song: Suggestion) => Promise<Suggestion> = lookUpWanted,
): Promise<DiscoverState> {
  const taken = ownedKeys(tracks);
  const artists = new Set(tracks.map((t) => norm(t.artist)));
  const songs: Suggestion[] = [];
  // Songs without a catalogue id have one below zero: not one of those kept by the listener.
  let free = Math.min(0, ...previous.saved.map((s) => s.id));
  for (const { artist, title, ties } of list.songs) {
    if (taken.has(songKey(artist, title))) continue;
    const plain: Suggestion = {
      id: --free,
      title,
      artist,
      album: "",
      cover: "",
      seconds: 0,
      because: "",
      fresh: !artists.has(norm(artist)),
      ...(ties && { ties }),
    };
    const song = await lookUp(plain).catch(() => plain);
    const key = songKey(song.artist, song.title);
    if (taken.has(key) || songs.some((s) => s.id === song.id)) continue;
    taken.add(songKey(artist, title)).add(key);
    songs.push(song);
    onProgress(songs.length);
  }
  return {
    ...previous,
    week: list.week,
    received: list.week,
    songs,
    proposed: [...new Set([...previous.proposed, ...songs.map((s) => songKey(s.artist, s.title))])],
  };
}
