import { describe, expect, it } from "vitest";

import type { Track } from "@/lib/music";
import { describeSmart, NEW_SMART, normalizeSmart, smartTracks } from "@/lib/smart";

const now = Date.parse("2026-12-22T12:00:00Z");
const ago = (days: number) => now - days * 86_400_000;
const song = (id: string, genre: string, year: number) =>
  ({
    id,
    title: id,
    artist: "X",
    genres: [genre],
    year,
    liked: false,
    created_at: 0,
  }) as unknown as Track;
const library = [
  song("a", "Rock", 1991),
  song("b", "Rock", 1999),
  song("c", "Rock", 2001),
  song("d", "Pop", 1995),
  song("e", "rock", 1994),
];
const plays = [
  { id: "a", count: 9, last_played: ago(3) },
  { id: "b", count: 2, last_played: ago(40) },
];

describe("playlist intelligenti", () => {
  const rules = {
    ...NEW_SMART,
    id: "1",
    genres: ["Rock"],
    decades: [1990],
    heard: "month",
  } as const;
  it("rock anni '90 non ascoltato da un mese", () => {
    const found = smartTracks({ ...rules, genres: ["Rock"], decades: [1990] }, library, plays, now);
    expect(found.map((t) => t.id).sort()).toEqual(["b", "e"]);
    expect(describeSmart({ ...rules, genres: ["Rock"], decades: [1990] })).toBe(
      "Rock · Anni 1990 · Non ascoltati da un mese",
    );
  });
  it("rispetta l'ordine e il numero di brani", () => {
    const all = { ...NEW_SMART, id: "2", order: "most", limit: 25 } as const;
    const most = smartTracks({ ...all, genres: [], decades: [] }, library, plays, now);
    expect(most.slice(0, 2).map((t) => t.id)).toEqual(["a", "b"]);
  });
  it("scarta le regole salvate male", () => {
    expect(normalizeSmart([{ id: "1", name: "Ok", heard: "boh", limit: 7 }, 3])).toEqual([
      { ...NEW_SMART, id: "1", name: "Ok" },
    ]);
  });
});
