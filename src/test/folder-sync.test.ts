import "fake-indexeddb/auto";

import { Blob as NodeBlob, File as NodeFile } from "node:buffer";

import { beforeEach, describe, expect, it, vi } from "vitest";

import * as db from "@/lib/db";
import {
  FileMissingError,
  FolderLockedError,
  forgetFiles,
  getTrackFile,
  hidePath,
  rememberFolder,
  showHidden,
  type FsDir,
  type FsFile,
} from "@/lib/folder";
import { shouldAskBeforeRemoving, syncFolder } from "@/lib/folder-sync";
import { newTrack } from "@/lib/import";

// The files of jsdom cannot be read back; those of Node work like the browser's.
vi.stubGlobal("Blob", NodeBlob);
vi.stubGlobal("File", NodeFile);

// The fake files hold their tags as JSON, so the test does not need real recordings.
vi.mock("music-metadata", () => ({
  parseBlob: async (blob: Blob) => {
    const tags = JSON.parse(await blob.text()) as Record<string, unknown>;
    return { common: tags, format: { duration: tags["duration"] ?? 200 } };
  },
}));

type Tree = Map<string, { tags: Record<string, unknown>; date: number }>;
let broken = new Set<string>();
let permission: PermissionState = "granted";

function folderOf(tree: Tree, prefix = ""): FsDir {
  const file = (path: string): FsFile => ({
    kind: "file",
    name: path.slice(path.lastIndexOf("/") + 1),
    getFile: async () => {
      const entry = tree.get(path);
      if (!entry || broken.has(path)) throw new DOMException("no", "NotFoundError");
      return new File([JSON.stringify(entry.tags)], path.slice(path.lastIndexOf("/") + 1), {
        lastModified: entry.date,
      });
    },
  });
  const inside = () =>
    [...tree.keys()].filter((p) => p.startsWith(prefix)).map((p) => p.slice(prefix.length));
  return {
    kind: "directory",
    name: prefix || "Music",
    async *values() {
      const seen = new Set<string>();
      for (const rest of inside()) {
        const [first = "", ...more] = rest.split("/");
        if (seen.has(first)) continue;
        seen.add(first);
        yield more.length > 0
          ? { ...folderOf(tree, `${prefix}${first}/`), name: first }
          : file(prefix + first);
      }
    },
    getDirectoryHandle: async (name) => folderOf(tree, `${prefix}${name}/`),
    getFileHandle: async (name) => file(prefix + name),
    queryPermission: async () => permission,
    requestPermission: async () => (permission = "granted"),
  };
}

const song = (title: string, extra: Record<string, unknown> = {}, date = 1000) => ({
  tags: { title, artist: "Mina", album: "Album", genres: ["Pop"], year: 1970, ...extra },
  date,
});
const titles = async () => (await db.listTracks()).map((t) => t.title).sort();

