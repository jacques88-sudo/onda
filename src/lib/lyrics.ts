import { openDB, type DBSchema, type IDBPDatabase } from "idb";

import { getTrackFile } from "@/lib/folder";
import { norm, str } from "@/lib/lookup";
import type { Track } from "@/lib/music";

export interface LyricLine {
  /** Second of the track at which the line is sung. */
  at: number;
  text: string;
}

export interface Lyrics {
  /** Lines with their time; empty when only the plain words are known. */
  lines: LyricLine[];
  plain: string;
  instrumental: boolean;
  from: "file" | "lrclib";
}

/** Thrown when the archive cannot be reached: worth trying again later. */
export class LyricsOfflineError extends Error {}

/** Reads the LRC format: "[01:23.45] words", also with several times before the same words. */
export function parseLrc(text: string): LyricLine[] {
  const offset = Number(/^\[offset:\s*([+-]?\d+)\s*\]/im.exec(text)?.[1] ?? 0) / 1000;
  const lines: LyricLine[] = [];
  for (const row of text.split(/\r?\n/)) {
    const times = [...row.matchAll(/\[(\d{1,3}):(\d{1,2}(?:[.:]\d{1,3})?)\]/g)];
    if (times.length === 0) continue;
    const words = row
      .replace(/\[[^\]]*\]/g, "")
      .replace(/<\d+:[\d.:]+>/g, "")
      .replace(/\s+/g, " ")
      .trim();
    for (const [, minutes, seconds] of times) {
      const at = Number(minutes) * 60 + Number((seconds ?? "0").replace(":", ".")) - offset;
      lines.push({ at: Math.max(0, at), text: words });
    }
  }
  return lines.sort((a, b) => a.at - b.at);
}

/** The line being sung at that moment, or -1 before the first one. */
export function lineAt(lines: readonly LyricLine[], time: number): number {
  let low = 0;
  let high = lines.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if ((lines[middle] as LyricLine).at <= time) low = middle + 1;
    else high = middle;
  }
  return low - 1;
}

/* ---------- the archive ---------- */

interface ArchiveEntry {
  trackName: string;
  artistName: string;
  duration: number;
  instrumental: boolean;
  plain: string;
  synced: string;
}

function readEntry(value: unknown): ArchiveEntry | null {
  if (typeof value !== "object" || value === null) return null;
  const v = value as Record<string, unknown>;
  return {
    trackName: str(v["trackName"]),
    artistName: str(v["artistName"]),
    duration: typeof v["duration"] === "number" ? v["duration"] : 0,
    instrumental: v["instrumental"] === true,
    plain: str(v["plainLyrics"]),
    synced: str(v["syncedLyrics"]),
  };
}

/** Seconds of difference beyond which the times would not match the listener's version. */
const SAME_VERSION = 3;

/** The best of the answers: same song, then with times that fit this version. */
export function chooseEntry(
  entries: readonly ArchiveEntry[],
  track: { title: string; artist: string; duration: number },
): Lyrics | null {
  const title = norm(plainTitle(track.title));
  const artist = norm(track.artist);
  const same = entries.filter((e) => {
    const other = norm(e.artistName);
    return (
      norm(plainTitle(e.trackName)) === title &&
      other !== "" &&
      (other.includes(artist) || artist.includes(other))
    );
  });
  const away = (e: ArchiveEntry) => Math.abs(e.duration - track.duration);
  const byTime = [...same].sort((a, b) => away(a) - away(b));
  const synced = byTime.find((e) => e.synced && away(e) <= SAME_VERSION);
  if (synced) return fromEntry(synced, true);
  const plain = byTime.find((e) => e.plain);
  if (plain) return fromEntry(plain, false);
  return byTime[0]?.instrumental && away(byTime[0]) <= SAME_VERSION
    ? fromEntry(byTime[0], false)
    : null;
}

function fromEntry(entry: ArchiveEntry, timed: boolean): Lyrics {
  const lines = timed ? parseLrc(entry.synced) : [];
  return {
    lines,
    plain: entry.plain || lines.map((line) => line.text).join("\n"),
    instrumental: entry.instrumental,
    from: "lrclib",
  };
}

