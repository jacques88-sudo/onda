import { describe, expect, it } from "vitest";

import { filterShelves, parseShelfSearch, searchShelf, splitSides } from "@/lib/shelf";
import type { Track } from "@/lib/music";

const song = (title: string, artist: string, album: string, genre: string, year = 1990) =>
  ({
    id: title,
    title,
    artist,
    album,
    genres: [genre],
    year,
    duration_seconds: 200,
    liked: false,
    cover_id: null,
  }) as unknown as Track;

const LIBRARY = [
  song("Una donna per amico", "Lucio Battisti", "Una donna per amico", "Pop"),
  song("Rock DJ", "Robbie Williams", "Sing When You're Winning", "Pop"),
  song("Jingle Bell Rock", "Bobby Helms", "Jingle Bell Rock", "Natale"),
  song("Karma Police", "Radiohead", "OK Computer", "Rock", 1997),
];

describe("Search on the shelf", () => {
  it("shows the letters when nothing is looked for", () => {
    expect(searchShelf(LIBRARY, {})).toBeNull();
    expect(searchShelf(LIBRARY, { q: "  " })).toBeNull();
  });

  it("finds single records for a word", () => {
    const found = searchShelf(LIBRARY, { q: "batt" });
    expect(found?.folders).toBe(false);
    expect(found?.artists.map((a) => a.name)).toEqual(["Lucio Battisti"]);
    expect(found?.tracks).toHaveLength(1);
  });

  it("opens folders for a genre, and keeps what has that word in its name", () => {
    const found = searchShelf(LIBRARY, { q: "rock " });
    expect(found).toMatchObject({ genre: "Rock", folders: true });
    expect(found?.tracks.map((t) => t.title)).toEqual(["Karma Police"]);
    expect(found?.named.tracks.map((t) => t.title)).toEqual(["Rock DJ", "Jingle Bell Rock"]);
    expect(found?.named.albums).toEqual([]);
  });

  it("opens folders for a filter, and searches inside it when words are typed", () => {
    expect(searchShelf(LIBRARY, { year: 1997 })).toMatchObject({ folders: true, genre: null });
    expect(searchShelf(LIBRARY, { genre: "Pop", q: "rock" })?.tracks).toHaveLength(1);
  });

  it("reads the address back, numbers included", () => {
    expect(parseShelfSearch({ q: 1984, browse: "toString", year: "12", folder: "albums" })).toEqual(
      {
        q: "1984",
        folder: "albums",
      },
    );
  });

  it("stands genres and years on shelves", () => {
    expect(filterShelves(LIBRARY, "genre")).toMatchObject([
      { title: "N - R", discs: [{ id: "Natale" }, { id: "Pop", count: 2 }, { id: "Rock" }] },
    ]);
    const newer = [...LIBRARY, song("Vuoto", "A", "B", "Pop", 2004)];
    expect(filterShelves(newer, "year").map((s) => [s.title, s.discs.map((d) => d.id)])).toEqual([
      ["Anni 2000", ["2004"]],
      ["Anni 1990", ["1990", "1997"]],
    ]);
  });
});

describe("Italian and foreign music", () => {
  const filed = (track: Track, path: string): Track => ({ ...track, path });
  const [battisti, robbie, bobby] = LIBRARY as [Track, Track, Track, Track];
  const carol = song("Angels at Christmas", "Robbie Williams", "Natale", "Natale");

  it("follows the folders, and the artist for what is kept elsewhere", () => {
    const sides = splitSides([
      filed(battisti, "Music/Italiani/B/Lucio Battisti/una.mp3"),
      filed(robbie, "Stranieri/R/Robbie Williams/rock.mp3"),
      filed(carol, "Natale/Robbie Williams/angels.mp3"),
      filed(bobby, "Natale/Bobby Helms/jingle.mp3"),
    ]);
    expect(sides?.italian.map((t) => t.title)).toEqual(["Una donna per amico"]);
    expect(sides?.foreign.map((t) => t.title)).toEqual(["Rock DJ", "Angels at Christmas"]);
  });
  it("is not offered to a library without those folders", () => {
    expect(splitSides(LIBRARY)).toBeNull();
    expect(splitSides([filed(battisti, "Italiani/B/una.mp3"), robbie])).toBeNull();
  });
});
