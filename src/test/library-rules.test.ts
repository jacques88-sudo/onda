import { describe, expect, it } from "vitest";

import { backupFileName, planParts } from "@/lib/backup";
import type { PlayStat, Track } from "@/lib/db";
import { autoPlaylistTracks, duplicateIndex } from "@/lib/music";
import { countsAsPlay, moveInQueue } from "@/lib/queue";
import { moveHomeItem, normalizeHome, normalizeSound } from "@/lib/settings";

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

describe("brani importati due volte", () => {
  const library = [track("a", { title: "Azzurro", size_bytes: 5_000_000, duration_seconds: 221 })];

  it("riconosce lo stesso file anche se le informazioni sono state corrette", () => {
    const found = duplicateIndex(library).find({
      title: "azzurro (rinominato)",
      artist: "",
      album: "",
      size_bytes: 5_000_000,
      duration_seconds: 221,
    });
    expect(found?.id).toBe("a");
  });

  it("riconosce stesso titolo, artista e album con durata uguale entro due secondi", () => {
    const found = duplicateIndex(library).find({
      title: "  AZZURRO ",
      artist: "artista",
      album: "album",
      size_bytes: 7_300_000,
      duration_seconds: 222.5,
    });
    expect(found?.id).toBe("a");
  });

  it("non confonde una versione diversa dello stesso titolo", () => {
    const found = duplicateIndex(library).find({
      title: "Azzurro",
      artist: "Artista",
      album: "Album",
      size_bytes: 9_000_000,
      duration_seconds: 305,
    });
    expect(found).toBeUndefined();
  });
});

describe("playlist automatiche", () => {
  const tracks = [
    track("a", { created_at: 1 }),
    track("b", { created_at: 3 }),
    track("c", { created_at: 2 }),
  ];
  const plays: PlayStat[] = [
    { id: "a", count: 5, last_played: 10 },
    { id: "c", count: 1, last_played: 20 },
  ];
  const ids = (list: Track[]) => list.map((t) => t.id);

  it("ordina gli ascoltati di recente dal più recente", () => {
    expect(ids(autoPlaylistTracks("recent", tracks, plays))).toEqual(["c", "a"]);
  });
  it("ordina i più ascoltati per numero di ascolti", () => {
    expect(ids(autoPlaylistTracks("top", tracks, plays))).toEqual(["a", "c"]);
  });
  it("ordina gli aggiunti di recente dal più nuovo", () => {
    expect(ids(autoPlaylistTracks("added", tracks, plays))).toEqual(["b", "c", "a"]);
  });
  it("mette tra i mai ascoltati solo i brani senza ascolti", () => {
    expect(ids(autoPlaylistTracks("never", tracks, plays))).toEqual(["b"]);
  });
});

describe("coda riordinabile", () => {
  it("sposta un brano in arrivo senza cambiare quello in ascolto", () => {
    expect(moveInQueue(["a", "b", "c", "d"], 0, 3, 1)).toEqual({ queue: ["a", "d", "b", "c"], index: 0 });
  });
  it("non lascia cadere un brano prima di quello in ascolto", () => {
    expect(moveInQueue(["a", "b", "c", "d"], 1, 3, 0)).toEqual({ queue: ["a", "b", "d", "c"], index: 1 });
  });
  it("non sposta il brano in ascolto", () => {
    expect(moveInQueue(["a", "b", "c"], 1, 1, 2)).toEqual({ queue: ["a", "b", "c"], index: 1 });
  });
});

describe("conteggio degli ascolti", () => {
  it("conta un ascolto dopo 30 secondi, o metà brano se è più corto", () => {
    expect(countsAsPlay(29, 200)).toBe(false);
    expect(countsAsPlay(30, 200)).toBe(true);
    expect(countsAsPlay(9, 20)).toBe(false);
    expect(countsAsPlay(10, 20)).toBe(true);
  });
});

describe("backup diviso in parti", () => {
  it("riempie ogni parte fino al limite e tiene da solo un file più grande del limite", () => {
    expect(planParts([40, 50, 30, 200, 10], 100)).toEqual([[0, 1], [2], [3], [4]]);
  });
  it("numera i file solo quando le parti sono più di una", () => {
    const day = new Date("2026-12-22T10:00:00Z");
    expect(backupFileName("full", day, { n: 1, of: 1 })).toBe("onda-backup-2026-12-22.zip");
    expect(backupFileName("full", day, { n: 2, of: 12 })).toBe("onda-backup-2026-12-22-parte-02-di-12.zip");
    expect(backupFileName("info", day)).toBe("onda-informazioni-2026-12-22.zip");
  });
});

describe("impostazioni salvate", () => {
  it("mantiene l'ordine scelto per la Home e mette le sezioni nuove al loro posto", () => {
    const saved = [{ id: "artists", visible: false }, { id: "albums", visible: true }, { id: "boh" }];
    expect(normalizeHome(saved).map((item) => item.id)).toEqual(["moods", "artists", "recent", "top", "playlists", "albums"]);
    expect(normalizeHome(saved)[1]?.visible).toBe(false);
  });
  it("scambia due sezioni vicine", () => {
    const moved = moveHomeItem(normalizeHome(null), 1, -1);
    expect(moved.slice(0, 2).map((item) => item.id)).toEqual(["albums", "moods"]);
  });
  it("tiene l'equalizzatore entro ±12 dB e spento se non impostato", () => {
    expect(normalizeSound(null).eq).toBe(false);
    expect(normalizeSound({ eq: true, preset: "rock", gains: [40, -40, 1, 2, 3] }).gains).toEqual([12, -12, 1, 2, 3]);
  });
});
