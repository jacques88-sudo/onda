import "fake-indexeddb/auto";

import { Blob as NodeBlob, File as NodeFile } from "node:buffer";

import { expect, it, vi } from "vitest";

import { exportBackup, restoreBackup } from "@/lib/backup";
import * as db from "@/lib/db";
import { normalizeDiscover, type Suggestion } from "@/lib/discover";
import { newTrack } from "@/lib/import";
import { NEW_SMART, normalizeSmart } from "@/lib/smart";

// The files of jsdom cannot be read back; those of Node work like the browser's.
vi.stubGlobal("Blob", NodeBlob);
vi.stubGlobal("File", NodeFile);

const quiet = () => undefined;

async function backup(): Promise<File> {
  const parts: Uint8Array[] = [];
  const target = new WritableStream<Uint8Array>({ write: (part) => void parts.push(part) });
  await exportBackup("info", target, quiet);
  return new File(parts as BlobPart[], "onda.zip");
}

const song = (id: number, title: string): Suggestion => ({
  id,
  title,
  artist: "Rosa Vento",
  album: "",
  cover: "",
  seconds: 0,
  because: "",
  fresh: true,
});

const track = () =>
  newTrack(
    {
      title: "Sale",
      artist: "Rosa Vento",
      album: "Porto",
      genres: ["Pop"],
      duration_seconds: 200,
      track_no: 1,
      year: 1990,
      mime_type: "audio/mpeg",
      size_bytes: 10,
      cover_id: null,
    },
    1,
  );

it("keeps what was made after the backup when it is restored", async () => {
  await db.addFolderTrack({ ...track(), id: "one", path: "a.mp3" });
  await db.setSetting("smart-playlists", [{ ...NEW_SMART, id: "old", name: "Vecchia" }]);
  await db.setSetting("discover", {
    ...normalizeDiscover({}),
    week: "2026-12-14",
    saved: [song(-1, "Prima")],
    proposed: ["a"],
  });
  const file = await backup();

  await db.setSetting("smart-playlists", [
    { ...NEW_SMART, id: "new", name: "Nuova" },
    { ...NEW_SMART, id: "old", name: "Cambiata" },
  ]);
  await db.setSetting("discover", {
    ...normalizeDiscover({}),
    week: "2026-12-21",
    saved: [song(-1, "Dopo")],
    proposed: ["b"],
  });
  await restoreBackup([file], quiet);

  const smart = normalizeSmart(await db.getSetting("smart-playlists"));
  expect(smart.map((p) => p.name)).toEqual(["Nuova", "Vecchia"]);
  const discover = normalizeDiscover(await db.getSetting("discover"));
  expect(discover.week).toBe("2026-12-21");
  expect(discover.saved.map((s) => s.title)).toEqual(["Dopo", "Prima"]);
  expect(new Set(discover.saved.map((s) => s.id)).size).toBe(2);
  expect(discover.proposed).toEqual(["a", "b"]);
});

it("remembers which corrections were made by hand", async () => {
  await db.addFolderTrack({ ...track(), id: "one", path: "a.mp3" });
  await db.editTracks(["one"], { year: 1991 });
  await db.patchTracks(["one"], { edited: ["year", "cover"] });
  const file = await backup();

  // The same song on a new phone, read again from its file.
  await db.deleteTrack("one");
  await db.addFolderTrack({ ...track(), id: "two", path: "a.mp3" });
  await restoreBackup([file], quiet);

  const restored = await db.getTrack("two");
  expect(restored?.year).toBe(1991);
  expect([...(restored?.edited ?? [])].sort()).toEqual(["cover", "year"]);
});
