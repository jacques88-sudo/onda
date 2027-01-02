import { afterEach, describe, expect, it, vi } from "vitest";

import { tellDeskClock } from "@/lib/desk-clock";

describe("the clock on the desktop", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("gets the song, and only the covers that it lacks", async () => {
    const asked: [string, unknown][] = [];
    vi.stubGlobal("fetch", (url: string, options: RequestInit) => {
      asked.push([new URL(url).pathname, options.body]);
      return Promise.resolve(Response.json({ lacks: ["a", "gone"] }));
    });
    const news = { heard: { title: "Uno", artist: "Uma", cover: "a" } };
    const cover = new Blob(["a"]);
    await tellDeskClock(news, (name) => Promise.resolve(name === "a" ? cover : null));
    expect(asked).toEqual([
      ["/news", JSON.stringify(news)],
      ["/cover/a", cover],
    ]);
  });
});
