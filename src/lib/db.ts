import { openDB, type DBSchema, type IDBPDatabase } from "idb";

import { normalizePlaylistCovers, PLAYLIST_COVERS } from "@/lib/playlist-covers";

export interface Track {
  id: string;
  title: string;
  artist: string;
  album: string;
  /** Optional for tracks imported before genre support. */
  genres?: string[];
  duration_seconds: number;
  track_no: number | null;
  year: number | null;
  /** Key of the picture in the covers store. */
  cover_id: string | null;
  /** True once an online cover search has run for this track. */
  cover_checked: boolean;
  mime_type: string;
  size_bytes: number;
  liked: boolean;
  created_at: number;
  /** Where the file is inside the music folder. Tracks without it are copies kept in this app. */
  path?: string;
  /** Date of the file when its information was last read. */
  file_modified?: number;
  /** Beats in a minute, once listened for; 0 when none were heard. */
  bpm?: number;
  /** How loud it was recorded, in LUFS, once listened to. */
  loud?: number;
  /** How much goes on in it, to compare it with the others. */
  energy?: number;
  /** Where the catalogue puts it on its record, once looked for. */
  listed?: Listed;
  /** Information the listener corrected by hand: the file never overwrites it. */
  edited?: EditedField[];
}

/** The place of a song on a record; no number when the record is not in the catalogue. */
export interface Listed {
  /** The names it was looked for with. */
  for: string;
  no: number | null;
  disc: number;
  at: number;
}

export type EditedField = "title" | "artist" | "album" | "genres" | "year" | "track_no" | "cover";

/** What the tags of a file say about it. */
export type FileInfo = Pick<
  Track,
  | "title"
  | "artist"
  | "album"
  | "duration_seconds"
  | "track_no"
  | "year"
  | "mime_type"
  | "size_bytes"
> & { genres: string[]; cover_id: string | null };

export interface Playlist {
  id: string;
  name: string;
  created_at: number;
  trackIds: string[];
}

export interface ArtistInfo {
  key: string;
  name: string;
  image_id: string | null;
  bio: string;
  url: string | null;
  fans: number | null;
  fetched_at: number;
  /** Who it is in the Deezer catalogue, once told from its namesakes; 0 when it is not there. */
  deezer_id?: number;
  /** True once the listener chose the artist or the photo: nothing found online replaces it. */
  by_hand?: boolean;
}

/** One listen, kept for the listening history. */
export interface PlayEvent {
  track_id: string;
  at: number;
}

export interface PlayStat {
  /** Track id. */
  id: string;
  count: number;
  last_played: number;
}

interface OndaDB extends DBSchema {
  tracks: { key: string; value: Track };
  files: { key: string; value: Blob };
  covers: { key: string; value: Blob };
  playlists: { key: string; value: Playlist };
  artists: { key: string; value: ArtistInfo };
  settings: { key: string; value: unknown };
  plays: { key: string; value: PlayStat };
  history: { key: number; value: PlayEvent };
}

let dbPromise: Promise<IDBPDatabase<OndaDB>> | undefined;

function getDb(): Promise<IDBPDatabase<OndaDB>> {
  if (typeof indexedDB === "undefined") {
    return Promise.reject(new Error("Questo browser non permette di salvare i brani."));
  }
  dbPromise ??= openDB<OndaDB>("onda", 3, {
    upgrade(db, oldVersion) {
      if (oldVersion < 1) {
        db.createObjectStore("tracks", { keyPath: "id" });
        db.createObjectStore("files");
        db.createObjectStore("covers");
        db.createObjectStore("playlists", { keyPath: "id" });
        db.createObjectStore("artists", { keyPath: "key" });
      }
      if (oldVersion < 2) {
        db.createObjectStore("settings");
        db.createObjectStore("plays", { keyPath: "id" });
      }
      if (oldVersion < 3) db.createObjectStore("history", { autoIncrement: true });
    },
  });
  return dbPromise;
}

/* ---------- tracks ---------- */

