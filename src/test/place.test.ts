import { describe, expect, it } from "vitest";

import type { Suggestion } from "@/lib/discover";
import type { Track } from "@/lib/music";
import { addWanted, ownedCheck, placeSong } from "@/lib/wanted";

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

describe("l'album di una canzone", () => {
  it("è quello originale, non una raccolta né il singolo", async () => {
    const placed = await placeSong(
      song as Suggestion,
      catalogue([row(1), row(4), row(3), row(2), row(9, "Lady (Live)"), row(9, "Lady", "Altri")]),
    );
    expect([placed.album, placed.placed]).toEqual(["Modjo", true]);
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
