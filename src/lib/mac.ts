import { useSyncExternalStore } from "react";

import { hasAudioName } from "@/lib/audio-types";
import { songKey } from "@/lib/discover";
import { norm, str } from "@/lib/lookup";
import type { Track } from "@/lib/music";
import { macAbout, macJoin, macStop, macTake, macUrl } from "@/lib/native";

/**
 * The music on the listener's own computer, handed out by Navidrome inside a private network.
 * The Android app talks to it; here is what it has, what the phone lacks and what is on its way.
 */
export interface MacSong {
  id: string;
  title: string;
  artist: string;
  album: string;
  duration_seconds: number;
  size_bytes: number;
  /** Where it goes inside Music/Onda: the same folders it has on the computer. */
  path: string;
  cover: string;
  /** When the computer first saw it. */
  added: number;
}

export type MacTrouble = "away" | "refused";
export class MacError extends Error {
  constructor(readonly why: MacTrouble) {
    super(why);
  }
}

/** Names a phone cannot write, as Android itself would change them. */
const tidy = (part: string) =>
  // eslint-disable-next-line no-control-regex
  part.replace(/[\u0000-\u001f"*:<>?\\|\u007f]/g, "_").trim();

/** From the music folder on, when the computer tells the whole address of a file. */
export function placeOf(path: string): string {
  const inside = path.startsWith("/")
    ? path.replace(/^.*?\/Music\//, "").replace(/^\/+/, "")
    : path;
  return inside
    .normalize("NFC")
    .split("/")
    .map(tidy)
    .filter((part) => part !== "" && !/^\.+$/.test(part))
    .join("/");
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const count = (value: unknown) => (typeof value === "number" && value > 0 ? value : 0);

/** Reads a page of the list. Throws when Navidrome says no. */
export function readSongs(answer: unknown): MacSong[] {
  const said = isRecord(answer) ? answer["subsonic-response"] : null;
  if (!isRecord(said)) throw new MacError("away");
  if (said["status"] !== "ok") throw new MacError("refused");
  const found = isRecord(said["searchResult3"]) ? said["searchResult3"]["song"] : [];
  return (Array.isArray(found) ? found : []).filter(isRecord).map((song) => ({
    id: str(song["id"]),
    title: str(song["title"]),
    artist: str(song["artist"]),
    album: str(song["album"]),
    duration_seconds: count(song["duration"]),
    size_bytes: count(song["size"]),
    path: placeOf(str(song["path"])),
    cover: str(song["coverArt"]),
    added: Date.parse(str(song["created"])) || 0,
  }));
}

const STEP = 500;

export async function listMacSongs(): Promise<MacSong[]> {
  const songs = new Map<string, MacSong>();
  for (let from = 0; ; from += STEP) {
    const page = readSongs(
      await fetch(macUrl(`songs?from=${from}`))
        .then((answer) => answer.json())
        .catch(() => {
          throw new MacError("away");
        }),
    );
    for (const song of page)
      if (song.id && song.size_bytes > 0 && hasAudioName(song.path)) songs.set(song.id, song);
    if (page.length < STEP) break;
  }
  return [...songs.values()].sort(
    (a, b) => b.added - a.added || a.path.localeCompare(b.path, "it"),
  );
}

/** Tells the songs the phone already has: in the same place, or the same recording elsewhere. */
export function onPhone(tracks: readonly Track[]): (song: MacSong) => boolean {
  const key = (path: string) => placeOf(path).toLowerCase();
  const places = new Set(
    tracks.flatMap((t) => (t.path === undefined ? [] : [key(t.path.replace(/^Onda\//, ""))])),
  );
  // The album may have been corrected on one side only; as long, it is the same recording.
  const lengths = new Map<string, number[]>();
  for (const { artist, title, duration_seconds } of tracks) {
    const name = songKey(artist, title);
    lengths.set(name, [...(lengths.get(name) ?? []), duration_seconds]);
  }
  return (song) =>
    places.has(key(song.path)) ||
    (lengths.get(songKey(song.artist, song.title)) ?? []).some(
      (length) => Math.abs(length - song.duration_seconds) <= 2,
    );
}

/**
 * The song of the phone that is probably this one with its names not yet put in order, such as
 * "Artist - Title (Official Video)": it lasts the same and says the whole title. Empty if none.
 */
export function likelyOnPhone(tracks: readonly Track[]): (song: MacSong) => string {
  const bySecond = new Map<number, { title: string; words: string }[]>();
  for (const { title, artist, path = "", duration_seconds } of tracks) {
    const at = Math.round(duration_seconds);
    const file = path.slice(path.lastIndexOf("/") + 1);
    const words = ` ${norm(`${artist} ${title.replace(/[()[\]]/g, " ")} ${file}`)} `;
    bySecond.set(at, [...(bySecond.get(at) ?? []), { title, words }]);
  }
  return (song) => {
    const [artist, title] = [norm(song.artist), norm(song.title)];
    if (!title || !artist || !song.duration_seconds) return "";
    const at = Math.round(song.duration_seconds);
    for (const near of [at, at - 1, at + 1])
      for (const { title: name, words } of bySecond.get(near) ?? [])
        if (words.includes(` ${title} `) && words.includes(` ${artist} `)) return name;
    return "";
  };
}

/* ---------- the way in ---------- */

export interface MacAbout {
  address: string;
  user: string;
}

const readAbout = (): MacAbout | null => {
  try {
    const about: unknown = JSON.parse(macAbout() || "null");
    return isRecord(about) ? { address: str(about["address"]), user: str(about["user"]) } : null;
  } catch {
    return null;
  }
};

let about = readAbout();

/** "macmini.example.ts.net" is enough: the rest is what Navidrome uses by itself. */
export function wholeAddress(text: string): string {
  const typed = text.trim().replace(/\/+$/, "");
  if (!typed) return "";
  return /^https?:\/\//i.test(typed)
    ? typed
    : `http://${typed}${/:\d+$/.test(typed) ? "" : ":4533"}`;
}

/** Keeps the way in only if it opens. */
export async function joinMac(address: string, user: string, password: string): Promise<void> {
  if (!macJoin(wholeAddress(address), user.trim(), password)) throw new MacError("away");
  try {
    readSongs(
      await fetch(macUrl("songs?from=0"))
        .then((answer) => answer.json())
        .catch(() => {
          throw new MacError("away");
        }),
    );
  } catch (error) {
    leaveMac();
    throw error;
  }
  about = readAbout();
  changed();
}

export function leaveMac(): void {
  macJoin("", "", "");
  about = null;
  coming = new Map();
  changed();
}

/* ---------- songs on their way ---------- */

export type Coming = { state: "waiting" | "busy" | "done" | "taken" | "failed"; part: number };

let coming: ReadonlyMap<string, Coming> = new Map();
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((tell) => tell());
const subscribe = (tell: () => void) => {
  listeners.add(tell);
  return () => void listeners.delete(tell);
};

export const useMac = () => useSyncExternalStore(subscribe, () => about);
export const useComing = () => useSyncExternalStore(subscribe, () => coming);

export function takeSongs(songs: readonly MacSong[]): void {
  const next = new Map(coming);
  for (const song of songs) {
    const now = next.get(song.id)?.state;
    if (now === "waiting" || now === "busy") continue;
    next.set(song.id, { state: "waiting", part: 0 });
  }
  const before = coming;
  coming = next;
  changed();
  for (const song of songs)
    if (before.get(song.id) !== next.get(song.id)) macTake(song.id, song.path, song.size_bytes);
}

export function stopSongs(): void {
  macStop();
  coming = new Map([...coming].filter(([, { state }]) => state !== "waiting" && state !== "busy"));
  changed();
}

/** What the app tells while songs come. */
export function hear(detail: unknown): void {
  if (!isRecord(detail)) return;
  const id = str(detail["id"]);
  const state = str(detail["state"]);
  if (!coming.has(id)) return;
  const next = new Map(coming);
  if (state === "stopped") next.delete(id);
  else if (state === "busy" || state === "done" || state === "taken" || state === "failed")
    next.set(id, { state, part: count(detail["part"]) });
  coming = next;
  changed();
}

if (typeof window !== "undefined")
  window.addEventListener("onda:mac", (event) => hear((event as CustomEvent).detail));
