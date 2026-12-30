import type { Entry } from "@zip.js/zip.js";

import * as db from "@/lib/db";
import type { ArtistInfo, EditedField, PlayEvent, Playlist, PlayStat, Track } from "@/lib/db";
import { getTrackFile } from "@/lib/folder";
import { duplicateIndex } from "@/lib/music";
import { isNative, saveToDownloads } from "@/lib/native";
import { normalizeDiscover, songKey } from "@/lib/discover";
import { HANDED } from "@/lib/handed";
import { LOOK } from "@/lib/look";
import { LOVED_ARTISTS, normalizeLoved } from "@/lib/loved-artists";
import { SOUND_OUTPUTS } from "@/lib/output";
import { normalizePlaylistCovers, PLAYLIST_COVERS } from "@/lib/playlist-covers";
import { normalizeFolders, PLAYLIST_FOLDERS } from "@/lib/playlist-folders";
import { normalizeSmart } from "@/lib/smart";
import { normalizeCuts, SPINE_CUTS } from "@/lib/spine";

export const MANIFEST = "onda-backup.json";
/** Without a "save as" window the backup is split into files a phone can hold in memory. */
export const PART_BYTES = 150 * 1024 * 1024;

export type BackupKind = "full" | "info";

interface Manifest {
  app: "onda";
  version: 1;
  kind: BackupKind;
  created_at: number;
  tracks: Track[];
  playlists: Playlist[];
  artists: ArtistInfo[];
  plays: PlayStat[];
  history: PlayEvent[];
  settings: Record<string, unknown>;
}

export class BackupError extends Error {}

export type Progress = (done: number, total: number) => void;

export interface RestoreResult {
  added: number;
  updated: number;
  /** Tracks listed in the backup whose audio file is neither in it nor on this device. */
  missing: number;
  playlists: number;
}

/** Splits sizes into consecutive groups that stay under the limit; a larger item gets its own. */
export function planParts(sizes: readonly number[], limit: number): number[][] {
  const parts: number[][] = [];
  let current: number[] = [];
  let bytes = 0;
  sizes.forEach((size, i) => {
    if (current.length > 0 && bytes + size > limit) {
      parts.push(current);
      current = [];
      bytes = 0;
    }
    current.push(i);
    bytes += size;
  });
  if (current.length > 0) parts.push(current);
  return parts;
}

export function backupFileName(
  kind: BackupKind,
  date: Date,
  part?: { n: number; of: number },
): string {
  const day = date.toISOString().slice(0, 10);
  const base = kind === "full" ? `onda-backup-${day}` : `onda-informazioni-${day}`;
  if (!part || part.of <= 1) return `${base}.zip`;
  return `${base}-parte-${String(part.n).padStart(2, "0")}-di-${String(part.of).padStart(2, "0")}.zip`;
}

type SaveTarget = WritableStream<Uint8Array>;
type Picker = (options: {
  suggestedName: string;
  types: { description: string; accept: Record<string, string[]> }[];
}) => Promise<{ createWritable: () => Promise<SaveTarget> }>;

/**
 * Asks where to save one big file, where the browser can (computers and recent
 * Android). Returns null where it cannot, and rethrows when the listener cancels.
 */
export async function pickSaveTarget(name: string): Promise<SaveTarget | null> {
  const picker = (window as unknown as { showSaveFilePicker?: Picker }).showSaveFilePicker;
  if (typeof picker !== "function") return null;
  const handle = await picker({
    suggestedName: name,
    types: [{ description: "Backup di Onda", accept: { "application/zip": [".zip"] } }],
  });
  return handle.createWritable();
}

async function download(blob: Blob, name: string): Promise<void> {
  if (isNative) return saveToDownloads(blob, name);
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 120_000);
}