describe("cartella della musica", () => {
  beforeEach(async () => {
    broken = new Set();
    permission = "granted";
    await db.deleteTracks((await db.listTracks()).map((t) => t.id));
    await showHidden();
  });

  it("aggiunge i brani senza copiarli e non li rilegge se non cambiano", async () => {
    const tree: Tree = new Map([
      ["A/uno.mp3", song("Uno")],
      ["due.flac", song("Due")],
      ["A/cover.jpg", song("x")],
    ]);
    const dir = folderOf(tree);
    await rememberFolder(dir);
    expect(await syncFolder(dir)).toMatchObject({ found: 2, added: 2, unreadable: 0, missing: [] });
    const [track] = await db.listTracks();
    expect(await db.getStoredFile(track!.id)).toBeUndefined();
    expect((await getTrackFile(track!.id)).size).toBe(track!.size_bytes);
    const again = vi.fn();
    expect(await syncFolder(dir, again)).toMatchObject({ added: 0, changed: 0 });
    expect(again).not.toHaveBeenCalled();
  });

  it("segue le correzioni del file ma tiene quelle fatte a mano", async () => {
    const tree: Tree = new Map([["uno.mp3", song("Uno")]]);
    const dir = folderOf(tree);
    await syncFolder(dir);
    const [before] = await db.listTracks();
    await db.patchTracks([before!.id], { liked: true });
    await db.editTracks([before!.id], { title: "Titolo mio", artist: "Mina" });
    tree.set("uno.mp3", song("Uno!", { year: 1971, artist: "Mina Mazzini" }, 2000));
    expect(await syncFolder(dir)).toMatchObject({ changed: 1, added: 0 });
    const [after] = await db.listTracks();
    expect(after).toMatchObject({
      id: before!.id,
      title: "Titolo mio",
      artist: "Mina Mazzini",
      year: 1971,
      liked: true,
    });
  });

  it("riconosce un brano spostato, anche se corretto insieme", async () => {
    const tree: Tree = new Map([
      ["Vecchia/uno.mp3", song("Uno")],
      ["Vecchia/due.mp3", song("Due")],
    ]);
    const dir = folderOf(tree);
    await syncFolder(dir);
    const ids = new Map((await db.listTracks()).map((t) => [t.title, t.id]));
    tree.set("Nuova/uno.mp3", song("Uno"));
    tree.set("Nuova/02 due.mp3", song("Due", { album: "Album giusto" }, 5000));
    tree.delete("Vecchia/uno.mp3");
    tree.delete("Vecchia/due.mp3");
    expect(await syncFolder(dir)).toMatchObject({ moved: 2, added: 0, missing: [] });
    const now = await db.listTracks();
    expect(new Map(now.map((t) => [t.title, t.id]))).toEqual(ids);
    expect(now.find((t) => t.title === "Due")).toMatchObject({
      path: "Nuova/02 due.mp3",
      album: "Album giusto",
    });
  });

  it("segnala i file cancellati solo se ha letto tutta la cartella", async () => {
    const tree: Tree = new Map([
      ["uno.mp3", song("Uno")],
      ["due.mp3", song("Due")],
    ]);
    const dir = folderOf(tree);
    await syncFolder(dir);
    tree.delete("uno.mp3");
    broken.add("due.mp3");
    expect(await syncFolder(dir)).toMatchObject({ unreadable: 1, missing: [] });
    broken.clear();
    expect((await syncFolder(dir)).missing.map((t) => t.title)).toEqual(["Uno"]);
    expect(await titles()).toEqual(["Due", "Uno"]);
  });

  it("chiede conferma quando manca più di un brano su dieci", () => {
    expect(shouldAskBeforeRemoving(100, 1000)).toBe(false);
    expect(shouldAskBeforeRemoving(101, 1000)).toBe(true);
  });

  it("collega una copia al suo file e poi toglie la copia", async () => {
    const data = song("Uno");
    const copy = new Blob([JSON.stringify(data.tags)]);
    const info = {
      title: "Uno",
      artist: "Mina",
      album: "Album",
      genres: ["Pop"],
      year: 1999,
      track_no: null,
      duration_seconds: 200,
      mime_type: "audio/mpeg",
      size_bytes: copy.size,
      cover_id: null,
    };
    const track = { ...newTrack(info), liked: true };
    await db.addTrack(track, copy);
    expect(await syncFolder(folderOf(new Map([["uno.mp3", data]])))).toMatchObject({
      linked: 1,
      added: 0,
    });
    const [after] = await db.listTracks();
    expect(after).toMatchObject({
      id: track.id,
      path: "uno.mp3",
      liked: true,
      year: 1999,
      edited: ["year"],
    });
    expect(await db.getStoredFile(track.id)).toBeUndefined();
  });

  it("non rimette un brano tolto dalla libreria", async () => {
    const dir = folderOf(new Map([["uno.mp3", song("Uno")]]));
    await syncFolder(dir);
    await hidePath("uno.mp3");
    await db.deleteTracks((await db.listTracks()).map((t) => t.id));
    expect(await syncFolder(dir)).toMatchObject({ added: 0 });
    await showHidden();
    expect(await syncFolder(dir)).toMatchObject({ added: 1 });
  });

  it("chiede il permesso solo dopo un tocco e distingue un file sparito", async () => {
    const tree: Tree = new Map([["A/uno.mp3", song("Uno")]]);
    const dir = folderOf(tree);
    await rememberFolder(dir);
    await syncFolder(dir);
    const id = (await db.listTracks())[0]!.id;
    permission = "prompt";
    forgetFiles();
    await expect(getTrackFile(id)).rejects.toBeInstanceOf(FolderLockedError);
    expect((await getTrackFile(id, true)).size).toBeGreaterThan(0);
    tree.clear();
    forgetFiles();
    await expect(getTrackFile(id)).rejects.toBeInstanceOf(FileMissingError);
  });

  it("lascia stare quello che i computer tengono per sé sul disco", async () => {
    const dir = folderOf(
      new Map([
        ["Italiani/Nicolò/uno.mp3", song("Uno")],
        ["Italiani/Nicolò/._uno.mp3", song("Ombra")],
        ["$RECYCLE.BIN/S-1/$R1.mp3", song("Buttato")],
        [".Trashes/501/due.mp3", song("Buttato anche lui")],
      ]),
    );
    expect(await syncFolder(dir)).toMatchObject({ found: 1, added: 1, unreadable: 0 });
    expect(await titles()).toEqual(["Uno"]);
  });

  it("non toglie i brani quando il disco non c'è e al suo posto resta una cartella vuota", async () => {
    await syncFolder(folderOf(new Map([["uno.mp3", song("Uno")]])));
    expect(await syncFolder(folderOf(new Map()))).toMatchObject({ empty: true, missing: [] });
    expect(await syncFolder(folderOf(new Map([["foto.jpg", song("x")]])))).toMatchObject({
      empty: false,
      missing: [{ title: "Uno" }],
    });
  });
});
