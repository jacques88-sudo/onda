import { describe, expect, it } from "vitest";

import { angleAt, clampAngle, playedAt, stepArm, type ArmState } from "@/lib/tonearm";

const run = (state: ArmState, target: number, playing: boolean) => {
  let highest = state.up;
  for (let i = 0; i < 600; i++) {
    if (stepArm(state, target, playing, 16)) return { frames: i, highest };
    highest = Math.max(highest, state.up);
  }
  throw new Error("never settles");
};

describe("tonearm", () => {
  it("reads back the point of the song it was put on", () => {
    for (const played of [0, 0.25, 0.5, 1]) expect(playedAt(angleAt(played))).toBeCloseTo(played);
  });
  it("is off the record at rest, and cannot be pushed past the end", () => {
    expect(playedAt(clampAngle(0))).toBeNull();
    expect(playedAt(clampAngle(9))).toBeCloseTo(1);
  });
  it("follows the song without lifting", () => {
    const state = { angle: angleAt(0.3), up: 0, moving: false };
    expect(run(state, angleAt(0.302), true).highest).toBe(0);
    expect(state.angle).toBe(angleAt(0.302));
  });
  it("lifts, moves and lands for a new song", () => {
    const state = { angle: angleAt(0.9), up: 0, moving: false };
    const { frames, highest } = run(state, angleAt(0), true);
    expect(highest).toBe(1);
    expect(state).toEqual({ angle: angleAt(0), up: 0, moving: false });
    expect(frames * 16).toBeLessThan(2500);
  });
  it("stays lifted in pause", () => {
    const state = { angle: angleAt(0.5), up: 0, moving: false };
    run(state, angleAt(0.5), false);
    expect(state.up).toBe(1);
  });
});
