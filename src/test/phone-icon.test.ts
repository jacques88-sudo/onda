import { afterEach, describe, expect, it, vi } from "vitest";

import { askToPlay, readRequest, takeRequest, writeRequest } from "@/lib/phone-icon";

afterEach(() => vi.useRealTimers());

describe("Icons of playlists on the home screen", () => {
  it("remembers the playlist and how it starts", () => {
    for (const request of [
      { kind: "playlist", id: "a-1", shuffle: false },
      { kind: "auto", id: "genre-r&b / soul", shuffle: true },
      { kind: "liked", id: "", shuffle: true },
    ] as const)
      expect(readRequest(writeRequest(request))).toEqual(request);
  });

  it("ignores what it did not write", () => {
    expect(readRequest("")).toBeNull();
    expect(readRequest("kind=playlist")).toBeNull();
    expect(readRequest("kind=settings&id=1")).toBeNull();
  });

  it("plays once, and only on the page of that playlist", () => {
    askToPlay({ kind: "smart", id: "natale", shuffle: false });
    expect(takeRequest({ kind: "playlist", id: "natale" })).toBeNull();
    expect(takeRequest({ kind: "smart", id: "natale" })?.id).toBe("natale");
    expect(takeRequest({ kind: "smart", id: "natale" })).toBeNull();
  });

  it("does not start music long after the touch", () => {
    vi.useFakeTimers();
    askToPlay({ kind: "liked", id: "", shuffle: false });
    vi.advanceTimersByTime(120_000);
    expect(takeRequest({ kind: "liked", id: "" })).toBeNull();
  });
});
