import { addFolderTrack, getStoredFile, linkTrackToFile, listTracks, type Track } from "@/lib/db";
import { getHidden, rememberFiles, type FsDir, type FsFile } from "@/lib/folder";
import { hasAudioName, isLeftover } from "@/lib/audio-types";
import { newTrack, readAudioFile, saveCover, type ReadTrack } from "@/lib/import";
import { duplicateIndex } from "@/lib/music";

export interface FolderFile {
  path: string;
  file: File;
}

export interface Walk {
  files: FolderFile[];
  /** Files and subfolders that could not be opened. */
  unreadable: number;
  /** True when there is nothing at all inside, not even other files. */
  empty: boolean;
}

/** How many files are opened at the same time. */
const AT_ONCE = 6;

async function each<T>(
  items: readonly T[],
  work: (item: T) => Promise<void>,
  atOnce = AT_ONCE,
): Promise<void> {
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const item = items[next++];
      if (item !== undefined) await work(item);
    }
  };
  await Promise.all(Array.from({ length: Math.min(atOnce, items.length) }, worker));
}

/** Every music file in the folder and its subfolders, in path order. */
export async function walkFolder(root: FsDir, atOnce = AT_ONCE): Promise<Walk> {
  const found: { path: string; handle: FsFile }[] = [];
  const files: FolderFile[] = [];
  let unreadable = 0;
  let empty = true;
  const list = async (dir: FsDir, prefix: string): Promise<void> => {
    try {
      for await (const handle of dir.values()) {
        // A name the computer cannot read comes out empty, and a folder like that holds itself.
        if (!handle.name) {
          unreadable++;
          continue;
        }
        if (isLeftover(handle.name)) continue;
        empty = false;
        const path = prefix + handle.name;
        if (handle.kind === "directory") await list(handle, `${path}/`);
        else if (hasAudioName(handle.name)) found.push({ path, handle });
      }
    } catch (error) {
      if (!prefix) throw error;
      unreadable++;
    }
  };
  await list(root, "");
  await each(
    found,
    async ({ path, handle }) => {
      try {
        files.push({ path, file: await handle.getFile() });
      } catch {
        unreadable++;
      }
    },
    atOnce,
  );
  files.sort((a, b) => a.path.localeCompare(b.path, "it", { numeric: true }));
  return { files, unreadable, empty };
}

export interface SyncReport {
  /** Music files found in the folder. */
  found: number;
  added: number;
  changed: number;
  moved: number;
  /** Tracks that were copies in the app and are now read from the folder. */
  linked: number;
  /** Files that could not be read: they are tried again next time. */
  unreadable: number;
  empty: boolean;
  /** Tracks whose file is gone. Empty when the look at the folder was not complete. */
  missing: Track[];
}

const nameOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);

async function sameBytes(a: Blob, b: Blob): Promise<boolean> {
  if (a.size !== b.size) return false;
  const [x, y] = await Promise.all([a.arrayBuffer(), b.arrayBuffer()]);
  const left = new Uint8Array(x);
  const right = new Uint8Array(y);
  return left.every((byte, i) => byte === right[i]);
}

/**
 * Brings the library in step with the folder: adds new files, reads corrected ones again
 * and follows moved ones, all on the same track so likes and playlists stay. It never
 * changes the folder and removes nothing: missing tracks are only reported.
 */