async function buildManifest(kind: BackupKind): Promise<Manifest> {
  const [
    tracks,
    playlists,
    artists,
    plays,
    sound,
    outputs,
    home,
    playback,
    discover,
    shelf,
    smart,
    ready,
    handed,
    lyrics,
    playlistCovers,
    folders,
    loved,
    cuts,
    look,
    history,
  ] = await Promise.all([
    db.listTracks(),
    db.listPlaylists(),
    db.listArtistInfo(),
    db.listPlays(),
    db.getSetting("sound"),
    db.getSetting(SOUND_OUTPUTS),
    db.getSetting("home"),
    db.getSetting("playback"),
    db.getSetting("discover"),
    db.getSetting("shelf"),
    db.getSetting("smart-playlists"),
    db.getSetting("ready-playlists"),
    db.getSetting(HANDED),
    db.getSetting("online-lyrics"),
    db.getSetting(PLAYLIST_COVERS),
    db.getSetting(PLAYLIST_FOLDERS),
    db.getSetting(LOVED_ARTISTS),
    db.getSetting(SPINE_CUTS),
    db.getSetting(LOOK),
    db.listHistory(),
  ]);
  return {
    app: "onda",
    version: 1,
    kind,
    created_at: Date.now(),
    // Where the files are means nothing on another device.
    tracks: tracks.map(({ path: _path, file_modified: _modified, ...track }) => track),
    playlists,
    artists,
    plays,
    history,
    settings: {
      ...(discover ? { discover } : {}),
      ...(shelf ? { shelf } : {}),
      ...(smart ? { "smart-playlists": smart } : {}),
      ...(ready ? { "ready-playlists": ready } : {}),
      ...(handed ? { [HANDED]: handed } : {}),
      ...(lyrics !== undefined ? { "online-lyrics": lyrics } : {}),
      ...(playlistCovers ? { [PLAYLIST_COVERS]: playlistCovers } : {}),
      ...(folders ? { [PLAYLIST_FOLDERS]: folders } : {}),
      ...(loved ? { [LOVED_ARTISTS]: loved } : {}),
      ...(cuts ? { [SPINE_CUTS]: cuts } : {}),
      ...(look ? { [LOOK]: look } : {}),
      ...(sound ? { sound } : {}),
      ...(outputs ? { [SOUND_OUTPUTS]: outputs } : {}),
      ...(home ? { home } : {}),
      ...(playback ? { playback } : {}),
    },
  };
}

interface Item {
  name: string;
  size: number;
  read: () => Promise<Blob | undefined>;
}

/** Writes the backup: into `target` as one file, or as downloads split in parts. */
export async function exportBackup(
  kind: BackupKind,
  target: SaveTarget | null,
  onProgress: Progress,
): Promise<{ parts: number }> {
  const zip = await import("@zip.js/zip.js");
  zip.configure({ useWebWorkers: false });
  const manifest = await buildManifest(kind);
  const manifestText = JSON.stringify(manifest);
  const coverIds = new Set<string>();
  for (const track of manifest.tracks) if (track.cover_id) coverIds.add(track.cover_id);
  for (const artist of manifest.artists) if (artist.image_id) coverIds.add(artist.image_id);
  const chosen = normalizePlaylistCovers(manifest.settings[PLAYLIST_COVERS]);
  for (const id of Object.values(chosen)) coverIds.add(id);

  const items: Item[] = [...coverIds].map((id) => ({
    name: `covers/${id}`,
    size: 100_000,
    read: () => db.getCover(id),
  }));
  if (kind === "full") {
    for (const track of manifest.tracks) {
      items.push({
        name: `files/${track.id}`,
        size: track.size_bytes,
        read: async () => {
          const file = await getTrackFile(track.id).catch(() => undefined);
          if (!file) {
            throw new BackupError(
              `Backup non completato: non riesco a leggere "${track.title}". Aggiorna la cartella della musica e riprova.`,
            );
          }
          return file;
        },
      });
    }
  }

  let done = 0;
  const addItems = async (
    writer: { add: (name: string, reader: unknown, options?: object) => Promise<unknown> },
    list: Item[],
  ) => {
    await writer.add(MANIFEST, new zip.TextReader(manifestText), { level: 0 });
    for (const item of list) {
      const blob = await item.read();
      if (blob) await writer.add(item.name, new zip.BlobReader(blob), { level: 0 });
      done++;
      onProgress(done, items.length);
    }
  };

  if (target) {
    const total = items.reduce((sum, item) => sum + item.size, 0);
    const writer = new zip.ZipWriter(target, { level: 0, zip64: total > 3.5e9 });
    await addItems(writer as never, items);
    await writer.close();
    return { parts: 1 };
  }

  const parts = planParts(
    items.map((item) => item.size),
    PART_BYTES,
  );
  if (parts.length === 0) parts.push([]);
  const now = new Date(manifest.created_at);
  for (const [n, indexes] of parts.entries()) {
    const writer = new zip.ZipWriter(new zip.BlobWriter("application/zip"), { level: 0 });
    await addItems(
      writer as never,
      indexes.flatMap((i) => items[i] ?? []),
    );
    const blob = await writer.close();
    await download(blob, backupFileName(kind, now, { n: n + 1, of: parts.length }));
  }
  return { parts: parts.length };
}

