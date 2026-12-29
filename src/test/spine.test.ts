import { describe, expect, it } from "vitest";

import {
  cardFor,
  clearBackground,
  contrast,
  keepHue,
  normalizeCuts,
  pickColors,
  plainInk,
  printedSpine,
  readBackground,
  readLogo,
  readSpine,
  type Rgb,
} from "@/lib/spine";

const picture = (side: number, at: (x: number, y: number) => Rgb) =>
  new Uint8ClampedArray(
    Array.from({ length: side * side }, (_, i) => [
      ...at(i % side, Math.floor(i / side)),
      255,
    ]).flat(),
  );
const numbers = (css: string) => (css.match(/\d+/g) ?? []).map(Number) as unknown as Rgb;

describe("Colours of a spine", () => {
  it("takes the card from the cover and the lettering from what stands out on it", () => {
    const { back, ink } = pickColors(
      picture(16, (x, y) => (x > 3 && x < 9 && y === 5 ? [200, 20, 30] : [250, 250, 248])),
      16,
    );
    expect(back).toEqual([250, 250, 248]);
    expect(ink).toEqual([200, 20, 30]);
  });
  it("always leaves lettering that can be read", () => {
    for (let v = 0; v <= 255; v += 5) {
      const flat = pickColors(
        picture(8, () => [v, v, v]),
        8,
      );
      expect(contrast(flat.back, flat.ink)).toBeGreaterThanOrEqual(4.5);
      expect(contrast([v, 90, 40], plainInk([v, 90, 40]))).toBeGreaterThanOrEqual(4.5);
    }
  });
  it("gives a light logo a dark card, and leaves one that already is", () => {
    const { back, ink } = cardFor({ back: "rgb(240 240 240)", ink: "rgb(0 0 0)" }, true);
    expect(contrast(numbers(back), [255, 255, 255])).toBeGreaterThan(4.5);
    expect(contrast(numbers(back), numbers(ink))).toBeGreaterThanOrEqual(4.5);
    const night = { back: "rgb(10 10 30)", ink: "rgb(255 200 0)" };
    expect(cardFor(night, true)).toEqual(night);
  });
});

describe("Lettering cut out of a cover", () => {
  it("clears what is behind the letters and keeps their colour", () => {
    const data = picture(12, (x, y) =>
      x > 3 && x < 8 && y > 3 && y < 8 ? [180, 20, 40] : [240, 238, 236],
    );
    const { color, spread } = readBackground(data, 12, 12);
    expect(color).toEqual([240, 238, 236]);
    clearBackground(data, color, spread);
    expect(data[3]).toBe(0);
    const letter = (5 * 12 + 5) * 4;
    expect([...data.slice(letter, letter + 4)]).toEqual([180, 20, 40, 255]);
  });
  it("finds coloured letters across light and dark, and leaves a coloured photo alone", () => {
    const data = picture(20, (x, y) =>
      y === 9 ? [190, 25, 45] : x < 10 ? [245, 245, 245] : [15, 15, 18],
    );
    expect(keepHue(data)).toBe(true);
    expect(data[(9 * 20 + 3) * 4 + 3]).toBe(255);
    expect(data[(9 * 20 + 16) * 4 + 3]).toBe(255);
    expect(data[3]).toBe(0);
    expect(data[19 * 4 + 3]).toBe(0);
    expect(keepHue(picture(20, (x) => [200, 60 + x, 20]))).toBe(false);
    expect(keepHue(picture(20, (x) => [x * 9, x * 9, x * 9]))).toBe(false);
  });
  it("leaves out what is not lettering when reading it back", () => {
    const good = { back: "a", ink: "b", pieces: [{ src: "data:image/webp;base64,x", ratio: 3 }] };
    const web = { ...good, pieces: [{ src: "https://example.org/x.png", ratio: 3 }] };
    expect(normalizeCuts({ good, web, none: null, no: { back: 1 } })).toEqual({ good });
    expect(normalizeCuts([good])).toEqual({});
  });
});

describe("Names and spines found online", () => {
  const artists = [
    { strArtist: "Moby Grape", strArtistLogo: "https://x.org/no.png" },
    { strArtist: "MOBY", strArtistLogo: "https://x.org/moby.png" },
  ];
  it("takes only the very same artist", () => {
    expect(readLogo({ artists }, "Moby")).toBe("https://x.org/moby.png");
    expect(readLogo({ artists }, "Mob")).toBeNull();
    expect(readLogo({ artists: null }, "Moby")).toBeNull();
    expect(
      readLogo({ artists: [{ strArtist: "東京", strArtistLogo: "https://x.org/a.png" }] }, "大阪"),
    ).toBeNull();
  });
  it("leaves out a namesake from another country for an Italian artist", () => {
    const from = (strCountry: string | null, strCountryCode: string | null) => ({
      artists: [
        { strArtist: "MEG", strArtistLogo: "https://x.org/meg.png", strCountry, strCountryCode },
      ],
    });
    const url = "https://x.org/meg.png";
    expect(readLogo(from("Hiroshima, Japan", "JP"), "Meg", true)).toBeNull();
    expect(readLogo(from("Madrid, Spain", ""), "Meg", true)).toBeNull();
    expect(readLogo(from("Hiroshima, Japan", "JP"), "Meg")).toBe(url);
    expect(readLogo(from("Molfetta, BA", "IT"), "Meg", true)).toBe(url);
    expect(readLogo(from(" Siena, Italy", null), "Meg", true)).toBe(url);
    expect(readLogo(from(null, null), "Meg", true)).toBe(url);
  });
  it("knows a sleeve seen by the listener", () => {
    expect(printedSpine("Meg", "Psychodelice")).not.toBeNull();
    expect(printedSpine("Meg", "Maria")).toBeNull();
  });
  it("takes a spine only for the very same record", () => {
    const album = [
      { strArtist: "Moby", strAlbum: "Play", strAlbumSpine: "https://x.org/play.jpg" },
      { strArtist: "Moby", strAlbum: "18", strAlbumSpine: null },
    ];
    expect(readSpine({ album }, "Moby", "Play")).toBe("https://x.org/play.jpg");
    expect(readSpine({ album }, "Moby", "18")).toBeNull();
    expect(readSpine({ album }, "Meg", "Play")).toBeNull();
  });
});
