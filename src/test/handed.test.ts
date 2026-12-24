import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { normalizeHanded, notHanded, readHandedList, takeBack, withoutRemix } from "@/lib/handed";
import type { Track } from "@/lib/music";
import { addWanted, ownedCheck } from "@/lib/wanted";

const list = readHandedList(JSON.parse(readFileSync("public/da-avere.json", "utf8")));
const published = list.songs;
const track = (artist: string, title: string) => ({ artist, title }) as Track;

describe("i brani per Da avere preparati altrove", () => {
  it("si leggono solo se hanno artista e titolo", () => {
    expect(readHandedList("<!doctype html>").songs).toEqual([]);
    expect(readHandedList({ songs: [null, { artist: "x" }] }).songs).toEqual([]);
    expect(published.length).toBeGreaterThan(0);
  });
  it("arrivano una volta sola, anche dopo essere stati tolti", () => {
    const first = notHanded(list, normalizeHanded(undefined));
    expect(first.songs).toEqual(published);
    expect(notHanded(list, first.handed).songs).toEqual([]);
    const songs = [{ artist: "Nada", title: "Amore disperato", album: "" }, ...published];
    expect(notHanded({ ...list, songs }, first.handed).songs).toEqual([songs[0]]);
  });
  it("quelli mandati per sbaglio si riprendono una volta, anche se il catalogo li ha riscritti", () => {
    const old = { songs: [...published, ...list.withdrawn], withdrawn: [] };
    const before = notHanded(old, []);
    const now = notHanded(list, before.handed);
    expect(now.songs).toEqual([]);
    const { saved } = addWanted([], before.songs, () => false, "shazam");
    const written = saved.map((s) => ({ ...s, title: s.title.replace("Rojo R", "Rojo r") }));
    expect(takeBack(written, now.withdrawn)).toHaveLength(published.length);
    expect(notHanded(list, now.handed).withdrawn).toEqual([]);
  });
  it("un remix non serve a chi ha il brano, l'originale serve a chi ha solo il remix", () => {
    const isOwned = ownedCheck([track("Modjo", "Lady"), track("Moby", "Porcelain (Remix)")]);
    expect(isOwned(withoutRemix({ artist: "Modjo", title: "Lady (Roger Remix)" }))).toBe(true);
    expect(isOwned(withoutRemix({ artist: "Moby", title: "Porcelain" }))).toBe(false);
  });
  it("non si raddoppiano se erano già nella lista, e un'altra versione non conta", () => {
    const isOwned = ownedCheck([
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
    expect(next.saved.map((s) => s.title)).toContain("Just the Two of Us");
  });
});