/* ---------- restore ---------- */

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown, fallback = "") =>
  typeof value === "string" ? value.slice(0, 300) : fallback;
const numberOr = <T>(value: unknown, fallback: T) =>
  typeof value === "number" && Number.isFinite(value) ? value : fallback;

const FIELDS = new Set<unknown>([
  "title",
  "artist",
  "album",
  "genres",
  "year",
  "track_no",
  "cover",
] satisfies EditedField[]);

function readTrack(value: unknown): Track | null {
  if (!isRecord(value)) return null;
  const id = value["id"];
  if (typeof id !== "string" || !id) return null;
  const genres = Array.isArray(value["genres"])
    ? (value["genres"] as unknown[]).filter((g): g is string => typeof g === "string")
    : [];
  const edited = Array.isArray(value["edited"])
    ? (value["edited"] as unknown[]).filter((f): f is EditedField => FIELDS.has(f))
    : [];
  return {
    id,
    title: text(value["title"]) || "Senza titolo",
    artist: text(value["artist"]),
    album: text(value["album"]),
    genres,
    duration_seconds: numberOr(value["duration_seconds"], 0),
    track_no: numberOr<number | null>(value["track_no"], null),
    year: numberOr<number | null>(value["year"], null),
    cover_id: typeof value["cover_id"] === "string" ? value["cover_id"] : null,
    cover_checked: value["cover_checked"] === true,
    mime_type: text(value["mime_type"]) || "audio/mpeg",
    size_bytes: numberOr(value["size_bytes"], 0),
    liked: value["liked"] === true,
    created_at: numberOr(value["created_at"], Date.now()),
    ...(edited.length > 0 ? { edited } : {}),
  };
}

/** The choices of the backup win, but what was made on this device since then stays. */
function mergeSetting(key: string, saved: unknown, here: unknown): unknown {
  if (here === undefined) return saved;
  if (key === "smart-playlists") {
    const back = normalizeSmart(saved);
    const ids = new Set(back.map((p) => p.id));
    return [...normalizeSmart(here).filter((p) => !ids.has(p.id)), ...back];
  }
  if (key === PLAYLIST_FOLDERS) {
    const back = normalizeFolders(saved);
    const ids = new Set(back.map((f) => f.id));
    // Read again as one list: a playlist that was moved in the meantime stays where it is now.
    const now = normalizeFolders(here);
    const added = back.map((f) => now.find((n) => n.id === f.id)?.playlists ?? []);
    const placed = new Set(now.flatMap((f) => f.playlists));
    return [
      ...back.map((f, i) => ({
        ...f,
        playlists: [...added[i]!, ...f.playlists.filter((p) => !placed.has(p))],
      })),
      ...now.filter((f) => !ids.has(f.id)),
    ];
  }
  if (key === LOVED_ARTISTS) return normalizeLoved([saved, here].flatMap(normalizeLoved));
  if (key === SPINE_CUTS) return { ...normalizeCuts(here), ...normalizeCuts(saved) };
  // A device met only here keeps its sound.
  if (key === SOUND_OUTPUTS && isRecord(saved) && isRecord(here)) return { ...here, ...saved };
  if (key === "ready-playlists" || key === HANDED) {
    return [...new Set([saved, here].flatMap((list) => (Array.isArray(list) ? list : [])))];
  }
  if (key === "discover") {
    const back = normalizeDiscover(saved);
    const now = normalizeDiscover(here);
    const newest = now.week >= back.week ? now : back;
    // Songs not recognised yet have ids below zero, given on each device: names tell them apart.
    const names = new Set(now.saved.map((s) => songKey(s.artist, s.title)));
    const saves = [...now.saved];
    let free = Math.min(0, ...now.saved.map((s) => s.id));
    for (const song of back.saved) {
      const name = songKey(song.artist, song.title);
      // Names in other alphabets leave nothing to compare: better twice than lost.
      if ((name !== "|" && names.has(name)) || now.saved.some((s) => s.id > 0 && s.id === song.id))
        continue;
      saves.push(song.id < 0 ? { ...song, id: --free } : song);
    }
    return {
      ...newest,
      saved: saves,
      proposed: [...new Set([...back.proposed, ...now.proposed])],
    };
  }
  return saved;
}