/** "Song (feat. X)" and "Song - 2011 Remaster" are listed as "Song". */
const plainTitle = (title: string) =>
  title
    .replace(/\s*[([](?:feat|ft|con|with)\b[^)\]]*[)\]]/gi, "")
    .replace(/\s[-–]\s.*(?:remaster|version|edit|mono|stereo).*$/i, "")
    .trim();

async function ask(path: string, query: Record<string, string>): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(`https://lrclib.net/api/${path}?${new URLSearchParams(query)}`, {
      signal: AbortSignal.timeout(12_000),
      referrerPolicy: "no-referrer",
    });
  } catch {
    throw new LyricsOfflineError();
  }
  if (res.status === 404) return null;
  if (!res.ok) throw new LyricsOfflineError();
  return res.json();
}

/** Only title, artist, album and length are sent. */
async function fromArchive(track: Track): Promise<Lyrics | null> {
  const wanted = {
    title: track.title,
    artist: track.artist,
    duration: track.duration_seconds,
  };
  if (!track.title || !track.artist) return null;
  const exact = readEntry(
    await ask("get", {
      track_name: plainTitle(track.title),
      artist_name: track.artist,
      ...(track.album ? { album_name: track.album } : {}),
      ...(track.duration_seconds >= 1
        ? { duration: String(Math.round(track.duration_seconds)) }
        : {}),
    }),
  );
  if (exact && (exact.synced || exact.instrumental))
    return fromEntry(exact, Math.abs(exact.duration - wanted.duration) <= SAME_VERSION);
  // The same song is often filed under another album.
  const found = await ask("search", {
    track_name: plainTitle(track.title),
    artist_name: track.artist,
  });
  const entries = Array.isArray(found) ? found.flatMap((v) => readEntry(v) ?? []) : [];
  return chooseEntry(exact ? [exact, ...entries] : entries, wanted);
}

/** Words written inside the file itself. */
async function fromFile(track: Track): Promise<Lyrics | null> {
  try {
    const { parseBlob } = await import("music-metadata");
    const { common } = await parseBlob(await getTrackFile(track), { skipCovers: true });
    for (const tag of common.lyrics ?? []) {
      const timed = (tag.syncText ?? [])
        .filter((line) => typeof line.timestamp === "number")
        .map((line) => ({ at: (line.timestamp as number) / 1000, text: line.text.trim() }));
      const text = tag.text ?? "";
      const lines = timed.length > 1 ? timed : parseLrc(text);
      const plain = lines.length > 0 ? lines.map((line) => line.text).join("\n") : text.trim();
      if (plain) return { lines, plain, instrumental: false, from: "file" };
    }
  } catch {
    // An unreadable file simply has no words to show.
  }
  return null;
}

/* ---------- kept on the device, so they are there without a connection ---------- */

interface LyricsDB extends DBSchema {
  lyrics: { key: string; value: { key: string; found: Lyrics | null; at: number } };
}
let opened: Promise<IDBPDatabase<LyricsDB>> | undefined;
const store = () =>
  (opened ??= openDB<LyricsDB>("onda-lyrics", 1, {
    upgrade: (db) => void db.createObjectStore("lyrics"),
  }));

/** A song without words is looked for again after a month: the archive keeps growing. */
const RETRY = 30 * 86_400_000;

/** The words of a track, or null when nobody has written them. */
export async function getLyrics(track: Track, online: boolean): Promise<Lyrics | null> {
  // Corrected titles are a new question.
  const key = [track.title, track.artist, Math.round(track.duration_seconds)].join("|");
  const db = await store().catch(() => null);
  const kept = await db?.get("lyrics", track.id).catch(() => undefined);
  if (kept?.key === key && kept.found) return kept.found;
  const own = await fromFile(track);
  if (own && own.lines.length > 0) return own;
  if (!online) return own;
  if (kept?.key === key && Date.now() - kept.at < RETRY) return own;
  let found: Lyrics | null;
  try {
    found = await fromArchive(track);
  } catch (error) {
    if (own) return own;
    throw error;
  }
  const best = found && (found.lines.length > 0 || !own) ? found : (own ?? found);
  await db?.put("lyrics", { key, found: best, at: Date.now() }, track.id).catch(() => undefined);
  return best;
}
