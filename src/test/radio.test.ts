import { describe, expect, it } from "vitest";

import type { Track } from "@/lib/music";
import { makeRadio, relatedArtists, rhythmCloseness } from "@/lib/radio";

const song = (id: string, artist: string, genre: string, year: number, folder = "Stranieri") =>
  ({
    id,
    title: `Brano ${id}`,
    artist,
    album: "Album",
    genres: [genre],
    year,
    duration_seconds: 200,
    liked: false,
    path: `${folder}/X/${artist}/${id}.mp3`,
  }) as unknown as Track;

const from = song("0", "Oasis", "Rock", 1995);
const library = [
  from,
  song("1", "Oasis", "Rock", 1997),
  song("2", "Oasis", "Rock", 1996),
  song("3", "Blur", "Rock", 1995),
  song("4", "Pulp", "Rock", 1995),
  song("5", "Mina", "Pop", 1966, "Italiani"),
  song("6", "Bublé", "Natale", 2011),
];

describe("radio da un brano", () => {
  it("mette prima i brani vicini e lascia fuori il Natale", () => {
    const ids = makeRadio(from, library, new Set(), () => 0).map((t) => t.id);
    expect(ids).not.toContain("0");
    expect(ids).not.toContain("6");
    expect(ids.slice(0, 2).sort()).toEqual(["3", "4"]);
  });
  it("dal Natale continua con il Natale", () => {
    const winter = song("7", "Wham", "Natale", 1984);
    expect(makeRadio(winter, [...library, winter]).map((t) => t.id)).toEqual(["6"]);
  });
  it("avvicina gli artisti simili", () => {
    const ids = makeRadio(from, library, new Set(["pulp"]), () => 0).map((t) => t.id);
    expect(ids[0]).toBe("4");
  });
  it("preferisce chi va allo stesso ritmo, e un po' chi va al doppio", () => {
    const at = (bpm: number, id = "1", artist = "Blur") => ({
      ...song(id, artist, "Rock", 1995),
      bpm,
    });
    expect(rhythmCloseness(at(120), at(120))).toBe(1);
    expect(rhythmCloseness(at(120), at(126))).toBeGreaterThan(0.7);
    expect(rhythmCloseness(at(80), at(160))).toBeCloseTo(0.6);
    expect(rhythmCloseness(at(100), at(140))).toBe(0);
    expect(rhythmCloseness(at(0), at(0))).toBe(0);
    expect(rhythmCloseness(at(100), song("9", "Pulp", "Rock", 1995))).toBe(0);
    const list = [at(150, "a", "Blur"), at(121, "b", "Pulp"), at(95, "c", "Suede")];
    const ids = makeRadio({ ...from, bpm: 120 }, list, new Set(), () => 0).map((t) => t.id);
    expect(ids[0]).toBe("b");
  });
  it("senza rete continua con quello che sa", async () => {
    expect(await relatedArtists("Oasis", [], () => Promise.reject(new Error("rete")))).toEqual(
      new Set(),
    );
  });
});
