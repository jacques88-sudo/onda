import { afterEach, describe, expect, it, vi } from "vitest";

import { obeyDeskClock, tellDeskClock, type DeskOrder } from "@/lib/desk-clock";

describe("the clock on the desktop", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("gets the song, and only the covers that it lacks", async () => {
    const asked: [string, unknown][] = [];
    vi.stubGlobal("fetch", (url: string, options: RequestInit) => {
      asked.push([new URL(url).pathname, options.body]);
      return Promise.resolve(Response.json({ lacks: ["a", "gone"] }));
    });
    const news = { heard: { title: "Uno", artist: "Uma", cover: "a", paused: false } };
    const cover = new Blob(["a"]);
    await tellDeskClock(news, (name) => Promise.resolve(name === "a" ? cover : null));
    expect(asked).toEqual([
      ["/news", JSON.stringify(news)],
      ["/cover/a", cover],
    ]);
  });

  it("obeys its keys, and waits again after each", async () => {
    const answers = [Response.json({ order: "next" }), Response.json({}), Response.error()];
    const gone = new AbortController();
    vi.stubGlobal("fetch", () => {
      const answer = answers.shift();
      if (answer) return Promise.resolve(answer);
      gone.abort();
      return Promise.reject(new Error("gone"));
    });
    const obeyed: DeskOrder[] = [];
    await obeyDeskClock((order) => obeyed.push(order), gone.signal, 1);
    expect(obeyed).toEqual(["next"]);
  });
});
