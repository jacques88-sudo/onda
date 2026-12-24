import { describe, expect, it } from "vitest";

import { EMPTY_DISCOVER, normalizeDiscover, type Suggestion } from "@/lib/discover";
import type { Track } from "@/lib/music";
import { readWeekly, receiveWeekly } from "@/lib/weekly";

const track = (artist: string, title: string) => ({ artist, title }) as Track;
const list = {
  week: "2026-12-28",
  songs: [
    { artist: "Mina", title: "Se telefonando" },
    { artist: "Nada", title: "Amore disperato" },
    { artist: "Mina", title: "Città vuota" },
    { artist: "Ignoto", title: "Mai sentita" },
  ],
};
const lookUp = async (song: Suggestion) => {
  if (song.artist === "Ignoto") throw new Error("catalogue unavailable");
  return { ...song, id: song.title.length, cover: "https://x/c.jpg" };
};

describe("the list of the week made elsewhere", () => {
  it("reads only well made lists", () => {
    expect(readWeekly(list)).toEqual(list);
    expect(readWeekly({ week: "presto", songs: list.songs })).toBeNull();
    expect(readWeekly({ week: "2026-12-28", songs: [null, { artist: "x" }] })).toBeNull();
    expect(readWeekly("<!doctype html>")).toBeNull();
  });

  it("leaves out what the listener has and keeps what the catalogue does not know", async () => {
    const kept = { ...EMPTY_DISCOVER, saved: [{ id: -1, title: "A" } as Suggestion] };
    const next = await receiveWeekly(
      list,
      [track("Mina", "Se Telefonando")],
      { ...kept, proposed: ["vecchio|brano"] },
      undefined,
      lookUp,
    );
    expect(next.songs.map((s) => [s.title, s.fresh])).toEqual([
      ["Amore disperato", true],
      ["Città vuota", false],
      ["Mai sentita", true],
    ]);
    expect(next.songs[2]!.id).toBeLessThan(-1);
    expect(next.saved).toEqual(kept.saved);
    expect(next.proposed).toHaveLength(4);
    expect(next.week).toBe("2026-12-28");
    expect(normalizeDiscover(next).received).toBe("2026-12-28");
  });
});