function readManifest(raw: string): {
  tracks: Track[];
  playlists: Playlist[];
  artists: ArtistInfo[];
  plays: PlayStat[];
  history: PlayEvent[];
  settings: Record<string, unknown>;
} {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new BackupError("Il backup è rovinato e non si legge.");
  }
  if (!isRecord(parsed) || parsed["app"] !== "onda" || !Array.isArray(parsed["tracks"])) {
    throw new BackupError("Questo file non è un backup di Onda.");
  }
  const list = (key: string) => (Array.isArray(parsed[key]) ? (parsed[key] as unknown[]) : []);
  const playlists = list("playlists").flatMap((p): Playlist[] => {
    if (!isRecord(p) || typeof p["id"] !== "string") return [];
    return [
      {
        id: p["id"],
        name: text(p["name"]) || "Playlist",
        created_at: numberOr(p["created_at"], Date.now()),
        trackIds: Array.isArray(p["trackIds"])
          ? (p["trackIds"] as unknown[]).filter((t): t is string => typeof t === "string")
          : [],
      },
    ];
  });
  const artists = list("artists").flatMap((a): ArtistInfo[] => {
    if (!isRecord(a) || typeof a["key"] !== "string") return [];
    return [
      {
        key: a["key"],
        name: text(a["name"]),
        image_id: typeof a["image_id"] === "string" ? a["image_id"] : null,
        bio: typeof a["bio"] === "string" ? a["bio"] : "",
        url: typeof a["url"] === "string" ? a["url"] : null,
        fans: numberOr<number | null>(a["fans"], null),
        fetched_at: numberOr(a["fetched_at"], Date.now()),
        ...(typeof a["deezer_id"] === "number" ? { deezer_id: a["deezer_id"] } : {}),
        ...(a["by_hand"] === true ? { by_hand: true } : {}),
      },
    ];
  });
  const plays = list("plays").flatMap((p): PlayStat[] => {
    if (!isRecord(p) || typeof p["id"] !== "string") return [];
    return [
      { id: p["id"], count: numberOr(p["count"], 0), last_played: numberOr(p["last_played"], 0) },
    ];
  });
  const history = list("history").flatMap((e): PlayEvent[] => {
    if (!isRecord(e) || typeof e["track_id"] !== "string") return [];
    const at = numberOr(e["at"], 0);
    return at > 0 ? [{ track_id: e["track_id"], at }] : [];
  });
  return {
    tracks: list("tracks").flatMap((t) => readTrack(t) ?? []),
    playlists,
    artists,
    plays,
    history,
    settings: isRecord(parsed["settings"]) ? parsed["settings"] : {},
  };
}

/**
 * Brings a backup back: tracks already on the device (same id or same recording)
 * get their saved information, the others are added when their audio is in the
 * chosen files. Nothing on the device is deleted.
 */
