import { patchTracks } from "@/lib/db";
import { getTrackFile } from "@/lib/folder";
import { analyse, MIDDLE, type Heard, type Sound } from "@/lib/hear-sound";
import type { Track } from "@/lib/music";
import { RATE } from "@/lib/tempo";

/** Listens to the songs by itself, on this device: how fast, how loud and how lively they are. */

async function decode(bytes: ArrayBuffer): Promise<Float32Array[]> {
  const audio = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(bytes);
  return Array.from({ length: Math.min(2, audio.numberOfChannels) }, (_, i) =>
    audio.getChannelData(i).slice(),
  );
}

/** Any piece of an MP3 can be played: a long song need not be read whole. */
async function pieces(file: Blob, seconds: number): Promise<Sound> {
  const piece = async (at: number, length: number) => {
    const share = length / seconds;
    const from = Math.floor(file.size * Math.max(0, at - share / 2));
    return decode(await file.slice(from, from + Math.ceil(file.size * share)).arrayBuffer());
  };
  const sound = [await piece(0.5, MIDDLE + 5), await piece(0.2, 12), await piece(0.82, 12)];
  if ((sound[0]?.[0]?.length ?? 0) < 20 * RATE) throw new Error("too short");
  return sound;
}

async function read(file: Blob, seconds: number, type: string): Promise<Sound> {
  if (/mpeg|mp3/i.test(type) && seconds > 100) {
    try {
      return await pieces(file, seconds);
    } catch {
      // Not this one: read it all.
    }
  }
  return [await decode(await file.arrayBuffer())];
}

let worker: Worker | null | undefined;
let asked = 0;
const waiting = new Map<number, { done: (heard: Heard) => void; sound: Sound }>();

/** Whatever was asked of a helper that does not work is done here. */
function giveUp() {
  worker?.terminate();
  worker = null;
  for (const { done, sound } of waiting.values()) done(analyse(sound));
  waiting.clear();
}

function think(sound: Sound): Promise<Heard> {
  if (worker === undefined) {
    try {
      worker = new Worker(new URL("./hear.worker.ts", import.meta.url), { type: "module" });
      worker.onmessage = ({ data }: MessageEvent<{ n: number; heard: Heard }>) => {
        waiting.get(data.n)?.done(data.heard);
        waiting.delete(data.n);
      };
      worker.onerror = giveUp;
    } catch {
      worker = null;
    }
  }
  if (!worker) return Promise.resolve(analyse(sound));
  const n = ++asked;
  return new Promise((done) => {
    waiting.set(n, { done, sound });
    worker?.postMessage({ n, sound });
  });
}

/** Heard since the page was opened; the library hears of it a little later. */
const fresh = new Map<string, Heard>();
const now = new Map<string, Promise<Heard>>();

export const heardOf = (track: Track): Partial<Heard> => fresh.get(track.id) ?? track;
export const isHeard = (track: Track) => heardOf(track).loud !== undefined;

/** Listens to a song and writes down what it heard; `ask` may ask for the folder. */
export function hear(track: Track, ask = false): Promise<Heard> {
  const same = now.get(track.id);
  if (same) return same;
  const work = (async () => {
    const file = await getTrackFile(track, ask);
    const heard = await think(await read(file, track.duration_seconds, track.mime_type));
    fresh.set(track.id, heard);
    await patchTracks([track.id], heard);
    return heard;
  })();
  now.set(track.id, work);
  const end = () => now.delete(track.id);
  work.then(end, end);
  return work;
}