export async function listTracks(): Promise<Track[]> {
  const db = await getDb();
  const all = await db.getAll("tracks");
  // Read missing genre tags from the original local file, once per legacy track.
  for (const track of all) {
    if (track.genres !== undefined) continue;
    let genres: string[] = [];
    const file = await db.get("files", track.id);
    if (file) {
      try {
        const { parseBlob } = await import("music-metadata");
        const metadata = await parseBlob(file, { skipCovers: true });
        genres = (metadata.common.genres ?? [])
          .map((genre) => genre.trim().slice(0, 300))
          .filter(Boolean);
      } catch {
        // Unreadable tags do not prevent listening to the file.
      }
    }
    track.genres = genres;
    await db.put("tracks", track);
  }
  return all.sort((a, b) => b.created_at - a.created_at || a.id.localeCompare(b.id));
}

export async function addTrack(track: Track, file: Blob): Promise<void> {
  const db = await getDb();
  const tx = db.transaction(["tracks", "files"], "readwrite");
  await Promise.all([
    tx.objectStore("files").put(file, track.id),
    tx.objectStore("tracks").put(track),
    tx.done,
  ]);
}

/** The copy of a track kept in this app; tracks of the music folder have none. */
export async function getStoredFile(id: string): Promise<Blob | undefined> {
  const db = await getDb();
  return db.get("files", id);
}

export async function getTrack(id: string): Promise<Track | undefined> {
  const db = await getDb();
  return db.get("tracks", id);
}

/** Adds a track that stays in the music folder: only its information is saved. */
export async function addFolderTrack(track: Track & { path: string }): Promise<void> {
  const db = await getDb();
  await db.put("tracks", track);
}

const EDITABLE = ["title", "artist", "album", "genres", "year", "track_no"] as const;
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** Saves corrections made by the listener, remembering which fields they touched. */
export async function editTracks(ids: string[], patch: Partial<Omit<Track, "id">>): Promise<void> {
  const db = await getDb();
  const tx = db.transaction("tracks", "readwrite");
  for (const id of ids) {
    const current = await tx.store.get(id);
    if (!current) continue;
    const touched = EDITABLE.filter((f) => f in patch && !same(patch[f], current[f]));
    const edited = [...new Set([...(current.edited ?? []), ...touched])];
    await tx.store.put({ ...current, ...patch, ...(edited.length > 0 ? { edited } : {}) });
  }
  await tx.done;
}

/**
 * Brings a track up to date with its file, leaving alone what the listener corrected.
 * A track that was a copy keeps its own information and stops being a copy: whatever
 * differs from the file counts as a correction.
 */
export async function linkTrackToFile(
  id: string,
  file: { path: string; modified: number },
  info: FileInfo,
): Promise<void> {
  const db = await getDb();
  const tx = db.transaction(["tracks", "files"], "readwrite");
  const store = tx.objectStore("tracks");
  const current = await store.get(id);
  let oldCover: string | null = null;
  if (current) {
    const edited = new Set(current.edited ?? []);
    if (current.path === undefined) {
      for (const field of EDITABLE) if (!same(current[field], info[field])) edited.add(field);
    }
    const next: Track = {
      ...current,
      path: file.path,
      file_modified: file.modified,
      duration_seconds: info.duration_seconds,
      mime_type: info.mime_type,
      size_bytes: info.size_bytes,
      edited: [...edited],
    };
    if (!edited.has("title")) next.title = info.title;
    if (!edited.has("artist")) next.artist = info.artist;
    if (!edited.has("album")) next.album = info.album;
    if (!edited.has("genres")) next.genres = info.genres;
    if (!edited.has("year")) next.year = info.year;
    if (!edited.has("track_no")) next.track_no = info.track_no;
    if (!edited.has("cover") && info.cover_id && info.cover_id !== current.cover_id) {
      oldCover = current.cover_id;
      next.cover_id = info.cover_id;
      next.cover_checked = true;
    }
    await store.put(next);
    await tx.objectStore("files").delete(id);
  }
  await tx.done;
  if (oldCover) await dropCoverIfUnused(oldCover);
}

