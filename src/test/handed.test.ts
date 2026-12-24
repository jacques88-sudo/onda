import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { normalizeHanded, notHanded, readHandedList } from "@/lib/handed";
import type { Track } from "@/lib/music";
import { addWanted, ownedCheck } from "@/lib/wanted";

const published = readHandedList(JSON.parse(readFileSync("public/da-avere.json", "utf8")));
const track = (artist: string, title: string) => ({ artist, title }) as Track;

describe("i brani per Da avere preparati altrove", () => {
  it("si leggono solo se hanno artista e titolo", () => {
    expect(readHandedList("<!doctype html>")).toEqual([]);
    expect(readHandedList({ songs: [null, { artist: "x" }] })).toEqual([]);
    expect(published.length).toBeGreaterThan(0);
  });
  it("arrivano una volta sola, anche dopo essere stati tolti", () => {
    const first = notHanded(published, normalizeHanded(undefined));
    expect(first.songs).toEqual(published);
    expect(notHanded(published, first.handed).songs).toEqual([]);
    const more = [{ artist: "Nada", title: "Amore disperato", album: "" }, ...published];
    expect(notHanded(more, first.handed).songs).toEqual([more[0]]);
  });
  it("non si raddoppiano se erano già nella lista, e un'altra versione non conta", () => {
    const isOwned = ownedCheck([
      track("Aretha Franklin", "Think"),
      track("Bill Withers", "Just the two of us (Artiq Remix)"),
      track("Modjo", "Chillin'"),
    ]);
    const pasted = addWanted(
      [],
      [{ artist: "Modjo", title: "Lady (Hear Me Tonight)", album: "" }],
      isOwned,
      "list",
    );
    const next = addWanted(pasted.saved, published, isOwned, "shazam");
    expect([next.owned, next.known]).toEqual([0, 1]);
    expect(next.saved).toHaveLength(published.length);
    expect(next.saved.map((s) => s.title)).toEqual(
      expect.arrayContaining(["Think", "Just the Two of Us"]),
    );
  });
});
