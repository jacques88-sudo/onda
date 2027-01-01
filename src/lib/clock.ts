import { CLOCK_SONGS, type ClockEntry } from "@/lib/clock-songs";
import { norm } from "@/lib/lookup";
import type { Track } from "@/lib/music";

/** A song of the library that says what time it is. */
export interface ClockSong {
  /** Minutes from midnight. */
  minute: number;
  track: Track;
  /** The second at which the time is sung. */
  at: number;
  words: string;
}

/** Seconds heard before the time is sung, and in all. */
export const LEAD = 4;
export const CLIP = 20;
/** Another recording of the song sings it at another moment. */
const SAME_RECORDING = 4;

export const leadOf = (song: ClockSong) => Math.min(LEAD, song.at);

export const minuteOf = (time: string) => {
  const [hours = 0, minutes = 0] = time.split(":").map(Number);
  return hours * 60 + minutes;
};
export const timeLabel = (minute: number) =>
  `${Math.floor(minute / 60)}:${String(minute % 60).padStart(2, "0")}`;

/** The songs that say a time, among those of the library. */
export function clockSongs(
  tracks: readonly Track[],
  entries: readonly ClockEntry[] = CLOCK_SONGS,
): ClockSong[] {
  const key = (artist: string, title: string) => `${norm(artist)}|${norm(title)}`;
  const byName = new Map<string, Track[]>();
  for (const track of tracks) {
    const name = key(track.artist, track.title);
    byName.set(name, [...(byName.get(name) ?? []), track]);
  }
  return entries
    .flatMap(([time, artist, title, at, length, words]) => {
      const away = (t: Track) => Math.abs(t.duration_seconds - length);
      const track = (byName.get(key(artist, title)) ?? [])
        .filter((t) => away(t) <= SAME_RECORDING)
        .sort((a, b) => away(a) - away(b))[0];
      return track ? [{ minute: minuteOf(time), track, at, words }] : [];
    })
    .sort((a, b) => a.minute - b.minute);
}

/** From eleven in the evening to eight in the morning. */
export const isNight = (minute: number) => minute >= 23 * 60 || minute < 8 * 60;

const minuteNow = (now: Date) => now.getHours() * 60 + now.getMinutes();
/** Days since a fixed one, for the listener's calendar. */
const dayOf = (now: Date) =>
  Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86_400_000;

/** The song of that minute: when several say the same time, each day has a different one. */
export function songAt(songs: readonly ClockSong[], when: Date): ClockSong | undefined {
  const same = songs.filter((song) => song.minute === minuteNow(when));
  return same[dayOf(when) % same.length];
}

/** The next song and how many minutes are left, from 1 to a whole day. */
export function nextSong(
  songs: readonly ClockSong[],
  now: Date,
  quiet: boolean,
): { song: ClockSong; left: number } | null {
  const start = new Date(now);
  start.setSeconds(0, 0);
  let best: number | null = null;
  for (const { minute } of songs) {
    if (quiet && isNight(minute)) continue;
    const left = ((minute - minuteNow(now) + 1439) % 1440) + 1;
    if (best === null || left < best) best = left;
  }
  if (best === null) return null;
  const song = songAt(songs, new Date(start.getTime() + best * 60_000));
  return song ? { song, left: best } : null;
}

/** The song to start now, so that its words are sung as the minute strikes. */
export function songDue(
  songs: readonly ClockSong[],
  now: Date,
  quiet: boolean,
): { song: ClockSong; strikes: number } | null {
  const strikes = new Date(now.getTime() + LEAD * 1000);
  strikes.setSeconds(0, 0);
  const song = songAt(songs, strikes);
  if (!song || (quiet && isNight(song.minute))) return null;
  const late = (now.getTime() - strikes.getTime()) / 1000;
  // A page that was asleep does not start it when its moment has gone.
  return late >= -leadOf(song) && late < 5 ? { song, strikes: strikes.getTime() } : null;
}

export interface ClockSettings {
  on: boolean;
  quiet: boolean;
}
export const CLOCK_KEY = "clock";
export function normalizeClock(value: unknown): ClockSettings {
  const v = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
  return { on: v["on"] === true, quiet: v["quiet"] === true };
}

export function waitLabel(minutes: number): string {
  if (minutes < 60) return minutes === 1 ? "tra 1 minuto" : `tra ${minutes} minuti`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return `tra ${hours} ${hours === 1 ? "ora" : "ore"}${rest ? ` e ${rest} min` : ""}`;
}
