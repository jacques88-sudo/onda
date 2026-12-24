import { describe, expect, it } from "vitest";

import { possibleDuplicates, splitAlbums, withoutGenre, withoutYear } from "@/lib/cleanup";
import type { PlayStat, Track } from "@/lib/db";
import { buildMixes } from "@/lib/mixes";
import { overlapLength, overlapVolumes } from "@/lib/decks";
import { listYears, searchLibrary } from "@/lib/search";
import { normalizePlayback } from "@/lib/settings";
import { historyByDay, libraryStats } from "@/lib/stats";

const track = (id: string, extra: Partial<Track> = {}): Track => ({
  id,
  title: id,
  artist: "Artista",
  album: "Album",
  genres: [],
  duration_seconds: 200,
  track_no: null,
  year: null,
  cover_id: null,
  cover_checked: false,
  mime_type: "audio/mpeg",
  size_bytes: 1000,
  liked: false,
  created_at: 0,
  ...extra,
});
const ids = (list: Track[]) => list.map((t) => t.id);

describe("pulizia della libreria", () => {
  it("trova lo stesso album scritto in modi leggermente diversi", () => {
    const groups = splitAlbums([
      track("a", { album: "Back in Black" }),
      track("b", { album: "Back in Black" }),
      track("c", { album: "back in black " }),
      track("d", { album: "Back In Black!" }),
      track("e", { album: "Altro" }),
    ]);
    expect(groups).toHaveLength(1);
    // The most used spelling comes first: it is the one offered to keep.
    expect(groups[0]?.variants[0]).toMatchObject({ name: "Back in Black" });
    expect(groups[0]?.variants.map((v) => v.name).sort()).toEqual(
      ["Back In Black!", "Back in Black", "back in black"].sort(),
    );
  });
  it("non unisce album davvero diversi", () => {
    expect(
      splitAlbums([
        track("a", { album: "Greatest Hits" }),
        track("b", { album: "Greatest Hits II" }),
      ]),
    ).toEqual([]);
  });
  it("elenca i brani senza anno e senza genere", () => {
    const list = [track("a", { year: 1990, genres: ["Rock"] }), track("b", { genres: [" "] })];
    expect(ids(withoutYear(list))).toEqual(["b"]);
    expect(ids(withoutGenre(list))).toEqual(["b"]);
  });
  it("segnala come possibili doppioni lo stesso titolo e artista con durata entro tre secondi", () => {
    const groups = possibleDuplicates([
      track("a", { title: "Azzurro", album: "Uno", duration_seconds: 220 }),
      track("b", { title: "azzurro", album: "Raccolta", duration_seconds: 222 }),
      track("c", { title: "Azzurro", duration_seconds: 300 }),
      track("d", { title: "Altro" }),
    ]);
    expect(groups.map(ids)).toEqual([["a", "b"]]);
  });
});

describe("ricerca globale", () => {
  const library = [
    track("a", {
      title: "Bohemian Rhapsody",
      artist: "Queen",
      album: "A Night at the Opera",
      year: 1975,
      duration_seconds: 355,
    }),
    track("b", {
      title: "Perché no",
      artist: "Lucio Battisti",
      album: "Una donna per amico",
      year: 1978,
      liked: true,
      duration_seconds: 170,
    }),
    track("c", {
      title: "Radio Ga Ga",
      artist: "Queen",
      album: "The Works",
      year: 1984,
      genres: ["Rock"],
      duration_seconds: 400,
    }),
  ];
  it("cerca tra brani, album e artisti ignorando maiuscole e accenti", () => {
    const found = searchLibrary(library, { q: "queen" });
    expect(ids(found.tracks)).toEqual(["a", "c"]);
    expect(found.artists.map((a) => a.name)).toEqual(["Queen"]);
    expect(found.albums.map((a) => a.name)).toEqual(["A Night at the Opera", "The Works"]);
    expect(ids(searchLibrary(library, { q: "perche battisti" }).tracks)).toEqual(["b"]);
  });
  it("elenca gli anni con il numero di brani e filtra per anno", () => {
    expect(ids(searchLibrary(library, { year: 1978 }).tracks)).toEqual(["b"]);
    const years = listYears([...library, track("d", { year: 1984, duration_seconds: 100 })]);
    expect(years.map((y) => [y.year, y.count, y.seconds])).toEqual([
      [1984, 2, 500],
      [1978, 1, 170],
      [1975, 1, years[2]!.seconds],
    ]);
  });
  it("filtra per decennio, preferiti, durata e genere", () => {
    expect(ids(searchLibrary(library, { decade: 1970 }).tracks)).toEqual(["a", "b"]);
    expect(ids(searchLibrary(library, { liked: true }).tracks)).toEqual(["b"]);
    expect(ids(searchLibrary(library, { length: "short" }).tracks)).toEqual(["b"]);
    expect(ids(searchLibrary(library, { length: "long" }).tracks)).toEqual(["c"]);
    expect(ids(searchLibrary(library, { q: "queen", genre: "rock" }).tracks)).toEqual(["c"]);
  });
});