export async function patchTracks(ids: string[], patch: Partial<Omit<Track, "id">>): Promise<void> {
  const db = await getDb();
  const tx = db.transaction("tracks", "readwrite");
  for (const id of ids) {
    const current = await tx.store.get(id);
    if (current) await tx.store.put({ ...current, ...patch });
  }
  await tx.done;
}

export async function deleteTracks(ids: string[]): Promise<void> {
  for (const id of ids) await deleteTrack(id);
}

export async function deleteTrack(id: string): Promise<void> {
  const db = await getDb();
  const tx = db.transaction(["tracks", "files", "playlists", "plays"], "readwrite");
  const track = await tx.objectStore("tracks").get(id);
  await tx.objectStore("tracks").delete(id);
  await tx.objectStore("plays").delete(id);
  await tx.objectStore("files").delete(id);
  const lists = await tx.objectStore("playlists").getAll();
  for (const list of lists) {
    if (!list.trackIds.includes(id)) continue;
    await tx
      .objectStore("playlists")
      .put({ ...list, trackIds: list.trackIds.filter((t) => t !== id) });
  }
  await tx.done;
  if (track?.cover_id) await dropCoverIfUnused(track.cover_id);
}

/* ---------- covers ---------- */

const coverUrls = new Map<string, string>();

async function sha256Hex(blob: Blob): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Stores a picture once (same picture, same key) and returns its key. */
export async function putCover(blob: Blob): Promise<string> {
  const id = await sha256Hex(blob);
  const db = await getDb();
  await db.put("covers", blob, id);
  return id;
}

export async function getCover(id: string): Promise<Blob | undefined> {
  const db = await getDb();
  return db.get("covers", id);
}

export async function listCoverIds(): Promise<string[]> {
  const db = await getDb();
  return db.getAllKeys("covers");
}

/** Stores a picture under a key that is already known (restoring a backup). */
export async function putCoverAs(id: string, blob: Blob): Promise<void> {
  const db = await getDb();
  await db.put("covers", blob, id);
}

/** Gives the same picture (or none) to several tracks and drops the pictures nobody uses any more. */
export async function setCover(trackIds: string[], picture: Blob | null): Promise<string | null> {
  const db = await getDb();
  const before = new Set<string>();
  for (const id of trackIds) {
    const track = await db.get("tracks", id);
    if (track?.cover_id) before.add(track.cover_id);
  }
  const coverId = picture && (await putCover(picture));
  const tx = db.transaction("tracks", "readwrite");
  for (const id of trackIds) {
    const track = await tx.store.get(id);
    if (!track) continue;
    const edited = [...new Set<EditedField>([...(track.edited ?? []), "cover"])];
    await tx.store.put({ ...track, cover_id: coverId, cover_checked: true, edited });
  }
  await tx.done;
  for (const old of before) if (old !== coverId) await dropCoverIfUnused(old);
  return coverId;
}

async function dropCoverIfUnused(coverId: string): Promise<void> {
  const db = await getDb();
  const [tracks, artists] = await Promise.all([db.getAll("tracks"), db.getAll("artists")]);
  if (tracks.some((t) => t.cover_id === coverId)) return;
  if (artists.some((a) => a.image_id === coverId)) return;
  const chosen = normalizePlaylistCovers(await db.get("settings", PLAYLIST_COVERS));
  if (Object.values(chosen).includes(coverId)) return;
  await db.delete("covers", coverId);
  const url = coverUrls.get(coverId);
  if (url) {
    URL.revokeObjectURL(url);
    coverUrls.delete(coverId);
  }
}

/** Gives a playlist a picture, or takes back its own when there is none. */
export async function setPlaylistCover(id: string, coverId: string | null): Promise<void> {
  const db = await getDb();
  const tx = db.transaction("settings", "readwrite");
  const covers = normalizePlaylistCovers(await tx.store.get(PLAYLIST_COVERS));
  const old = covers[id];
  if (coverId) covers[id] = coverId;
  else delete covers[id];
  await tx.store.put(covers, PLAYLIST_COVERS);
  await tx.done;
  if (old && old !== coverId) await dropCoverIfUnused(old);
}

