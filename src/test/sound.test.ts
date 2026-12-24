import { describe, expect, it } from "vitest";

import { analyse } from "@/lib/hear-sound";
import { newTrack } from "@/lib/import";
import { loudnessOf, volumeFor } from "@/lib/loudness";
import { MOOD_SIZE, MOODS, moodSongs, rankForMood, type MoodId } from "@/lib/moods";
import type { Track } from "@/lib/music";
import { normalizeOutputs, readOutput } from "@/lib/output";
import { RATE } from "@/lib/tempo";

const sine = (hz: number, amplitude: number, seconds: number, rate: number) =>
  Float32Array.from(
    { length: seconds * rate },
    (_, i) => amplitude * Math.sin((2 * Math.PI * hz * i) / rate),
  );

describe("same volume for every song", () => {
  it("measures a reference tone as the standard says", () => {
    // EBU Tech 3341: a stereo tone at 1 kHz and -23 dBFS is -23 LUFS.
    const tone = sine(1000, 10 ** (-23 / 20), 20, 48_000);
    expect(loudnessOf([[tone, tone]], 48_000)).toBeCloseTo(-23, 0);
    const low = sine(1000, 10 ** (-33 / 20), 20, RATE);
    expect(Math.abs(loudnessOf([[low, low]], RATE) + 33)).toBeLessThan(0.3);
  });

  it("does not take silence and quiet moments into account", () => {
    const loud = sine(1000, 0.1, 20, RATE);
    const quiet = sine(1000, 0.001, 20, RATE);
    const alone = loudnessOf([[loud, loud]], RATE);
    expect(
      Math.abs(
        loudnessOf(
          [
            [loud, loud],
            [quiet, quiet],
          ],
          RATE,
        ) - alone,
      ),
    ).toBeLessThan(0.3);
    expect(loudnessOf([[new Float32Array(RATE * 5)]], RATE)).toBe(-70);
  });

  it("brings loud songs down and never pushes quiet ones up", () => {
    expect(volumeFor(-10)).toBeCloseTo(0.501, 2);
    expect(volumeFor(-16)).toBe(1);
    expect(volumeFor(-25)).toBe(1);
    expect(volumeFor(undefined)).toBeLessThan(1);
    // Two songs 6 dB apart are heard the same.
    const heard = (loud: number) => loud + 20 * Math.log10(volumeFor(loud));
    expect(heard(-8)).toBeCloseTo(heard(-14), 5);
  });

  it("finds a party livelier than a flute, whatever the volume", () => {
    let seed = 3;
    const noise = () => (seed = (seed * 16807) % 2147483647) / 1073741823.5 - 1;
    const beat = Math.round(RATE / 2);
    const party = Float32Array.from(
      { length: 30 * RATE },
      (_, i) => 0.05 * noise() * Math.exp(-(i % (beat / 2)) / 400),
    );
    const flute = sine(440, 0.5, 30, RATE);
    const a = analyse([[party, party]]);
    const b = analyse([[flute, flute]]);
    expect(a.energy).toBeGreaterThan(b.energy * 2);
    expect(a.loud).toBeLessThan(b.loud);
  });
});

const track = (n: number, genre: string, energy?: number, bpm = 110): Track => ({
  ...newTrack({
    title: `Brano ${n}`,
    artist: `Artista ${n % 90}`,
    album: "Album",
    genres: [genre],
    duration_seconds: 200,
    track_no: null,
    year: 1990,
    mime_type: "audio/mpeg",
    size_bytes: 1,
    cover_id: null,
  }),
  ...(energy === undefined ? {} : { energy, bpm, loud: -20 + energy / 10 }),
});

describe("music for a mood", () => {
  const genres = ["Dance", "Heavy metal", "Soul", "Classica", "Pop", "Natale"];
  const library = Array.from({ length: 600 }, (_, n) =>
    track(n, genres[n % genres.length]!, (n * 7) % 100, 70 + ((n * 13) % 110)),
  );
  const mean = (list: Track[], of: (t: Track) => number) =>
    list.reduce((sum, t) => sum + of(t), 0) / list.length;

  it("tells quiet moments from lively ones", () => {
    const energy = (mood: MoodId) => mean(moodSongs(mood, library), (t) => t.energy ?? 0);
    expect(energy("party")).toBeGreaterThan(60);
    expect(energy("workout")).toBeGreaterThan(65);
    expect(energy("relax")).toBeLessThan(40);
    expect(energy("focus")).toBeLessThan(55);
  });

  it("goes by genre alone while the songs are not listened to yet", () => {
    const deaf = library.map((t, n) => track(n, t.genres![0]!));
    const names = (mood: MoodId) =>
      new Set(
        rankForMood(mood, deaf)
          .slice(0, 100)
          .map(({ track: t }) => t.genres![0]),
      );
    expect(names("party")).toEqual(new Set(["Dance"]));
    expect(names("workout")).toEqual(new Set(["Dance", "Heavy metal"]));
    expect(names("focus")).toEqual(new Set(["Classica"]));
  });

  it("never repeats a song nor an artist nearby, and leaves Christmas out", () => {
    for (const mood of Object.keys(MOODS) as MoodId[]) {
      const list = moodSongs(mood, library);
      expect(list).toHaveLength(MOOD_SIZE);
      expect(new Set(list.map((t) => t.id)).size).toBe(MOOD_SIZE);
      expect(list.some((t) => t.genres![0] === "Natale")).toBe(false);
      expect(list.some((t, i) => i > 0 && t.artist === list[i - 1]!.artist)).toBe(false);
    }
  });

  it("goes on with other songs, and starts over only when they are finished", () => {
    const first = moodSongs("party", library);
    const had = new Set(first.map((t) => t.id));
    expect(moodSongs("party", library, had).some((t) => had.has(t.id))).toBe(false);
    const few = library.slice(0, 8);
    expect(moodSongs("party", few, new Set(few.map((t) => t.id))).length).toBeGreaterThan(0);
    expect(moodSongs("party", [])).toEqual([]);
  });
});

describe("a sound for each device", () => {
  it("tells the car from the loudspeaker, and copes with old apps", () => {
    const auto = readOutput('{"kind":"bluetooth","name":"Auto"}');
    const box = readOutput('{"kind":"bluetooth","name":"Cassa"}');
    expect(auto?.id).not.toBe(box?.id);
    expect(readOutput('{"kind":"speaker","name":"SM-S942B"}')?.name).toBe(
      "Altoparlante del telefono",
    );
    expect(readOutput("")).toBeNull();
    expect(readOutput('{"kind":"bluetooth","name":""}')).toBeNull();
  });

  it("reads back what was kept, without what is broken", () => {
    const kept = normalizeOutputs({
      "bluetooth:Auto": {
        name: "Auto",
        sound: { eq: true, preset: "bass", gains: [7, 4, 0, 0, 0] },
      },
      broken: 3,
    });
    expect(Object.keys(kept)).toEqual(["bluetooth:Auto"]);
    expect(kept["bluetooth:Auto"]?.sound.gains[0]).toBe(7);
  });
});
