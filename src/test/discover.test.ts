import { describe, expect, it } from "vitest";

import {
  EMPTY_DISCOVER,
  LIST_SIZE,
  makeDiscover,
  normalizeDiscover,
  pickSeeds,
  songKey,
  weekOf,
} from "@/lib/discover";
import { newTrack } from "@/lib/import";
import { groupAlbums, letterOf, type Track } from "@/lib/music";

const track = (artist: string, title: string, album = "Album", genre = "Pop"): Track =>
  newTrack({
    title,
    artist,
    album,
    genres: [genre],
    duration_seconds: 200,
    track_no: null,
    year: null,
    mime_type: "audio/mpeg",
    size_bytes: 1,
    cover_id: null,
  });

const library = Array.from({ length: 40 }, (_, i) => track(`Artista ${i}`, "Successo 0"));

/** A small catalogue: artist n has id n; its neighbours are 1000+n*10 and an artist of the library. */
const catalogue = async (path: string) => {
  const q = /search\/artist.*q=(.+)$/.exec(path);
  if (q) {
    const name = decodeURIComponent(q[1]!);
    return {
      data: [
        { id: 9, name: "Altro" },
        { id: Number(name.split(" ")[1]), name },
      ],
    };
  }
  const [, id = "", kind] = /artist\/(\d+)\/(related|top)/.exec(path) ?? [];
  if (kind === "related") {
    return {
      data: [
        { id: 1, name: "Artista 1" },
        ...[0, 1, 2].map((n) => ({ id: 1000 + Number(id) * 10 + n, name: `Vicino ${id}-${n}` })),
      ],
    };
  }
  const n = Number(id);
  const name = n < 1000 ? `Artista ${n}` : `Vicino ${Math.floor((n - 1000) / 10)}-${n % 10}`;
  return {
    data: [0, 1, 2, 3].map((s) => ({
      id: n * 100 + s,
      title: s === 3 ? "Successo 3 (Live)" : `Successo ${s}`,
      duration: 180,
      artist: { id: n, name },
      album: { title: "Disco", cover_medium: "https://x/y.jpg" },
    })),
  };
};

describe("Scopri", () => {
  it("la settimana comincia di lunedì", () => {
    expect(weekOf(new Date(2026, 11, 22))).toBe("2026-12-21");
    expect(weekOf(new Date(2026, 11, 27))).toBe("2026-12-21");
    expect(weekOf(new Date(2026, 11, 28))).toBe("2026-12-28");
  });

  it("riconosce lo stesso brano in versioni scritte diversamente", () => {
    expect(songKey("Björk", "Jóga - 2011 Remaster")).toBe(songKey("bjork", "Joga (feat. X)"));
  });

  it("propone solo brani che mancano, quasi tutti di artisti nuovi, e mai due volte", async () => {
    const owned = new Set(library.map((t) => songKey(t.artist, t.title)));
    const first = await makeDiscover(library, EMPTY_DISCOVER, "2026-12-21", undefined, catalogue);
    expect(first.songs).toHaveLength(LIST_SIZE);
    const keys = first.songs.map((s) => songKey(s.artist, s.title));
    expect(new Set(keys).size).toBe(LIST_SIZE);
    expect(keys.some((k) => owned.has(k))).toBe(false);
    expect(first.songs.some((s) => /live/i.test(s.title))).toBe(false);
    const familiar = first.songs.filter((s) => !s.fresh);
    expect(familiar).toHaveLength(5);
    expect(first.songs.filter((s) => s.fresh).every((s) => s.artist.startsWith("Vicino"))).toBe(
      true,
    );
    const second = await makeDiscover(library, first, "2026-12-28", undefined, catalogue);
    expect(second.songs.some((s) => keys.includes(songKey(s.artist, s.title)))).toBe(false);
    expect(normalizeDiscover(JSON.parse(JSON.stringify(second)))).toEqual(second);
  });

  it("lascia fuori Natale e Disney e dà il turno a chi non è uscito da poco", () => {
    const tracks = [
      track("Bublé", "a", "x", "Natale"),
      track("Elsa", "b", "x", "Disney"),
      track("Björk", "c"),
      track("Mina", "d"),
    ];
    expect(pickSeeds(tracks, ["bjork"])).toEqual(["Mina", "Björk"]);
  });

  it("senza catalogo si ferma con un errore e non perde la lista", async () => {
    await expect(
      makeDiscover(library, EMPTY_DISCOVER, "x", undefined, () =>
        Promise.reject(new Error("rete")),
      ),
    ).rejects.toThrow();
  });
});

describe("lettere dello scaffale", () => {
  it("ignora The e gli accenti, e mette numeri e simboli insieme", () => {
    expect(
      ["The Beatles", "Ásgeir", "883", "÷", "La Bouche", "The The", "Thegiornalisti"].map(letterOf),
    ).toEqual(["B", "A", "#", "#", "L", "T", "T"]);
  });
});

describe("album con lo stesso nome", () => {
  it("li separa per artista, ma tiene unito un film Disney", () => {
    const albums = groupAlbums([
      track("Mietta", "a", "Canzoni"),
      track("Lucio Dalla", "b", "Canzoni"),
      track("Lucio  Dalla", "c", "Canzoni"),
      track("Uno", "d", "Coco", "Disney"),
      track("Due", "e", "Coco", "Disney"),
    ]);
    expect(albums.map((a) => [a.name, a.artist, a.tracks.length])).toEqual([
      ["Canzoni", expect.stringMatching(/Lucio\s+Dalla/), 2],
      ["Canzoni", "Mietta", 1],
      ["Coco", "Artisti vari", 2],
    ]);
  });
});
