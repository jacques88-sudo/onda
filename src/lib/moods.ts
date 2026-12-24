import { songKey } from "@/lib/discover";
import type { Heard } from "@/lib/hear-sound";
import { norm } from "@/lib/lookup";
import { genresOf, matchesGenre, type Track } from "@/lib/music";

/** "Che musica ti va?": songs of the library for a moment, by how they sound and their genre. */
export const MOODS = {
  party: "Festa",
  relax: "Relax",
  workout: "Allenamento",
  focus: "Concentrazione",
} as const;
export type MoodId = keyof typeof MOODS;

interface Rule {
  /** How lively, from 0 to 1 within the library. */
  energy: number;
  /** Beats a minute, from the lowest to the highest that suit it. */
  bpm: [number, number];
  /** Genres that belong to it, and those that would spoil it. */
  yes: RegExp;
  no: RegExp;
}

const RULES: Record<MoodId, Rule> = {
  party: {
    energy: 0.85,
    bpm: [100, 135],
    yes: /dance|house|disco|funk|latin|reggaeton|big beat|garage$|rock and roll|ska|techno|pop rap/i,
    no: /classica|new age|cantaut|folk|blues|psichedelico|trip hop|metal|colonna|jazz|ambient/i,
  },
  relax: {
    energy: 0.12,
    bpm: [60, 105],
    yes: /soul|r&b|cantaut|folk|jazz|blues$|new age|classica|reggae$|trip hop|ambient|acoust|acust|bossa/i,
    no: /metal|punk|techno|drum and bass|hard rock|big beat|house|dance|garage|ska/i,
  },
  workout: {
    energy: 0.95,
    bpm: [120, 180],
    yes: /hard rock|metal|punk|techno|drum and bass|big beat|house|dance|elettronica|hip hop|rap/i,
    no: /classica|new age|cantaut|folk|jazz|soul|blues$|ambient|trip hop|colonna|bossa/i,
  },
  focus: {
    energy: 0.3,
    bpm: [70, 125],
    yes: /classica|new age|elettronica|trip hop|jazz|colonna|ambient|psichedelico|synth|lo-?fi|strumentale/i,
    no: /metal|punk|hip hop|rap|reggaeton|latin|hard rock|rock and roll|ska|dance|disco/i,
  },
};

/** Music for a moment of its own. */
const LEFT_OUT = ["Natale", "Disney", "Bambini"];
/** Below this there is not enough to compare the songs with. */
const ENOUGH = 30;
export const MOOD_SIZE = 40;
/** Songs of other artists between two of the same one. */
const APART = 6;

/** Where each value stands among the others, from 0 to 1. */
function places(values: number[]): (value: number) => number {
  const sorted = [...values].sort((a, b) => a - b);
  return (value) => {
    let low = 0;
    let high = sorted.length;
    while (low < high) {
      const at = (low + high) >> 1;
      if (sorted[at]! < value) low = at + 1;
      else high = at;
    }
    return low / Math.max(1, sorted.length - 1);
  };
}

/** How well each song suits a mood, the best first. */
export function rankForMood(
  mood: MoodId,
  library: readonly Track[],
  heardOf: (track: Track) => Partial<Heard> = (track) => track,
): { track: Track; score: number }[] {
  const { energy, bpm, yes, no } = RULES[mood];
  const songs = library.filter((t) => !LEFT_OUT.some((genre) => matchesGenre(t, genre)));
  const heard = songs.map(heardOf).filter((h): h is Heard => h.loud !== undefined);
  const known = heard.length >= ENOUGH;
  const lively = places(heard.map((h) => h.energy));
  const loud = places(heard.map((h) => h.loud));
  return songs
    .map((track) => {
      const names = genresOf(track);
      let score = 0;
      if (names.some((g) => yes.test(g))) score += 1.5;
      if (names.some((g) => no.test(g))) score -= 1.5;
      const ear = heardOf(track);
      if (known && ear.energy !== undefined && ear.loud !== undefined) {
        const place = 0.7 * lively(ear.energy) + 0.3 * loud(ear.loud);
        score += 2.5 * (1 - 2 * Math.abs(place - energy));
        if (ear.bpm) {
          const out = Math.max(bpm[0] - ear.bpm, ear.bpm - bpm[1], 0);
          score += Math.max(-1, 0.8 - out / 15);
        }
      }
      return { track, score };
    })
    .sort((a, b) => b.score - a.score);
}

/** The next songs for a mood, without those of `had` as long as there are others. */
export function moodSongs(
  mood: MoodId,
  library: readonly Track[],
  had: ReadonlySet<string> = new Set(),
  heardOf?: (track: Track) => Partial<Heard>,
  random: () => number = Math.random,
): Track[] {
  const ranked = rankForMood(mood, library, heardOf);
  // The best fifth of the library, or all of a small one.
  const fit = ranked.slice(0, Math.max(60, Math.ceil(ranked.length / 5)));
  const unheard = fit.filter(({ track }) => !had.has(track.id));
  const drawn = (unheard.length > 0 ? unheard : fit)
    .map(({ track, score }) => ({ track, at: score + random() * 2.5 }))
    .sort((a, b) => b.at - a.at)
    .map(({ track }) => track);
  const list: Track[] = [];
  const songs = new Set<string>();
  const recent: string[] = [];
  while (list.length < MOOD_SIZE && drawn.length > 0) {
    const free = drawn.findIndex((t) => !recent.includes(norm(t.artist)));
    const [track] = drawn.splice(Math.max(0, free), 1);
    if (!track) break;
    const song = songKey(track.artist, track.title);
    if (songs.has(song)) continue;
    songs.add(song);
    list.push(track);
    recent.push(norm(track.artist));
    if (recent.length > APART) recent.shift();
  }
  return list;
}
