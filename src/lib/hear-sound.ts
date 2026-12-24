import { loudnessOf } from "@/lib/loudness";
import { movement, RATE } from "@/lib/tempo";

/** Pieces of a song, each with its channels. The first is the longest. */
export type Sound = Float32Array[][];

/** What listening to a song says about it. */
export interface Heard {
  /** Beats a minute; 0 when none is heard. */
  bpm: number;
  /** Loudness, in LUFS. */
  loud: number;
  /** How much goes on in it: only worth comparing with other songs. */
  energy: number;
}

/** Seconds in the middle of the song: the start and the end often have no beat. */
export const MIDDLE = 45;

export function analyse(sound: Sound): Heard {
  const [main = []] = sound;
  const [left = new Float32Array(0), right] = main;
  const length = Math.min(left.length, MIDDLE * RATE);
  const from = Math.floor((left.length - length) / 2);
  const middle = left.slice(from, from + length);
  if (right) for (let i = 0; i < length; i++) middle[i] = (middle[i]! + right[from + i]!) / 2;
  return { ...movement(middle), loud: loudnessOf(sound, RATE) };
}
