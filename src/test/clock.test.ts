import { describe, expect, it } from "vitest";

import { clockSongs, nextSong, songAt, songDue, type ClockSong } from "@/lib/clock";
import { CLOCK_SONGS, type ClockEntry } from "@/lib/clock-songs";
import type { Track } from "@/lib/music";

const track = (id: string, artist: string, title: string, duration_seconds: number) =>
  ({ id, artist, title, duration_seconds }) as Track;
const ENTRIES: ClockEntry[] = [
  ["21:00", "Vera Luce", "Alle nove", 30, 200, "Alle nove"],
  ["21:00", "Zeno", "Nove", 1, 180, "Nove"],
  ["0:00", "Uma", "Mezzanotte", 12, 150, "A mezzanotte"],
];
const songs = clockSongs(
  [
    track("live", "Vera Luce", "Alle nove", 260),
    track("a", "Vera Luce", "Alle Nove (feat. Wax)", 202),
    track("b", "Zeno", "Nove", 180),
    track("c", "Uma", "Mezzanotte", 150),
  ],
  ENTRIES,
);
const at = (time: string, day = 5) => new Date(`2027-01-0${day}T${time}`);
const ids = (list: readonly ClockSong[]) => list.map((song) => song.track.id);

describe("songs that say the time", () => {
  it("finds the same recording in the library, and only that", () => {
    expect(ids(songs)).toEqual(["c", "a", "b"]);
    expect(clockSongs([track("x", "Vera Luce", "Alle nove", 260)], ENTRIES)).toEqual([]);
  });
  it("gives each day one of those that say the same time", () => {
    const two = [songAt(songs, at("21:00")), songAt(songs, at("21:00", 6))];
    expect(new Set(two.map((song) => song?.track.id)).size).toBe(2);
    expect(songAt(songs, at("20:59"))).toBeUndefined();
  });
  it("tells the next one, over midnight and without the night", () => {
    expect(nextSong(songs, at("23:58:30"), false)).toMatchObject({ left: 2 });
    expect(nextSong(songs, at("21:00:10"), true)?.left).toBe(1440);
    expect(nextSong([], at("21:00"), false)).toBeNull();
  });
  it("starts so that the words fall on the minute", () => {
    const only = (id: string) => songs.filter((song) => song.track.id === id);
    expect(songDue(only("a"), at("20:59:55"), false)).toBeNull();
    expect(songDue(only("a"), at("20:59:56"), false)?.strikes).toBe(at("21:00").getTime());
    // Its words come after one second: it starts later.
    expect(songDue(only("b"), at("20:59:57"), false)).toBeNull();
    expect(songDue(only("b"), at("20:59:59"), false)).not.toBeNull();
    expect(songDue(only("a"), at("21:00:30"), false)).toBeNull();
    expect(songDue(only("c"), at("23:59:57"), true)).toBeNull();
  });
  it("has a list without mistakes", () => {
    for (const [time, artist, title, second, length, words] of CLOCK_SONGS) {
      expect(time).toMatch(/^(1?\d|2[0-3]):[0-5]\d$/);
      expect(artist && title && words).toBeTruthy();
      expect(second).toBeLessThan(length);
    }
  });
});
