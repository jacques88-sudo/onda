import { describe, expect, it } from "vitest";

import { accentOf } from "@/hooks/use-cover-color";

const dots = (...colours: number[][]) =>
  new Uint8ClampedArray(colours.flatMap((colour) => [...colour, 255]));

describe("accentOf", () => {
  it("finds the red of a cover that is mostly white", () => {
    const white = Array.from({ length: 20 }, () => [250, 250, 250]);
    expect(accentOf(dots(...white, [200, 20, 30]))).toBe("rgb(200 20 30)");
  });
  it("keeps the grey of a black and white cover", () => {
    expect(accentOf(dots([0, 0, 0], [200, 200, 200]))).toBe("rgb(100 100 100)");
  });
});
