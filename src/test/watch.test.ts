import { describe, expect, it } from "vitest";

import { note, readDiary } from "@/lib/diary";
import { Watch } from "@/lib/watch";

describe("lettore fermo", () => {
  it("si accorge solo quando il brano non avanza davvero", () => {
    const watch = new Watch(10_000);
    let now = 0;
    const look = (place: string | null, after = 2000) => watch.stuck(place, (now += after));
    for (let i = 0; i < 10; i++) expect(look(`1 ${i}`)).toBe(false);
    // Asleep for a minute, then a single look: not enough to say.
    expect(look("1 9", 60_000)).toBe(false);
    expect(look("1 10")).toBe(false);
    for (let i = 0; i < 4; i++) expect(look("1 10")).toBe(false);
    expect(look("1 10")).toBe(true);
    expect(look("1 10")).toBe(false);
    // Paused by the listener.
    for (let i = 0; i < 10; i++) expect(look(null)).toBe(false);
  });

  it("tiene solo le ultime righe del diario", () => {
    for (let i = 0; i < 200; i++) note(`riga ${i}`);
    expect(readDiary()).toHaveLength(150);
    expect(readDiary().at(-1)).toContain("riga 199");
  });
});
