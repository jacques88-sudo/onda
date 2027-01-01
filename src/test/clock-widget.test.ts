import { describe, expect, it } from "vitest";

import { widgetSongs } from "@/hooks/use-clock-widget";
import { clockSongs } from "@/lib/clock";
import type { Track } from "@/lib/music";

describe("the clock on the home screen", () => {
  it("gets the songs in the order of the clock, each with something to show", () => {
    const track = (id: string, title: string, cover_id: string | null) =>
      ({ id, artist: "Uma", title, album: title, duration_seconds: 100, cover_id }) as Track;
    const songs = clockSongs(
      [track("a", "Otto", "c1"), track("b", "Sette", null)],
      [
        ["8:05", "Uma", "Otto", 1, 100, "Otto e cinque"],
        ["7:00", "Uma", "Sette", 1, 100, "Le sette"],
      ],
    );
    const [first, second] = widgetSongs(songs);
    expect(first).toMatchObject({ minute: 420, title: "Sette", artist: "Uma", words: "Le sette" });
    expect(first?.cover).toMatch(/^plain-\d+$/);
    expect(second).toMatchObject({ minute: 485, cover: "c1" });
  });
});