export async function restoreBackup(files: File[], onProgress: Progress): Promise<RestoreResult> {
  const zip = await import("@zip.js/zip.js");
  zip.configure({ useWebWorkers: false });
  const readers = files.map((file) => new zip.ZipReader(new zip.BlobReader(file)));
  try {
    const entries = new Map<string, Entry>();
    for (const reader of readers) {
      let list: Entry[];
      try {
        list = await reader.getEntries();
      } catch {
        throw new BackupError("Uno dei file scelti non è un backup di Onda.");
      }
      for (const entry of list)
        if (!entries.has(entry.filename)) entries.set(entry.filename, entry);
    }
    const readBlob = async (name: string, type: string): Promise<Blob | undefined> => {
      const entry = entries.get(name);
      if (!entry || entry.directory) return undefined;
      return entry.getData(new zip.BlobWriter(type));
    };
    const manifestEntry = entries.get(MANIFEST);
    if (!manifestEntry || manifestEntry.directory) {
      throw new BackupError("Questo file non è un backup di Onda.");
    }
    const manifest = readManifest(await manifestEntry.getData(new zip.TextWriter()));

    const covers = new Set(await db.listCoverIds());
    const ensureCover = async (id: string | null): Promise<string | null> => {
      if (!id) return null;
      if (covers.has(id)) return id;
      const blob = await readBlob(`covers/${id}`, "image/jpeg");
      if (!blob) return null;
      await db.putCoverAs(id, blob);
      covers.add(id);
      return id;
    };

    const local = await db.listTracks();
    const localById = new Map(local.map((t) => [t.id, t]));
    const index = duplicateIndex(local);
    const idMap = new Map<string, string>();
    const result: RestoreResult = { added: 0, updated: 0, missing: 0, playlists: 0 };

    for (const [i, saved] of manifest.tracks.entries()) {
      onProgress(i + 1, manifest.tracks.length);
      const match = localById.get(saved.id) ?? index.find(saved);
      const coverId = await ensureCover(saved.cover_id);
      if (match) {
        idMap.set(saved.id, match.id);
        await db.editTracks([match.id], {
          title: saved.title,
          artist: saved.artist,
          album: saved.album,
          genres: saved.genres ?? [],
          track_no: saved.track_no,
          year: saved.year,
          liked: match.liked || saved.liked,
          ...(coverId ? { cover_id: coverId, cover_checked: true } : {}),
        });
        // Corrected by hand once, never overwritten by the file, on this device too.
        const edited = [
          ...new Set([...((await db.getTrack(match.id))?.edited ?? []), ...(saved.edited ?? [])]),
        ];
        if (edited.length > 0) await db.patchTracks([match.id], { edited });
        result.updated++;
        continue;
      }
      const audio = await readBlob(`files/${saved.id}`, saved.mime_type);
      if (!audio) {
        result.missing++;
        continue;
      }
      const track: Track = {
        ...saved,
        cover_id: coverId,
        cover_checked: coverId !== null && saved.cover_checked,
        size_bytes: audio.size,
      };
      await db.addTrack(track, audio);
      localById.set(track.id, track);
      index.add(track);
      idMap.set(saved.id, track.id);
      result.added++;
    }

    const mapIds = (ids: string[]) => [...new Set(ids.flatMap((id) => idMap.get(id) ?? []))];
    const existing = new Map((await db.listPlaylists()).map((p) => [p.id, p]));
    for (const saved of manifest.playlists) {
      const ids = mapIds(saved.trackIds);
      const current = existing.get(saved.id);
      await db.putPlaylist(
        current
          ? { ...current, trackIds: [...new Set([...current.trackIds, ...ids])] }
          : { ...saved, trackIds: ids },
      );
      result.playlists++;
    }

    const knownArtists = new Map((await db.listArtistInfo()).map((a) => [a.key, a]));
    for (const artist of manifest.artists) {
      // What the listener chose wins over what was found online.
      const known = knownArtists.get(artist.key);
      if (known && (known.by_hand || !artist.by_hand)) continue;
      await db.putArtistInfo({ ...artist, image_id: await ensureCover(artist.image_id) });
    }

    await db.mergePlays(
      manifest.plays.flatMap((p) => {
        const id = idMap.get(p.id);
        return id ? [{ ...p, id }] : [];
      }),
    );
    await db.mergeHistory(
      manifest.history.flatMap((e) => {
        const id = idMap.get(e.track_id);
        return id ? [{ track_id: id, at: e.at }] : [];
      }),
    );
    for (const key of [
      "sound",
      SOUND_OUTPUTS,
      "home",
      "playback",
      "discover",
      "shelf",
      "smart-playlists",
      "ready-playlists",
      HANDED,
      "online-lyrics",
      PLAYLIST_FOLDERS,
      LOVED_ARTISTS,
      LOOK,
    ]) {
      const saved = manifest.settings[key];
      if (saved === undefined) continue;
      await db.setSetting(key, mergeSetting(key, saved, await db.getSetting(key)));
    }
    const chosen = normalizePlaylistCovers(manifest.settings[PLAYLIST_COVERS]);
    for (const [playlist, picture] of Object.entries(chosen)) {
      const coverId = await ensureCover(picture);
      if (coverId) await db.setPlaylistCover(playlist, coverId);
    }
    return result;
  } finally {
    await Promise.all(readers.map((reader) => reader.close().catch(() => undefined)));
  }
}
