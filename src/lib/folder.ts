import { useSyncExternalStore } from "react";

import { getSetting, getStoredFile, getTrack, setSetting, type Track } from "@/lib/db";
import { forgetNativeFiles, isNative, NativeDir } from "@/lib/native";

/** The parts of the browser's folder access this app relies on. It only ever reads. */
export interface FsFile {
  kind: "file";
  name: string;
  getFile(): Promise<File>;
}
export interface FsDir {
  kind: "directory";
  name: string;
  values(): AsyncIterable<FsFile | FsDir>;
  getDirectoryHandle(name: string): Promise<FsDir>;
  getFileHandle(name: string): Promise<FsFile>;
  queryPermission?(options: { mode: "read" }): Promise<PermissionState>;
  requestPermission?(options: { mode: "read" }): Promise<PermissionState>;
}

/** The browser wants a tap from the listener before it opens the folder again. */
export class FolderLockedError extends Error {}
/** The file was moved, renamed or deleted since the last look at the folder. */
export class FileMissingError extends Error {}

const FOLDER_KEY = "musicFolder";
const HIDDEN_KEY = "musicFolderHidden";

export interface FolderState {
  name: string | null;
  /** True when a tap is needed before the folder can be read again. */
  locked: boolean;
}

let folder: FsDir | null = null;
let loaded: Promise<void> | null = null;
let state: FolderState = { name: null, locked: false };
const listeners = new Set<() => void>();

function publish(next: FolderState) {
  if (next.name === state.name && next.locked === state.locked) return;
  state = next;
  listeners.forEach((listener) => listener());
}

export function useFolder(): FolderState {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    () => state,
  );
}

/** True when the browser lets the listener hand over a folder to read. */
export function canPickFolder(): boolean {
  return !isNative && typeof window !== "undefined" && "showDirectoryPicker" in window;
}

export async function pickFolder(): Promise<FsDir> {
  const pick = (window as unknown as { showDirectoryPicker(o?: object): Promise<FsDir> })
    .showDirectoryPicker;
  return pick.call(window, { id: "onda-music", mode: "read", startIn: "music" });
}

/** The folder chosen on this device, if any. */
export async function getFolder(): Promise<FsDir | null> {
  loaded ??= (async () => {
    // The app always reads the phone's Music folder: there is nothing to choose.
    if (isNative) folder = new NativeDir();
    if (folder) return publish({ name: folder.name, locked: state.locked });
    const saved = (await getSetting(FOLDER_KEY).catch(() => undefined)) as FsDir | undefined;
    if (!folder && saved?.kind === "directory" && typeof saved.values === "function")
      folder = saved;
    if (folder) publish({ name: folder.name, locked: state.locked });
  })();
  await loaded;
  return folder;
}

/** Remembers the folder on this device only: it means nothing on another one. */
export async function rememberFolder(dir: FsDir): Promise<void> {
  folder = dir;
  loaded = Promise.resolve();
  places.clear();
  opened.clear();
  publish({ name: dir.name, locked: false });
  await setSetting(FOLDER_KEY, dir).catch(() => undefined);
}

/** Checks that the folder can be read; with `ask`, right after a tap, asks the listener. */
export async function folderAllowed(dir: FsDir, ask: boolean): Promise<boolean> {
  let allowed = false;
  try {
    allowed =
      !dir.queryPermission ||
      (await dir.queryPermission({ mode: "read" })) === "granted" ||
      (ask && (await dir.requestPermission?.({ mode: "read" })) === "granted");
  } catch {
    // Without a tap the browser refuses to ask.
  }
  if (dir === folder) publish({ name: dir.name, locked: !allowed });
  return allowed;
}

/* ---------- reading one track ---------- */

/** Subfolders already found, so the next track of an album opens without looking again. */
const places = new Map<string, FsDir>();

/**
 * Files already opened since Onda started. Asking Android for a file is what makes a
 * track slow to start, so each one is asked for once.
 */
const opened = new Map<string, File>();

export function rememberFiles(files: readonly { path: string; file: File }[]): void {
  opened.clear();
  for (const { path, file } of files) opened.set(path, file);
}

/** A file changed after it was opened no longer reads: the next try asks for it again. */
export function forgetFiles(): void {
  opened.clear();
  forgetNativeFiles();
}

async function openPath(root: FsDir, path: string): Promise<File> {
  const parts = path.split("/");
  const name = parts.pop() ?? "";
  const key = parts.join("/");
  let dir = places.get(key);
  if (!dir) {
    dir = root;
    for (const part of parts) dir = await dir.getDirectoryHandle(part);
    places.set(key, dir);
  }
  return (await dir.getFileHandle(name)).getFile();
}

/** The audio of a track, from the music folder or from the copy kept in the app. */
export async function getTrackFile(
  of: string | Pick<Track, "id" | "path">,
  ask = false,
): Promise<Blob> {
  // A track already in hand saves a trip to the database, and the sound starts sooner.
  const track = typeof of === "string" ? await getTrack(of) : of;
  const id = typeof of === "string" ? of : of.id;
  if (track?.path === undefined) {
    const copy = await getStoredFile(id);
    if (!copy) throw new FileMissingError();
    return copy;
  }
  const ready = opened.get(track.path);
  if (ready) return ready;
  const root = await getFolder();
  if (!root) throw new FileMissingError();
  if (!(await folderAllowed(root, ask))) throw new FolderLockedError();
  try {
    const file = await openPath(root, track.path);
    opened.set(track.path, file);
    return file;
  } catch {
    places.clear();
    throw new FileMissingError();
  }
}

/* ---------- tracks taken out of the library whose file is still in the folder ---------- */

export async function getHidden(): Promise<Set<string>> {
  const value = await getSetting(HIDDEN_KEY).catch(() => undefined);
  return new Set(Array.isArray(value) ? value.filter((v) => typeof v === "string") : []);
}

export async function hidePath(path: string): Promise<void> {
  await setSetting(HIDDEN_KEY, [...(await getHidden()).add(path)]);
}

export const showHidden = () => setSetting(HIDDEN_KEY, []);
