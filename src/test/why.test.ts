import { describe, expect, it } from "vitest";

import { normalizeDiscover, EMPTY_DISCOVER, type Suggestion } from "@/lib/discover";
import type { Track } from "@/lib/music";
import { addTies } from "@/lib/weekly";
import { knownArtists, whyHere } from "@/lib/why";

const track = (artist: string, title = "x") => ({ artist, title }) as Track;
const song = (artist: string, more: Partial<Suggestion> = {}) =>
  ({ id: 1, title: "y", artist, because: "", fresh: true, ...more }) as Suggestion;
const known = knownArtists([
  track("Litfiba"),
  track("Litfiba"),
  track("Blur"),
  track("Oasis"),
  track("Meg", "Maria (feat. Frenetik&Orang3, Fugazza)"),
]);
const why = (it: Suggestion, listens = new Map()) => whyHere(it, known, listens);

describe("why a song is in Scopri", () => {
  it("counts the songs of an artist already in the library", () => {
    expect(why(song("LITFIBA"))).toBe("Hai già 2 brani di Litfiba");
    expect(why(song("Blur"))).toBe("Hai già un brano di Blur");
  });
  it("finds who is a guest in a song of the library", () => {
    expect(why(song("Fugazza"))).toBe("È con Meg in “Maria”, che hai già");
    expect(why(song("Fuga"))).toBe("Di un artista nuovo per te");
  });
  it("names only artists that are in the library", () => {
    const ties = [{ artist: "Suede" }, { artist: "Blur" }, { artist: "Oasis" }];
    expect(why(song("Pulp", { ties }))).toBe("Somiglia a Blur e Oasis, che hai già");
    const told = [{ artist: "Mina", text: "Canta con Mina" }];
    expect(why(song("Pulp", { ties: told }))).toBe("Di un artista nuovo per te");
    expect(why(song("Pulp", { ties: [{ artist: "Litfiba", text: "Con i Litfiba" }] }))).toBe(
      "Con i Litfiba",
    );
  });
  it("tells the artist a list made here started from", () => {
    const it = song("Pulp", { because: "Litfiba" });
    expect(why(it)).toBe("Somiglia a Litfiba, di cui hai 2 brani");
    expect(why(it, new Map([["litfiba", { name: "Litfiba", count: 3 }]]))).toBe(
      "Somiglia a Litfiba, che ascolti in questo periodo",
    );
  });
  it("adds the reasons to a list received without them, and keeps them", () => {
    const ties = [{ artist: "Blur" }];
    const list = { week: "2026-12-28", songs: [{ artist: "Pulp", title: "y", ties }] };
    const before = [song("Pulp"), song("Altri")];
    const songs = addTies(before, list);
    expect(songs.map((s) => s.ties)).toEqual([ties, undefined]);
    expect(addTies(songs, list)).toBe(songs);
    expect(normalizeDiscover({ ...EMPTY_DISCOVER, songs }).songs[0]!.ties).toEqual(ties);
  });
});
