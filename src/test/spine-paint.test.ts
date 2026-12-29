import { describe, expect, it } from "vitest";

import { hashOf } from "@/hooks/use-spine";
import { kindOf, spineTilt, spineWidth } from "@/lib/spine-paint";

const seeds = Array.from({ length: 2000 }, (_, i) => hashOf(`Album ${i}\u0000Artista ${i % 90}`));

describe("spines of a full shelf", () => {
  it("keeps every record as it was", () => {
    for (const seed of seeds.slice(0, 20)) {
      expect(kindOf(seed)).toBe(kindOf(seed));
      expect(spineWidth(seed, 4, false)).toBe(spineWidth(seed, 4, false));
    }
  });
  it("makes them thin, a little more with many songs", () => {
    const widths = seeds.map((seed) => spineWidth(seed, 1, false));
    expect(Math.min(...widths)).toBeGreaterThanOrEqual(11.5);
    expect(Math.max(...widths)).toBeLessThan(14.5);
    expect(spineWidth(seeds[0]!, 20, false)).toBeLessThanOrEqual(17);
    expect(spineWidth(seeds[0]!, 1, true)).toBe(17.5);
  });
  it("leaves about half of them nearly black and all of them almost straight", () => {
    const dark = seeds.filter((seed) => kindOf(seed) === "dark").length / seeds.length;
    expect(dark).toBeGreaterThan(0.42);
    expect(dark).toBeLessThan(0.58);
    expect(seeds.every((seed) => Math.abs(Number(spineTilt(seed))) <= 0.22)).toBe(true);
  });
});