/** Links for every stored picture, keyed by cover key. A link stays the same once made. */
export async function listCoverUrls(): Promise<Record<string, string>> {
  const db = await getDb();
  const keys = await db.getAllKeys("covers");
  for (const key of keys) {
    if (coverUrls.has(key)) continue;
    const blob = await db.get("covers", key);
    if (blob) coverUrls.set(key, URL.createObjectURL(blob));
  }
  return Object.fromEntries(coverUrls);
}

/* ---------- playlists ---------- */

export async function listPlaylists(): Promise<Playlist[]> {
  const db = await getDb();
  const all = await db.getAll("playlists");
  return all.sort((a, b) => b.created_at - a.created_at);
}

export async function createPlaylist(name: string, trackIds: string[] = []): Promise<Playlist> {
  const db = await getDb();
  const playlist: Playlist = {
    id: crypto.randomUUID(),
    name,
    created_at: Date.now(),
    trackIds,
  };
  await db.put("playlists", playlist);
  return playlist;
}

async function editPlaylist(id: string, edit: (p: Playlist) => Playlist): Promise<void> {
  const db = await getDb();
  const tx = db.transaction("playlists", "readwrite");
  const current = await tx.store.get(id);
  if (current) await tx.store.put(edit(current));
  await tx.done;
}

export const renamePlaylist = (id: string, name: string) =>
  editPlaylist(id, (p) => ({ ...p, name }));

export const addToPlaylist = (id: string, trackIds: string[]) =>
  editPlaylist(id, (p) => ({
    ...p,
    trackIds: [...p.trackIds, ...trackIds.filter((t) => !p.trackIds.includes(t))],
  }));

export const removeFromPlaylist = (id: string, trackId: string) =>
  editPlaylist(id, (p) => ({ ...p, trackIds: p.trackIds.filter((t) => t !== trackId) }));

export const orderPlaylist = (id: string, trackIds: string[]) =>
  editPlaylist(id, (playlist) => {
    // Songs that came in the meantime stay, at the end.
    const known = new Set(trackIds);
    return {
      ...playlist,
      trackIds: [...trackIds, ...playlist.trackIds.filter((track) => !known.has(track))],
    };
  });

export async function putPlaylist(playlist: Playlist): Promise<void> {
  const db = await getDb();
  await db.put("playlists", playlist);
}

export async function deletePlaylist(id: string): Promise<void> {
  const db = await getDb();
  await db.delete("playlists", id);
}

/* ---------- artists ---------- */

export const artistKey = (name: string) => name.trim().toLowerCase();

export async function listArtistInfo(): Promise<ArtistInfo[]> {
  const db = await getDb();
  return db.getAll("artists");
}

export async function getArtistInfo(key: string): Promise<ArtistInfo | undefined> {
  const db = await getDb();
  return db.get("artists", key);
}

export async function putArtistInfo(info: ArtistInfo): Promise<void> {
  const db = await getDb();
  const old = (await db.get("artists", info.key))?.image_id;
  await db.put("artists", info);
  if (old && old !== info.image_id) await dropCoverIfUnused(old);
}

/* ---------- settings and listening history ---------- */

export async function getSetting(key: string): Promise<unknown> {
  const db = await getDb();
  return db.get("settings", key);
}

/** How many times each setting was written since the app opened. */
const written = new Map<string, number>();
export const timesWritten = (key: string) => written.get(key) ?? 0;

export async function setSetting(key: string, value: unknown): Promise<void> {
  written.set(key, timesWritten(key) + 1);
  const db = await getDb();
  await db.put("settings", value, key);
}

export async function listPlays(): Promise<PlayStat[]> {
  const db = await getDb();
  return db.getAll("plays");
}

/** The history keeps the latest listens only, so it never grows without end. */
export const HISTORY_LIMIT = 2000;

