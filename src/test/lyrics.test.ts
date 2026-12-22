import { describe, expect, it } from "vitest";

import { chooseEntry, lineAt, parseLrc } from "@/lib/lyrics";

describe("testi a tempo", () => {
  it("legge i tempi, anche più di uno per riga", () => {
    const lines = parseLrc(
      "[ar:Qualcuno]\n[00:10.50] Prima riga\n[00:20.00][01:05.25]Ritornello\n",
    );
    expect(lines).toEqual([
      { at: 10.5, text: "Prima riga" },
      { at: 20, text: "Ritornello" },
      { at: 65.25, text: "Ritornello" },
    ]);
  });
  it("trova la riga cantata in quel momento", () => {
    const lines = parseLrc("[00:10.00]a\n[00:20.00]b");
    expect([5, 10, 19.9, 20, 300].map((t) => lineAt(lines, t))).toEqual([-1, 0, 0, 1, 1]);
  });
  it("usa i tempi solo se la durata è quella della sua versione", () => {
    const entry = (duration: number, synced: string) => ({
      trackName: "Canzone",
      artistName: "Artista",
      duration,
      instrumental: false,
      plain: "parole",
      synced,
    });
    const track = { title: "Canzone (feat. Altro)", artist: "Artista", duration: 200 };
    const live = entry(290, "[00:01.00]dal vivo");
    expect(chooseEntry([live, entry(201, "[00:01.00]parole")], track)?.lines[0]?.text).toBe(
      "parole",
    );
    expect(chooseEntry([live], track)).toMatchObject({ lines: [], plain: "parole" });
    expect(chooseEntry([{ ...live, artistName: "Un altro" }], track)).toBeNull();
  });
});
