import { describe, expect, it } from "vitest";

import {
  describeTastes,
  EMPTY_DISCOVER,
  listensByArtist,
  listTastes,
  makeDiscover,
  matchesTaste,
  pickSeeds,
} from "@/lib/discover";
import { newTrack } from "@/lib/import";
import type { Track } from "@/lib/music";
import { fillFolder, normalizeFolders } from "@/lib/playlist-folders";
import { ideasFor } from "@/lib/radio";
import { NEW_SMART, smartTracks } from "@/lib/smart";
import { byTempo, tempoOf } from "@/lib/tempo";

const track = (artist: string, title: string, genre: string, folder = "Stranieri"): Track => ({
  ...newTrack({
    title,
    artist,
    album: "Album",
    genres: [genre],
    duration_seconds: 200,
    track_no: null,
    year: 1990,
    mime_type: "audio/mpeg",
    size_bytes: 1,
    cover_id: null,
  }),
  path: `${folder}/A/${artist}/${title}.mp3`,
});

/** Drums at a given rhythm, a tone under them and some noise. */
function song(bpm: number, seconds = 40, rate = 11_025): Float32Array {
  const out = new Float32Array(seconds * rate);
  let seed = 7;
  const noise = () => (seed = (seed * 16807) % 2147483647) / 1073741823.5 - 1;
  const beat = (60 / bpm) * rate;
  for (let i = 0; i < out.length; i++) {
    const n = Math.floor(i / beat);
    const t = (i - n * beat) / rate;
    const off = ((i + beat / 2) % beat) / rate;
    const kick = Math.sin(2 * Math.PI * 60 * t) * Math.exp(-t * 20);
    const snare = n % 2 === 1 ? noise() * Math.exp(-t * 25) * 0.6 : 0;
    const hat = noise() * Math.exp(-off * 80) * 0.2;
    out[i] = 0.5 * (kick + snare + hat) + 0.1 * Math.sin((2 * Math.PI * 220 * i) / rate);
  }
  return out;
}

describe("rhythm", () => {
  it.each([75, 90, 104, 120, 128, 140])("hears %i beats a minute", (bpm) => {
    expect(Math.abs(tempoOf(song(bpm)) - bpm)).toBeLessThanOrEqual(1);
  });

  it("hears none in silence", () => {
    expect(tempoOf(new Float32Array(40 * 11_025))).toBe(0);
    expect(tempoOf(new Float32Array(100))).toBe(0);
  });

  it("puts songs without a beat last, also in smart playlists", () => {
    const songs = [140, 0, 80, undefined, 100].map((bpm, i) => ({
      ...track(`A${i}`, `T${i}`, "Rock"),
      ...(bpm === undefined ? {} : { bpm }),
    }));
    const order = (list: Track[]) => list.map((t) => t.bpm ?? null).slice(0, 3);
    expect(order(byTempo(songs))).toEqual([80, 100, 140]);
    const rules = { ...NEW_SMART, id: "x", order: "tempo" as const };
    expect(order(smartTracks(rules, songs, []))).toEqual([80, 100, 140]);
  });
});

describe("ideas for a playlist", () => {
  const rock = Array.from({ length: 12 }, (_, i) => track(`Rock ${i}`, "Uno", "Rock"));
  const other = Array.from({ length: 12 }, (_, i) => track(`House ${i}`, "Uno", "House"));
  const xmas = Array.from({ length: 6 }, (_, i) => track(`Natale ${i}`, "Uno", "Natale"));
  const library = [...other, ...xmas, ...rock];

  it("proposes close songs it does not have, one for each artist", () => {
    const ideas = ideasFor(rock.slice(0, 3), [...library, track("Rock 5", "Due", "Rock")]);
    expect(ideas.slice(0, 9).every((t) => t.genres?.[0] === "Rock")).toBe(true);
    expect(new Set(ideas.map((t) => t.artist)).size).toBe(ideas.length);
    expect(ideas.some((t) => rock.slice(0, 3).includes(t))).toBe(false);
    expect(ideas.some((t) => t.genres?.[0] === "Natale")).toBe(false);
  });

  it("stays at Christmas for a Christmas playlist", () => {
    expect(ideasFor(xmas.slice(0, 2), library).map((t) => t.genres?.[0])).toEqual(
      Array(4).fill("Natale"),
    );
    expect(ideasFor([], library)).toEqual([]);
  });
});