describe("mix intelligenti", () => {
  const DAY = 86_400_000;
  const now = 400 * DAY;
  const tracks = [
    ...["a", "b", "c", "d"].map((id) => track(id, { year: 1983, genres: ["Rock"] })),
    track("e", { year: 1991 }),
  ];
  const plays: PlayStat[] = [
    { id: "a", count: 3, last_played: now - 90 * DAY },
    { id: "b", count: 9, last_played: now - 2 * DAY },
  ];
  const mixes = buildMixes(tracks, plays, now);

  it("crea un mix per decennio e per genere quando ci sono abbastanza brani", () => {
    expect(mixes.map((m) => m.id)).toEqual(["forgotten", "decade-1980", "genre-rock"]);
    expect(ids(mixes[1]?.tracks ?? []).sort()).toEqual(["a", "b", "c", "d"]);
  });
  it("mette tra i dimenticati solo i brani ascoltati più di due mesi fa", () => {
    expect(ids(mixes[0]?.tracks ?? [])).toEqual(["a"]);
  });
  it("tiene lo stesso ordine per tutto il giorno", () => {
    const later = buildMixes(tracks, plays, now + 3_600_000);
    expect(ids(later[1]?.tracks ?? [])).toEqual(ids(mixes[1]?.tracks ?? []));
  });
});

describe("dissolvenza tra i brani", () => {
  it("fa entrare il brano nuovo mentre l'altro esce", () => {
    expect(overlapVolumes(0)).toEqual({ out: 1, in: 0 });
    expect(overlapVolumes(1).in).toBe(1);
    const half = overlapVolumes(0.5);
    expect(half.out ** 2 + half.in ** 2).toBeCloseTo(1);
  });
  it("sovrappone solo i brani abbastanza lunghi", () => {
    expect(overlapLength(200, 4)).toBe(4);
    expect(overlapLength(10, 4)).toBeLessThan(0.2);
    expect(overlapLength(200, 0)).toBeLessThan(0.2);
    expect(overlapLength(NaN, 4)).toBe(0);
  });
  it("accetta solo le durate previste", () => {
    expect(normalizePlayback({ overlap: false, fade: 6 })).toEqual({ overlap: false, fade: 6, level: true });
    expect(normalizePlayback({ fade: 99 })).toEqual({ overlap: true, fade: 4, level: true });
    // "No" nelle versioni di prima.
    expect(normalizePlayback({ fade: 0 })).toEqual({ overlap: false, fade: 4, level: true });
    expect(normalizePlayback(null)).toEqual({ overlap: true, fade: 4, level: true });
  });
});

describe("statistiche personali", () => {
  const tracks = [
    track("a", { artist: "Queen", album: "Jazz", duration_seconds: 100 }),
    track("b", { artist: "Queen", album: "Jazz", duration_seconds: 200 }),
    track("c", { artist: "Mina", album: "Studio Uno", duration_seconds: 300 }),
  ];
  const plays: PlayStat[] = [
    { id: "a", count: 2, last_played: 1 },
    { id: "b", count: 1, last_played: 2 },
    { id: "c", count: 2, last_played: 3 },
    { id: "eliminato", count: 50, last_played: 4 },
  ];
  it("somma ascolti e tempo e mette in ordine artisti e album", () => {
    const stats = libraryStats(tracks, plays);
    expect(stats.plays).toBe(5);
    expect(stats.seconds).toBe(1000);
    expect(stats.artists.map((a) => [a.name, a.plays])).toEqual([
      ["Queen", 3],
      ["Mina", 2],
    ]);
    expect(stats.albums[0]).toMatchObject({ name: "Jazz", detail: "Queen", plays: 3 });
  });
  it("raggruppa la cronologia per giorno dal più recente", () => {
    const morning = new Date(2026, 0, 2, 9).getTime();
    const days = historyByDay(
      [
        { track_id: "a", at: new Date(2026, 0, 1, 22).getTime() },
        { track_id: "c", at: morning },
        { track_id: "eliminato", at: morning + 1 },
        { track_id: "b", at: morning + 60_000 },
      ],
      tracks,
    );
    expect(days.map((d) => d.items.map((i) => i.track.id))).toEqual([["b", "c"], ["a"]]);
  });
});
