import { describe, expect, it } from "vitest";

import type { Suggestion } from "@/lib/discover";
import type { Track } from "@/lib/music";
import { findOriginal } from "@/lib/original";
import { addWanted, ownedCheck } from "@/lib/wanted";

const song = { id: 5, title: "Lady (Hear Me Tonight)", artist: "Modjo", album: "Hits 2000" };
const row = (album: number, title = "Lady (Hear Me Tonight)", artist = "Modjo") => ({
  title,
  artist: { name: artist },
  album: { id: album },
});
const record = (title: string, record_type: string, release_date: string, artist = "Modjo") => ({
  title,
  record_type,
  release_date,
  artist: { name: artist },
  cover_medium: `https://x/${title}`,
});
const records: Record<string, unknown> = {
  "album/1": record("Dance Collection", "compile", "1999-01-01", "Various Artists"),
  "album/2": record("Modjo (Remastered)", "album", "2001-09-18"),
  "album/3": record("Lady (Hear Me Tonight)", "single", "2000-06-19"),
  "album/4": record("Greatest Hits", "album", "1998-01-01"),
};
const catalogue = (found: unknown[]) => (path: string) =>
  Promise.resolve(path.startsWith("search") ? { data: found } : records[path]);

const silence = () => Promise.resolve({ recordings: [] });
const placeSong = (what: Suggestion, ask: (path: string) => Promise<unknown>) =>
  findOriginal(what, silence, ask);

type Group = [title: string, type: string, date: string, also?: string[], credit?: string];
const recording = (title: string, artist: string, groups: Group[], disambiguation = "") => ({
  title,
  disambiguation,
  "artist-credit": [{ name: artist }],
  releases: groups.map(([name, type, date, also, credit]) => ({
    title: `${name} (some edition)`,
    status: "Official",
    date,
    ...(credit ? { "artist-credit": [{ name: credit }] } : {}),
    "release-group": {
      id: name + type,
      title: name,
      "primary-type": type,
      ...(also ? { "secondary-types": also } : {}),
    },
  })),
});
const archived = (artist: string, title: string, album: string, ...recordings: unknown[]) =>
  findOriginal(
    { id: 1, artist, title, album, cover: "https://x/old" } as Suggestion,
    () => Promise.resolve({ recordings }),
    () => Promise.resolve({ data: [] }),
  );

describe("l'album originale, dall'archivio", () => {
  it("è Black Cherry e non il singolo Strict Machine", async () => {
    const placed = await archived(
      "Goldfrapp",
      "Strict Machine",
      "Strict Machine",
      recording("Strict Machine", "Goldfrapp", [
        ["Strict Machine", "Single", "2003-07-21"],
        ["The Singles", "Album", "2012-02-06", ["Compilation"]],
        ["Black Cherry", "Album", "2003-04-25"],
      ]),
      recording("Strict Machine", "Goldfrapp", [["Felt Mountain", "Album", "2000-01-01"]], "live"),
      recording("Strict Machine", "Altri", [["Cover", "Album", "1999-01-01"]]),
    );
    expect([placed.album, placed.original, placed.cover]).toEqual([
      "Black Cherry",
      true,
      "https://x/old",
    ]);
  });
  it("prende il primo anche se è uscito di nuovo, e non le raccolte", async () => {
    const placed = await archived(
      "Led Zeppelin",
      "Black Dog - Remaster",
      "Mothership (Remastered)",
      recording("Black Dog", "Led Zeppelin", [
        ["Mothership", "Album", "2007-11-13", ["Compilation"]],
        ["Led Zeppelin IV", "Album", "2014-10-27"],
        ["Led Zeppelin IV", "Album", "1971-11-08"],
        ["How the West Was Won", "Album", "2003-05-27", ["Live"]],
      ]),
    );
    expect(placed.album).toBe("Led Zeppelin IV");
  });
  it("è il singolo se il brano è finito solo in album molto dopo", async () => {
    const placed = await archived(
      "Ryan Paris",
      "Dolce Vita",
      "Hits 80",
      recording("Dolce Vita", "Ryan Paris", [
        ["Dolce Vita", "Single", "1983"],
        ["Ritorno", "Album", "2010"],
        ["Estate 83", "Album", "1983", [], "Various Artists"],
      ]),
    );
    expect(placed.album).toBe("Dolce Vita");
  });
  it("vale la colonna sonora per cui è nato", async () => {
    const placed = await archived(
      "Ray Parker, Jr.",
      "Ghostbusters",
      "",
      recording("Ghostbusters", "Ray Parker Jr.", [
        ["Ghostbusters", "Album", "1984-06-08", ["Soundtrack"], "Various Artists"],
        ["Ghostbusters", "Single", "1984-05-25"],
      ]),
    );
    expect(placed.album).toBe("Ghostbusters");
  });
});

describe("l'album di una canzone, dal negozio", () => {
  it("è quello originale, non una raccolta né il singolo", async () => {
    const placed = await placeSong(
      song as Suggestion,
      catalogue([row(1), row(4), row(3), row(2), row(9, "Lady (Live)"), row(9, "Lady", "Altri")]),
    );
    expect([placed.album, placed.placed]).toEqual(["Modjo", true]);
  });
  it("preferisce l'album al singolo che si chiama come il brano", async () => {
    const machine = {
      id: 1,
      title: "Strict Machine",
      artist: "Goldfrapp",
      album: "Strict Machine",
    };
    const ask = (path: string) =>
      Promise.resolve(
        path.startsWith("search")
          ? {
              data: Array.from({ length: 14 }, (_, i) => ({
                title: "Strict Machine",
                artist: { name: "Goldfrapp" },
                album: { id: i, title: i === 13 ? "Black Cherry" : "Strict Machine" },
              })),
            }
          : path === "album/13"
            ? record("Black Cherry", "album", "2003-04-25", "Goldfrapp")
            : record("Strict Machine", "single", "2003-07-21", "Goldfrapp"),
      );
    expect((await placeSong(machine as Suggestion, ask)).album).toBe("Black Cherry");
  });
  it("in mancanza è il singolo, e senza niente resta quello scritto", async () => {
    const single = await placeSong(song as Suggestion, catalogue([row(1), row(3)]));
    expect(single.album).toBe("Lady (Hear Me Tonight)");
    expect((await placeSong(song as Suggestion, catalogue([]))).album).toBe("Hits 2000");
  });
  it("chi ha solo un remix non ha il brano, anche se si chiama Edit", () => {
    const has = (title: string) =>
      ownedCheck([{ artist: "Enya", title } as Track])({ artist: "Enya", title: "Only Time" });
    expect(["Only Time (Remix)", "Only Time (Vijay & Sofia Edit)"].map(has)).toEqual([
      false,
      false,
    ]);
    expect(
      ["Only Time (Radio Edit)", 'Only Time (7" edit)', "Only Time - Original Mix"].map(has),
    ).toEqual([true, true, true]);
  });
  it("scritto da chi manda l'elenco non si cerca più", () => {
    const found = [{ artist: "Modjo", title: "Chillin'", album: "Modjo" }];
    expect(addWanted([], found, () => false, "list").saved[0]?.placed).toBe(true);
  });
});
