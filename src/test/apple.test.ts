import { afterEach, describe, expect, it, vi } from "vitest";

import { isApple, unlockPlayers } from "@/lib/apple";
import { fetchWeekly } from "@/lib/weekly";

afterEach(() => vi.restoreAllMocks());

describe("iPhone", () => {
  it("riconosce iPhone e iPad, non il Samsung", () => {
    const agent = vi.spyOn(navigator, "userAgent", "get");
    agent.mockReturnValue("Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X)");
    expect(isApple()).toBe(true);
    agent.mockReturnValue("Mozilla/5.0 (Linux; Android 17; SM-S942B)");
    expect(isApple()).toBe(false);
  });

  it("il primo tocco apre tutti e due i lettori, una volta sola, senza perdere il punto", () => {
    const players = [new Audio(), new Audio()];
    const loads = players.map((p) => vi.spyOn(p, "load").mockImplementation(() => undefined));
    let at = 42;
    Object.defineProperty(players[0], "currentTime", { get: () => at, set: (v) => (at = v) });
    unlockPlayers(players);
    window.dispatchEvent(new Event("click"));
    at = 0;
    players[0]?.dispatchEvent(new Event("loadedmetadata"));
    window.dispatchEvent(new Event("click"));
    expect(at).toBe(42);
    loads.forEach((load) => expect(load).toHaveBeenCalledTimes(1));
  });

  it("chi apre il sito non riceve la lista della settimana di un altro", async () => {
    const ask = vi.spyOn(globalThis, "fetch");
    expect(await fetchWeekly()).toBeNull();
    expect(ask).not.toHaveBeenCalled();
  });
});