describe("tastes for Scopri", () => {
  const library = [
    track("Litfiba", "A", "Rock", "Italiani"),
    track("Björk", "B", "Elettronica"),
    track("Avicii", "C", "House"),
    track("Mina", "D", "Natale", "Natale"),
  ];

  it("lists genres and folders, without those of a moment", () => {
    const { folders, genres } = listTastes(library);
    expect(folders.sort()).toEqual(["cartella:Italiani", "cartella:Stranieri"]);
    expect(genres).not.toContain("Natale");
    expect(matchesTaste(library[0]!, "cartella:Italiani")).toBe(true);
    expect(matchesTaste(library[1]!, "cartella:Italiani")).toBe(false);
  });

  it("starts only from the artists of what was chosen, and remembers it", async () => {
    const asked: string[] = [];
    const ask = async (path: string) => {
      const name = decodeURIComponent(/q=(.+)$/.exec(path)?.[1] ?? "");
      if (name) asked.push(name);
      if (name) return { data: [{ id: 1, name }] };
      if (path.includes("related")) return { data: [{ id: 2, name: "Vicino" }] };
      return { data: [{ id: 3, title: "Nuovo", artist: { id: 2, name: "Vicino" } }] };
    };
    const state = { ...EMPTY_DISCOVER, tastes: ["Rock", "House"] };
    const next = await makeDiscover(library, state, "2026-12-28", undefined, ask);
    expect(asked.sort()).toEqual(["Avicii", "Litfiba"]);
    expect(next.tastes).toEqual(["Rock", "House"]);
  });
});

describe("listens for Scopri", () => {
  const now = Date.now();
  const library = Array.from({ length: 100 }, (_, i) => track(`Artista ${i}`, "Uno", "Rock"));
  const xmas = track("Bublé", "Uno", "Natale");
  const plays = (t: Track, times: number, at = now) =>
    Array.from({ length: times }, () => ({ track_id: t.id, at }));

  it("counts these days only, without the music of a moment", () => {
    const listens = listensByArtist(
      [...library, xmas],
      [
        ...plays(library[0]!, 3),
        ...plays(library[1]!, 5, now - 90 * 86_400_000),
        ...plays(xmas, 9),
        { track_id: "gone", at: now },
      ],
      now,
    );
    expect([...listens.values()]).toEqual([{ name: "Artista 0", count: 3 }]);
    expect(describeTastes(["cartella:Italiani", "Rock"], listens)).toBe(
      "Per la lista di Scopri: Italiani, Rock.\nIn questo periodo ascolto: Artista 0 (3).",
    );
    expect(describeTastes([], new Map())).toBe("Per la lista di Scopri: tutti i generi.");
  });

  it("starts about half from what is played and half from the library", () => {
    const history = library.slice(0, 10).flatMap((t) => plays(t, 10));
    const listens = listensByArtist(library, history, now);
    const share = (heard?: typeof listens) => {
      let first = 0;
      for (let i = 0; i < 2000; i++)
        if (listens.has(pickSeeds(library, [], Math.random, heard)[0]!.toLowerCase())) first++;
      return first / 2000;
    };
    expect(share()).toBeCloseTo(0.1, 1);
    expect(share(listens)).toBeGreaterThan(0.48);
    expect(share(listens)).toBeLessThan(0.62);
  });
});

describe("folders of playlists", () => {
  it("keeps a playlist in one folder only", () => {
    const folders = normalizeFolders([
      { id: "a", name: "Feste", playlists: ["1", "2", 3] },
      { id: "b", name: "Auto", playlists: ["2", "4"] },
      "x",
    ]);
    expect(folders.map((f) => f.playlists)).toEqual([["1", "2"], ["4"]]);
    expect(fillFolder(folders, "b", ["1", "4"]).map((f) => f.playlists)).toEqual([
      ["2"],
      ["1", "4"],
    ]);
  });
});
