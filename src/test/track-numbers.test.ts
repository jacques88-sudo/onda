import { describe, expect, it } from "vitest";

import { placeOnRecord, sortAlbumTracks, type Track } from "@/lib/music";
import { newTrack } from "@/lib/import";
import { findPlaces, isListed } from "@/lib/track-numbers";

const song = (title: string, more: Partial<Track> = {}): Track => ({
  ...newTrack({
    title,
    artist: "Litfiba",
    album: "17 re",
    genres: [],
    duration_seconds: 200,
    track_no: null,
    year: 1986,
    mime_type: "audio/mpeg",
    size_bytes: 1,
    cover_id: null,
  }),
  id: title,
  ...more,
});
const record = (id: number, title: string, artist: string, nb_tracks: number) => ({
  id,
  title,
  artist: { name: artist },
  nb_tracks,
});
const line = (title: string, track_position: number, disk_number = 1, artist = "Litfiba") => ({
  title,
  track_position,
  disk_number,
  artist: { name: artist },
});
function catalogue(records: unknown[], lists: Record<number, unknown[]>) {
  const asked: string[] = [];
  const ask = async (path: string) => {
    asked.push(path);
    const id = /^album\/(\d+)/.exec(path)?.[1];
    return { data: id ? (lists[Number(id)] ?? []) : records };
  };
  return { ask, asked };
}

describe("numbers on the record", () => {
  it("takes them from the record as it came out, not from another artist or a longer one", async () => {
    const { ask, asked } = catalogue(
      [
        record(1, "17 re (Deluxe Edition)", "Litfiba", 30),
        record(2, "17 re", "Qualcun Altro", 2),
        record(3, "17 Re", "Litfiba", 16),
      ],
      { 3: [line("Resta", 1), line("Tango", 4), line("Tango (Live)", 15)], 1: [line("Tango", 9)] },
    );
    const places = await findPlaces([song("Tango"), song("Resta")], ask);
    expect(places.get("Tango")?.no).toBe(4);
    expect(places.get("Resta")?.no).toBe(1);
    expect(asked.some((path) => path.startsWith("album/2/"))).toBe(false);
  });

  it("makes nothing up for a song that is not there", async () => {
    const { ask } = catalogue([record(3, "17 Re", "Litfiba", 16)], {
      3: [line("Tango (Live)", 15)],
    });
    const tango = song("Tango");
    const listed = (await findPlaces([tango], ask)).get("Tango");
    expect(listed?.no).toBeNull();
    const after = { ...tango, ...(listed ? { listed } : {}) };
    expect(placeOnRecord(after).no).toBeNull();
    expect(isListed(after)).toBe(true);
    expect(isListed(after, Date.now() + 40 * 86_400_000)).toBe(false);
    expect(isListed({ ...after, album: "Pirata" })).toBe(false);
  });

  it("wants the right singer on a record of many", async () => {
    const { ask } = catalogue([record(5, "Coco", "Vari", 20)], {
      5: [line("Ricordami", 3, 1, "Uno"), line("Ricordami", 8, 1, "Due")],
    });
    const places = await findPlaces(
      [
        song("Ricordami", { id: "a", artist: "Due", album: "Coco" }),
        song("Altro", { id: "b", artist: "Tre", album: "Coco" }),
      ],
      ask,
    );
    expect(places.get("a")?.no).toBe(8);
    expect(places.get("b")?.no).toBeNull();
  });

  it("believes the listener first, then the catalogue, then the file", () => {
    const listed = { for: "", no: 7, disc: 2, at: 0 };
    expect(placeOnRecord(song("A", { track_no: 1 })).no).toBe(1);
    expect(placeOnRecord(song("A", { track_no: 1, listed }))).toEqual({ no: 7, disc: 2 });
    expect(placeOnRecord(song("A", { track_no: 3, listed, edited: ["track_no"] })).no).toBe(3);
  });

  it("puts them in the order of the record, the unknown ones last", () => {
    const listed = (no: number, disc: number) => ({ listed: { for: "", no, disc, at: 0 } });
    const list = [song("B", listed(2, 2)), song("Z"), song("C", listed(9, 1)), song("A")];
    expect(sortAlbumTracks(list).map((t) => t.title)).toEqual(["C", "B", "A", "Z"]);
  });
});
