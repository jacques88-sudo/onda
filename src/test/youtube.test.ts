import { afterEach, describe, expect, it, vi } from "vitest";

import { checkKey, findVideo, normalizeVideos, pickVideo, YouTubeError } from "@/lib/youtube";

const item = (id: string, title: string, channelTitle: string) => ({
  id: { videoId: id },
  snippet: { title, channelTitle },
});
const song = { artist: "Björk", title: "Jóga (Remastered)" };

const answers = (status: number, body: unknown) =>
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify(body), { status })),
  );
afterEach(() => vi.unstubAllGlobals());

describe("the video of a song", () => {
  it("prefers the record itself over what others made of it", () => {
    expect(
      pickVideo(song, {
        items: [
          item("live", "Björk - Joga (Live at Cambridge)", "bjorkdotcom"),
          item("cover", "Joga - Björk cover", "Somebody"),
          item("other", "Björk - Bachelorette", "bjorkdotcom"),
          item("fan", "Bjork - Joga", "Somebody"),
          item("topic", "Jóga", "Björk - Topic"),
        ],
      }),
    ).toBe("topic");
  });

  it("reads titles written with entities and gives up when nothing fits", () => {
    const rock = { artist: "Guns N' Roses", title: "Don't Cry" };
    const found = { items: [item("a", "Guns N&#39; Roses - Don&#39;t Cry", "GunsNRosesVEVO")] };
    expect(pickVideo(rock, found)).toBe("a");
    expect(pickVideo(song, found)).toBe("");
    expect(pickVideo(song, null)).toBe("");
  });

  it("keeps a live version when that is what was proposed", () => {
    const live = { artist: "Nek", title: "Laura non c'è (Live)" };
    expect(pickVideo(live, { items: [item("l", "Nek - Laura non c'è (Live)", "Nek")] })).toBe("l");
  });

  it("asks only for videos other sites may show", async () => {
    answers(200, { items: [item("v", "Björk - Jóga", "Björk")] });
    expect(await findVideo(song, "k")).toBe("v");
    const url = new URL(String(vi.mocked(fetch).mock.calls[0]?.[0]));
    expect(url.searchParams.get("videoEmbeddable")).toBe("true");
    expect(url.searchParams.get("key")).toBe("k");
  });

  it("tells a wrong key from searches that are over", async () => {
    const why = (reason: string) => ({ error: { errors: [{ reason }] } });
    answers(403, why("quotaExceeded"));
    await expect(findVideo(song, "k")).rejects.toMatchObject({ reason: "quota" });
    answers(400, why("badRequest"));
    await expect(checkKey("k")).rejects.toMatchObject({ reason: "key" });
    answers(503, {});
    await expect(checkKey("k")).rejects.toBeInstanceOf(YouTubeError);
    await expect(checkKey("k")).rejects.toMatchObject({ reason: "network" });
  });

  it("forgets what is older than YouTube allows", () => {
    const now = Date.now();
    const day = 86_400_000;
    expect(
      normalizeVideos(
        { a: { id: "1", at: now - day }, b: { id: "2", at: now - 30 * day }, c: 3 },
        now,
      ),
    ).toEqual({ a: { id: "1", at: now - day } });
  });
});
