import { describe, expect, it } from "vitest";

import type { Track } from "@/lib/db";
import {
  cutQueue,
  findSongs,
  positionNow,
  readListening,
  worthOffering,
  type Listening,
} from "@/lib/listening";
import { Songs } from "@/lib/sync-songs";

const track = (id: string, title: string) =>
  ({
    id,
    title,
    artist: "Rosa Vento",
    album: "Porto",
    duration_seconds: 100 + title.length,
    size_bytes: title.length,
  }) as Track;
const names = ["Sale", "Notte fonda", "Strada"];
const there = names.map((n) => track(`a-${n}`, n));
const songs = new Songs(there, {}, []);
const listening: Listening = {
  device: "a",
  place: "Mac",
  run: "r",
  from: null,
  playing: true,
  at: 1_000_000,
  position: 40,
  songs: there.map((t) => songs.refOf(t.id)!),
  index: 1,
  title: "Notte fonda",
  artist: "Rosa Vento",
};

describe("going on from another device", () => {
  it("finds the songs here, leaving out those that are not", () => {
    const here = [track("b3", "Strada"), track("b2", "Notte fonda")];
    const found = findSongs(listening, here, {});
    expect(found?.tracks.map((t) => t.id)).toEqual(["b2", "b3"]);
    expect(found?.index).toBe(0);
    expect(findSongs(listening, [track("b3", "Strada")], {})).toBeNull();
  });

  it("counts the time gone by only while it still plays there", () => {
    expect(positionNow(listening, 1_010_000)).toBe(50);
    expect(positionNow(listening, 1_600_000)).toBe(40);
    expect(positionNow({ ...listening, playing: false }, 1_010_000)).toBe(40);
    // A clock that is behind the other one.
    expect(positionNow(listening, 990_000)).toBe(40);
  });

  it("offers only what another device was playing, not long ago", () => {
    expect(worthOffering(listening, "b", 1_010_000)).toBe(true);
    expect(worthOffering(listening, "a", 1_010_000)).toBe(false);
    expect(worthOffering(listening, "b", 1_000_000 + 25 * 3600_000)).toBe(false);
    expect(worthOffering({ ...listening, playing: false, position: 0 }, "b", 1_010_000)).toBe(
      false,
    );
  });

  it("sends the part of the queue around the song", () => {
    const queue = Array.from({ length: 300 }, (_, i) => track(`t${i}`, `n${i}`));
    const cut = cutQueue(queue, 100);
    expect(cut.tracks[cut.index]!.id).toBe("t100");
    expect(cut.tracks.length).toBe(71);
    expect(cutQueue(queue, 0).index).toBe(0);
  });

  it("does not trust what it cannot read", () => {
    expect(readListening(JSON.stringify(listening))).toEqual(listening);
    expect(readListening("{}")).toBeNull();
    expect(readListening("no")).toBeNull();
    expect(readListening(JSON.stringify({ ...listening, index: 9 }))).toBeNull();
  });
});