export async function recordPlay(id: string, at: number = Date.now()): Promise<void> {
  const db = await getDb();
  const tx = db.transaction(["plays", "history"], "readwrite");
  const plays = tx.objectStore("plays");
  const current = await plays.get(id);
  await plays.put({ id, count: (current?.count ?? 0) + 1, last_played: at });
  const history = tx.objectStore("history");
  await history.add({ track_id: id, at });
  let extra = (await history.count()) - HISTORY_LIMIT;
  let cursor = extra > 0 ? await history.openCursor() : null;
  while (cursor && extra > 0) {
    await cursor.delete();
    extra--;
    cursor = await cursor.continue();
  }
  await tx.done;
}

/** Every remembered listen, newest first. */
export async function listHistory(): Promise<PlayEvent[]> {
  const db = await getDb();
  return (await db.getAll("history")).sort((a, b) => b.at - a.at);
}

/** Adds the listens of a backup that this device does not have yet. */
export async function mergeHistory(events: PlayEvent[]): Promise<void> {
  const db = await getDb();
  const tx = db.transaction("history", "readwrite");
  const known = new Set((await tx.store.getAll()).map((e) => `${e.track_id}:${e.at}`));
  const fresh = [...events].sort((a, b) => a.at - b.at).slice(-HISTORY_LIMIT);
  for (const event of fresh) {
    const key = `${event.track_id}:${event.at}`;
    if (known.has(key)) continue;
    known.add(key);
    await tx.store.add({ track_id: event.track_id, at: event.at });
  }
  await tx.done;
}

/** Merges listening history from a backup, keeping the higher numbers. */
export async function mergePlays(stats: PlayStat[]): Promise<void> {
  const db = await getDb();
  const tx = db.transaction("plays", "readwrite");
  for (const stat of stats) {
    const current = await tx.store.get(stat.id);
    await tx.store.put({
      id: stat.id,
      count: Math.max(current?.count ?? 0, stat.count),
      last_played: Math.max(current?.last_played ?? 0, stat.last_played),
    });
  }
  await tx.done;
}

/* ---------- what the devices of an account share: see sync.ts ---------- */

export interface SharedStores {
  tracks: Track[];
  playlists: Playlist[];
  plays: PlayStat[];
  history: PlayEvent[];
  settings: Record<string, unknown>;
}

export interface SharedChanges {
  tracks: Track[];
  playlists: Playlist[];
  gonePlaylists: string[];
  plays: PlayStat[];
  /** The whole history, oldest first; null to leave it as it is. */
  history: PlayEvent[] | null;
  settings: Record<string, unknown>;
}

/** Reads these stores and writes the changes at once: nothing can happen in between. */
export async function changeShared<T extends { changes: SharedChanges }>(
  settings: readonly string[],
  work: (stores: SharedStores) => T,
): Promise<T> {
  const db = await getDb();
  const tx = db.transaction(["tracks", "playlists", "plays", "history", "settings"], "readwrite");
  const [tracks, playlists, plays, history, ...values] = await Promise.all([
    tx.objectStore("tracks").getAll(),
    tx.objectStore("playlists").getAll(),
    tx.objectStore("plays").getAll(),
    tx.objectStore("history").getAll(),
    ...settings.map((key) => tx.objectStore("settings").get(key)),
  ]);
  let result: T;
  try {
    result = work({
      tracks,
      playlists,
      plays,
      history,
      settings: Object.fromEntries(settings.map((key, i) => [key, values[i]])),
    });
  } catch (error) {
    tx.abort();
    await tx.done.catch(() => undefined);
    throw error;
  }
  const { changes } = result;
  const writes: Promise<unknown>[] = [
    ...changes.tracks.map((t) => tx.objectStore("tracks").put(t)),
    ...changes.playlists.map((p) => tx.objectStore("playlists").put(p)),
    ...changes.gonePlaylists.map((id) => tx.objectStore("playlists").delete(id)),
    ...changes.plays.map((p) => tx.objectStore("plays").put(p)),
    ...Object.entries(changes.settings).map(([k, v]) => tx.objectStore("settings").put(v, k)),
  ];
  if (changes.history) {
    writes.push(tx.objectStore("history").clear());
    writes.push(...changes.history.map((e) => tx.objectStore("history").add(e)));
  }
  await Promise.all([...writes, tx.done]);
  return result;
}
