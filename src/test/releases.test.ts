import { describe, expect, it } from "vitest";

import { isLoved, normalizeLoved, toggleLoved } from "@/lib/loved-artists";
import type { Track } from "@/lib/music";
import { dueArtists, EMPTY_RELEASES, findReleases, shownReleases } from "@/lib/releases";

const now = Date.parse("2026-12-22T12:00:00Z");
const song = (artist: string, album: string, genre = "Rock") =>
  ({ id: artist + album, title: "Brano", artist, album, genres: [genre] }) as unknown as Track;
const library = [
  song("Björk", "Debut"),
  song("Muse", "Showbiz"),
  song("Muse", "Nuovo disco"),
  song("Coro", "Auguri", "Natale"),
];

const catalogue = (path: string): Promise<unknown> => {
  if (path.startsWith("search")) {
    const name = path.includes("Muse") ? "Muse" : "Björk";
    return Promise.resolve({
      data: [
        { id: 1, name, nb_fan: 3 },
        { id: name === "Muse" ? 2 : 3, name, nb_fan: 900 },
      ],
    });
  }
  const album = (id: number, title: string, release_date: string, record_type = "album") => ({
    id,
    title,
    release_date,
    record_type,
    cover_medium: "https://x.test/a.jpg",
  });
  return Promise.resolve({
    data: path.includes("artist/2/")
      ? [album(10, "Nuovo disco", "2026-12-01"), album(11, "Vecchio", "2001-01-01")]
      : [
          album(20, "Fresco", "2026-12-18", "single"),
          album(21, "Raccolta", "2026-12-18", "compile"),
        ],
  });
};

describe("novità dei propri artisti", () => {
  it("comincia da chi ha più brani e lascia fuori il Natale", () => {
    expect(dueArtists(library, EMPTY_RELEASES, [], now)).toEqual(["Muse", "Björk"]);
  });
  it("tiene i dischi recenti che mancano e non richiede gli artisti già visti", async () => {
    const state = await findReleases(
      ["Muse", "Björk"],
      EMPTY_RELEASES,
      () => undefined,
      catalogue,
      now,
    );
    expect(shownReleases(state.items, library, [], now).map((r) => r.title)).toEqual(["Fresco"]);
    expect(dueArtists(library, state, [], now)).toEqual([]);
    expect(dueArtists(library, state, [], now + 8 * 86_400_000)).toHaveLength(2);
  });
  it("si ferma se il catalogo non risponde, e gli artisti restano da vedere", async () => {
    const names = ["a", "b", "c", "d", "e", "f"];
    let kept = EMPTY_RELEASES;
    await expect(
      findReleases(
        names,
        EMPTY_RELEASES,
        (s) => void (kept = s),
        () => Promise.reject(new Error()),
        now,
      ),
    ).rejects.toThrow();
    expect(kept.checked).toEqual({});
  });
  it("con i cuori segue solo quegli artisti, anche se cantano solo canzoni di Natale", async () => {
    expect(dueArtists(library, EMPTY_RELEASES, ["bjork"], now)).toEqual(["Björk"]);
    expect(dueArtists(library, EMPTY_RELEASES, ["Coro"], now)).toEqual(["Coro"]);
    const state = await findReleases(
      ["Muse", "Björk"],
      EMPTY_RELEASES,
      () => undefined,
      catalogue,
      now,
    );
    expect(shownReleases(state.items, library, ["Björk"], now)).toHaveLength(1);
    expect(shownReleases(state.items, library, ["Muse"], now)).toEqual([]);
  });
  it("li ricontrolla tutti insieme il venerdì, e non prima", () => {
    const at = (text: string) => new Date(text).getTime();
    const state = (text: string) => ({
      ...EMPTY_RELEASES,
      checked: { muse: at(text), bjork: at(text) },
    });
    const due = (seen: string, today: string) =>
      dueArtists(library, state(seen), ["Muse", "Björk"], at(today)).length;
    expect(due("2026-12-24T18:00", "2026-12-24T23:00")).toBe(0);
    expect(due("2026-12-24T18:00", "2026-12-25T00:05")).toBe(2);
    expect(due("2026-12-25T00:05", "2026-12-31T23:50")).toBe(0);
    expect(due("2026-12-25T00:05", "2027-01-01T08:00")).toBe(2);
  });
  it("lascia perdere chi non interessa più mentre controlla", async () => {
    const state = await findReleases(
      ["Muse", "Björk"],
      EMPTY_RELEASES,
      () => undefined,
      catalogue,
      now,
      undefined,
      (name) => name === "Muse",
    );
    expect(Object.keys(state.checked)).toEqual(["muse"]);
  });
});

describe("cuori agli artisti", () => {
  it("si mettono e si tolgono, comunque sia scritto il nome", () => {
    const loved = toggleLoved([], "Björk");
    expect(isLoved(loved, "BJORK")).toBe(true);
    expect(toggleLoved(loved, "bjork")).toEqual([]);
  });
  it("distinguono i nomi in altri alfabeti", () => {
    expect(isLoved(["久石譲"], "Кино")).toBe(false);
    expect(normalizeLoved(["久石譲", "Кино", "Muse", "muse", 3])).toHaveLength(3);
  });
});
