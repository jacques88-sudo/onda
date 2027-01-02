import { onlineAccount } from "@/lib/account";
import { isMac } from "@/lib/apple";
import { getSetting, type Track } from "@/lib/db";
import { isNative } from "@/lib/native";
import { ACCOUNT_SYNC, type SyncState } from "@/lib/sync";
import { Songs, type SongRef } from "@/lib/sync-songs";

/**
 * What one device is playing, kept in the account so that another can go on from there. It is not
 * one of the parts of sync.ts: nothing is merged, the last who plays writes over the others.
 */
export interface Listening {
  /** Who wrote it: the same name as in the exchange. */
  device: string;
  place: Place;
  /** A new one each time the music starts: the same listening, however many times it is written. */
  run: string;
  /** The listening this one goes on from: whoever is still playing it stops. */
  from: string | null;
  playing: boolean;
  /** When it was written, by the clock of that device. */
  at: number;
  /** Seconds into the song. */
  position: number;
  /** The song and some of those around it. */
  songs: SongRef[];
  index: number;
  /** To name it also where it is not in the library. */
  title: string;
  artist: string;
}
export type Place = "Mac" | "telefono" | "computer";

const TABLE = "shared_parts";
const PART = "listening";
/** Songs of the queue that travel: before and after the one being heard. */
const BEFORE = 10;
const AFTER = 60;
/** Older than this, it is not what the listener was doing just now. */
const DAY = 24 * 3600_000;
/** The device that plays writes this often, so a little more than this means it was closed. */
export const WRITE_EVERY = 30_000;
const ALIVE = WRITE_EVERY + 15_000;

export const thisPlace = (): Place =>
  isNative || /Android|iPhone|Mobi/.test(navigator.userAgent)
    ? "telefono"
    : isMac()
      ? "Mac"
      : "computer";

/** "dal Mac", "sul telefono". */
export const fromPlace = (place: Place) => `dal ${place}`;
export const onPlace = (place: Place) => `sul ${place}`;

export function cutQueue(queue: readonly Track[], index: number) {
  const start = Math.max(0, index - BEFORE);
  return { tracks: queue.slice(start, index + AFTER + 1), index: index - start };
}

export function readListening(text: string): Listening | null {
  try {
    const v = JSON.parse(text) as Listening;
    const sound =
      typeof v.device === "string" &&
      typeof v.run === "string" &&
      typeof v.at === "number" &&
      typeof v.position === "number" &&
      typeof v.title === "string" &&
      typeof v.artist === "string" &&
      ["Mac", "telefono", "computer"].includes(v.place) &&
      Array.isArray(v.songs) &&
      v.songs.every((s) => typeof s === "string") &&
      v.songs[v.index] !== undefined;
    return sound ? v : null;
  } catch {
    return null;
  }
}

/** Still being heard there, as far as one can tell. */
export const isAlive = (l: Listening, now: number) => l.playing && Math.abs(now - l.at) < ALIVE;

/** Where the song is by now: while it plays there, it has gone on since it was written. */
export function positionNow(l: Listening, now: number): number {
  return l.position + (isAlive(l, now) ? Math.max(0, now - l.at) / 1000 : 0);
}

/** Whether there is something worth going on with. A song just begun, or a queue over, is not. */
export const worthOffering = (l: Listening, device: string, now: number) =>
  l.device !== device && now - l.at < DAY && (l.playing || l.position >= 5);

/** The songs as this device has them; null when the one being heard is not here. */
export function findSongs(
  l: Listening,
  tracks: readonly Track[],
  seen: SyncState["seen"],
): { tracks: Track[]; index: number } | null {
  const songs = new Songs(tracks, seen, l.songs);
  const byId = new Map(tracks.map((t) => [t.id, t]));
  const here = l.songs.map((ref) => byId.get(songs.idOf(ref) ?? ""));
  const current = here[l.index];
  if (!current) return null;
  const found = here.filter((t) => t !== undefined);
  return { tracks: found, index: found.indexOf(current) };
}

/* ---------- to and from the account ---------- */

/** How this device is called in the exchange; null before the first one. */
export async function readExchange(): Promise<SyncState | null> {
  const state = (await getSetting(ACCOUNT_SYNC)) as SyncState | undefined;
  return typeof state?.device === "string" ? state : null;
}

let version = 0;
let last: Listening | null = null;

/** What is in the account now. Asks for the whole of it only when it has changed. */
export async function fetchListening(): Promise<Listening | null> {
  const online = await onlineAccount();
  if (!online) return null;
  const { data: rows, error } = await online.from(TABLE).select("version").eq("part", PART);
  if (error) throw error;
  const now = (rows as { version: number }[])[0]?.version ?? 0;
  if (now === version) return last;
  if (now === 0) {
    version = 0;
    return (last = null);
  }
  const { data, error: missed } = await online.from(TABLE).select("version, data").eq("part", PART);
  if (missed) throw missed;
  const row = (data as { version: number; data: string }[])[0];
  version = row?.version ?? 0;
  return (last = row ? readListening(row.data) : null);
}

export async function writeListening(value: Listening): Promise<void> {
  const online = await onlineAccount();
  if (!online) return;
  // Always another one, even when the clocks of the devices disagree.
  const next = Math.max(version + 1, value.at);
  const { error } = await online
    .from(TABLE)
    .upsert(
      { part: PART, version: next, data: JSON.stringify(value) },
      { onConflict: "user_id,part" },
    );
  if (error) throw error;
  version = next;
  last = value;
}
