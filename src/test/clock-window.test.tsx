import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { Track } from "@/lib/music";

const track = (artist: string, title: string, duration_seconds: number) =>
  ({ id: title, artist, title, album: title, duration_seconds, cover_id: null }) as Track;
const player = { current: null as Track | null, playing: false };
vi.mock("@/components/player/PlayerProvider", () => ({ usePlayer: () => player }));
vi.mock("@/hooks/use-library", () => ({
  useTracks: () => ({ tracks: [track("Craig David", "7 Days", 235)] }),
  useCoverUrl: () => undefined,
}));
vi.mock("@/lib/clock-window", () => ({
  onClockWindow: () => () => undefined,
  clockWindow: () => window,
}));
const { ClockWindow } = await import("@/components/ClockWindow");

afterEach(() => vi.useRealTimers());

describe("the little clock above the other windows", () => {
  it("follows the music, and goes back to the hour when it stops", () => {
    vi.useFakeTimers({ now: new Date("2027-01-05T15:10:00") });
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const root = createRoot(document.createElement("div"));
    act(() => root.render(<ClockWindow />));
    const says = (text: string) => expect(document.body.textContent).toContain(text);
    says("alle 15:15, Craig David");

    Object.assign(player, { current: track("Uma", "Sale", 100), playing: true });
    act(() => vi.advanceTimersByTime(1000));
    says("Sale");

    player.playing = false;
    act(() => vi.advanceTimersByTime(1000));
    says("Sale");
    act(() => vi.advanceTimersByTime(3000));
    says("7 Days");
    act(() => root.unmount());
  });
});
