import { describe, expect, it } from "vitest";

import { identifyArtist, searchArtists } from "@/lib/lookup";
import { sortCovers, type FoundPicture } from "@/lib/pictures";
import { correctArtist, normalizeReleases } from "@/lib/releases";

const namesakes = [
  { id: 1, name: "Meg", nb_fan: 23 },
  { id: 2, name: "MEG", nb_fan: 90_000 },
  { id: 3, name: "Meg", nb_fan: 4000 },
  { id: 4, name: "Meg Myers", nb_fan: 500_000 },
];

const catalogue = (records: unknown[]) => (path: string) =>
  Promise.resolve({ data: path.startsWith("search/artist") ? namesakes : records });

describe("riconoscere un artista tra quelli con lo stesso nome", () => {
  it("è chi ha fatto i dischi della libreria", async () => {
    const ask = catalogue([
      { title: "Psychodelice", artist: { id: 4, name: "Meg Myers" } },
      { title: "Altro", artist: { id: 1, name: "Meg" } },
      { title: "PSYCHODELICE", artist: { id: 3, name: "Meg" } },
    ]);
    expect((await identifyArtist("Meg", ["Psychodelice"], ask))?.id).toBe(3);
  });
  it("si trova anche quando la ricerca del nome lo ha lasciato fuori", async () => {
    const ask = (path: string) =>
      path === "artist/9"
        ? Promise.resolve({ id: 9, name: "Meg", nb_fan: 1 })
        : catalogue([{ title: "Psychodelice", artist: { id: 9, name: "Meg" } }])(path);
    const found = await searchArtists("Meg", ["Psychodelice"], ask);
    expect(found.map((a) => a.id)).toEqual([9, 2, 3, 1, 4]);
    expect(found[0]?.proof).toBe("Psychodelice");
  });
  it("senza dischi in comune è il più seguito, ma mai uno con un altro nome", async () => {
    expect((await identifyArtist("Meg", ["Sconosciuto"], catalogue([])))?.id).toBe(2);
    expect(await identifyArtist("Megh", [], catalogue([]))).toBeNull();
  });
});

describe("copertine trovate", () => {
  it("mette prima quella cercata e toglie i doppioni", () => {
    const picture = (artist: string, title: string, url = title): FoundPicture => ({
      artist,
      title,
      url,
      from: "Deezer",
    });
    const sorted = sortCovers(
      [
        picture("Altri", "Tributo a Meg"),
        picture("Meg", "Psychodelice"),
        picture("Meg", "Psychodelice (Remix)", "Psychodelice"),
        picture("Meg", "Maria"),
      ],
      "Meg Psychodelice",
    );
    expect(sorted.map((p) => p.title)).toEqual(["Psychodelice", "Maria", "Tributo a Meg"]);
  });
});

describe("novità dopo aver corretto un artista", () => {
  const release = (artist: string) => ({
    id: 1,
    title: "Disco",
    artist,
    cover: "",
    date: "2026-12-01",
    kind: "album",
  });
  it("dimentica quelle dell'omonimo e lo guarda di nuovo", () => {
    const state = normalizeReleases({
      items: [release("Meg"), release("Muse")],
      ids: { meg: 1, muse: 2 },
      checked: { meg: 5, muse: 5 },
      sure: true,
    });
    const next = correctArtist(state, "Meg");
    expect(next.items.map((r) => r.artist)).toEqual(["Muse"]);
    expect(next.ids).toEqual({ muse: 2 });
    expect(next.checked).toEqual({ muse: 5 });
  });
  it("cerca di nuovo gli artisti trovati prima che si distinguessero gli omonimi", () => {
    expect(normalizeReleases({ items: [], ids: { meg: 1 }, checked: {} }).ids).toEqual({});
  });
});