export async function syncFolder(
  root: FsDir,
  onProgress: (done: number, total: number) => void = () => undefined,
  /** Leaves the storage free for the music that is playing. */
  gentle = false,
): Promise<SyncReport> {
  const walk = await walkFolder(root, gentle ? 2 : AT_ONCE);
  rememberFiles(walk.files);
  const hidden = await getHidden();
  const tracks = await listTracks();
  const byPath = new Map(tracks.flatMap((t) => (t.path === undefined ? [] : [[t.path, t]])));
  const present = new Set(walk.files.map((f) => f.path));
  // An empty folder is what is left in the place of a disk that was taken away.
  const complete = walk.unreadable === 0 && !walk.empty;
  /** Tracks without a file: a "new" file may be one of these after a move. */
  const lost = new Set(
    complete ? tracks.filter((t) => t.path !== undefined && !present.has(t.path)) : [],
  );
  const copies = new Set(tracks.filter((t) => t.path === undefined));
  const firstTime = byPath.size === 0;

  const report: SyncReport = {
    found: walk.files.length,
    added: 0,
    changed: 0,
    moved: 0,
    linked: 0,
    unreadable: walk.unreadable,
    empty: walk.empty,
    missing: [],
  };

  /** Earlier versions read "AC/DC" as "AC": its folder, "AC_DC", tells that a piece is missing. */
  const cutShort = (track: Track) =>
    track.artist !== "" && !!track.path?.split("/").some((p) => p.startsWith(`${track.artist}_`));

  const todo = walk.files.filter(({ path, file }) => {
    if (hidden.has(path)) return false;
    const track = byPath.get(path);
    return (
      !track ||
      track.size_bytes !== file.size ||
      track.file_modified !== file.lastModified ||
      cutShort(track)
    );
  });

  const take = (pool: Set<Track>, track: Track | undefined) => {
    if (track) pool.delete(track);
    return track;
  };
  /** The same file somewhere else: same size, and same date or same name. */
  const findMoved = ({ path, file }: FolderFile) => {
    const near = [...lost].filter((t) => t.size_bytes === file.size);
    return (
      near.find(
        (t) => t.file_modified === file.lastModified && nameOf(t.path ?? "") === nameOf(path),
      ) ??
      near.find((t) => t.file_modified === file.lastModified) ??
      near.find((t) => nameOf(t.path ?? "") === nameOf(path))
    );
  };
  /** A file moved and corrected at once: recognised by what it says. */
  const findRenamed = ({ info }: ReadTrack) =>
    duplicateIndex([...lost].map((t) => ({ ...t, album: "" }))).find({ ...info, album: "" })?.id;

  let done = 0;
  const handle = async (entry: FolderFile) => {
    const { path, file } = entry;
    try {
      if (file.size === 0) throw new Error("empty file");
      // A file can be listed and still refuse to open: then its track must stay as it is.
      await file.slice(0, 16).arrayBuffer();
      const existing = byPath.get(path);
      let moved = existing ? undefined : take(lost, findMoved(entry));
      let copy: Track | undefined;
      const read = await readAudioFile(file);
      if (!existing && !moved) {
        const id = findRenamed(read);
        moved = take(
          lost,
          [...lost].find((t) => t.id === id),
        );
      }
      if (!existing && !moved && copies.size > 0) {
        copy = take(copies, duplicateIndex([...copies]).find(read.info));
        if (copy && copy.size_bytes === file.size) {
          // The copy is dropped only once the original has been read whole and is the same.
          const stored = await getStoredFile(copy.id);
          if (stored && !(await sameBytes(stored, file))) {
            copies.add(copy);
            copy = undefined;
          }
        } else if (copy) await file.arrayBuffer();
      }
      const info = { ...read.info, cover_id: await saveCover(read.picture) };
      const track = existing ?? moved ?? copy;
      if (track) {
        await linkTrackToFile(track.id, { path, modified: file.lastModified }, info);
        if (existing) report.changed++;
        else if (moved) report.moved++;
        else report.linked++;
      } else {
        // The first time, "added recently" follows the dates of the files.
        const at = firstTime ? Math.min(file.lastModified, Date.now()) : Date.now();
        await addFolderTrack({ ...newTrack(info, at), path, file_modified: file.lastModified });
        report.added++;
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === "QuotaExceededError") throw error;
      report.unreadable++;
    }
    onProgress(++done, todo.length);
  };

  // Files that may be a known track go one at a time, so two of them never claim the same one.
  if (lost.size > 0 || copies.size > 0) for (const entry of todo) await handle(entry);
  else await each(todo, handle);

  if (complete && report.unreadable === 0) report.missing = [...lost];
  return report;
}

/** A few deleted files are followed at once; many at a time may be a mistake, so ask. */
export const shouldAskBeforeRemoving = (missing: number, total: number) => missing > total * 0.1;
