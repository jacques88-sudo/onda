import { describe, expect, it } from "vitest";

import { formatDuration, nextIndex, prevIndex, shuffleKeepingFirst } from "@/lib/queue";

describe("play queue", () => {
  it("stops after the last track when repeat is off", () => {
    expect(nextIndex(2, 3, "off")).toBeNull();
    expect(nextIndex(0, 3, "off")).toBe(1);
  });

  it("starts again from the first track when repeating the queue", () => {
    expect(nextIndex(2, 3, "all")).toBe(0);
  });

  it("goes back only as far as the first track unless repeating", () => {
    expect(prevIndex(0, 3, "off")).toBe(0);
    expect(prevIndex(0, 3, "all")).toBe(2);
    expect(prevIndex(2, 3, "off")).toBe(1);
  });

  it("keeps the playing track first and loses no track when shuffling", () => {
    const out = shuffleKeepingFirst(["a", "b", "c", "d"], 2, () => 0.3);
    expect(out[0]).toBe("c");
    expect([...out].sort()).toEqual(["a", "b", "c", "d"]);
  });

  it("formats track lengths as minutes and seconds", () => {
    expect(formatDuration(65)).toBe("1:05");
    expect(formatDuration(3725)).toBe("1:02:05");
  });
});
