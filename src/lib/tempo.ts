import type { Track } from "@/lib/music";

/** The rhythm of a song, in beats a minute, listened for on this device. */
const RATE = 11_025;
const WINDOW = 512;
const HOP = 128;
/** Seconds in the middle of the song: the start and the end often have no beat. */
const HEARD = 45;
const SLOWEST = 72;
const FASTEST = 180;

/** Songs from the slowest to the fastest; those without a beat go last. */
export const byTempo = (tracks: readonly Track[]): Track[] =>
  [...tracks].sort((a, b) => (a.bpm || Infinity) - (b.bpm || Infinity) || 0);

/** Power of each frequency of a window, in place: `re` holds the sound and then the result. */
function spectrum(re: Float32Array, im: Float32Array) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) [re[i], re[j]] = [re[j]!, re[i]!];
  }
  im.fill(0);
  for (let size = 2; size <= n; size <<= 1) {
    const half = size >> 1;
    for (let k = 0; k < half; k++) {
      const angle = (-2 * Math.PI * k) / size;
      const c = Math.cos(angle);
      const s = Math.sin(angle);
      for (let a = k; a < n; a += size) {
        const b = a + half;
        const x = re[b]! * c - im[b]! * s;
        const y = re[b]! * s + im[b]! * c;
        re[b] = re[a]! - x;
        im[b] = im[a]! - y;
        re[a] = re[a]! + x;
        im[a] = im[a]! + y;
      }
    }
  }
}

/** How much louder the sound gets at each moment: a beat is a peak of it. */
function onsets(sound: Float32Array): Float32Array {
  const frames = Math.max(0, Math.floor((sound.length - WINDOW) / HOP));
  const out = new Float32Array(frames);
  const re = new Float32Array(WINDOW);
  const im = new Float32Array(WINDOW);
  const before = new Float32Array(WINDOW / 2);
  for (let f = 0; f < frames; f++) {
    for (let i = 0; i < WINDOW; i++)
      re[i] = sound[f * HOP + i]! * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / WINDOW));
    spectrum(re, im);
    let sum = 0;
    for (let i = 1; i < WINDOW / 2; i++) {
      const level = Math.log1p(100 * Math.hypot(re[i]!, im[i]!));
      if (f > 0) sum += Math.max(0, level - before[i]!);
      before[i] = level;
    }
    out[f] = sum;
  }
  // Only what stands out from the moments around it.
  const around = 40;
  const flat = new Float32Array(frames);
  let sum = 0;
  let count = 0;
  for (let f = -around; f < frames; f++) {
    if (f + around < frames) {
      sum += out[f + around]!;
      count++;
    }
    if (f - around - 1 >= 0) {
      sum -= out[f - around - 1]!;
      count--;
    }
    if (f >= 0) flat[f] = Math.max(0, out[f]! - sum / count);
  }
  return flat;
}

/** Beats a minute of a sound at one channel; 0 when no beat is heard. */
export function tempoOf(sound: Float32Array, rate: number = RATE): number {
  const beat = onsets(sound);
  const second = rate / HOP;
  if (beat.length < second * 8) return 0;
  const longest = Math.ceil((60 / SLOWEST) * second * 4) + 2;
  const again = new Float32Array(longest);
  for (let lag = 0; lag < longest; lag++) {
    let sum = 0;
    for (let i = lag; i < beat.length; i++) sum += beat[i]! * beat[i - lag]!;
    again[lag] = sum / (beat.length - lag);
  }
  if (!(again[0]! > 0)) return 0;
  const at = (lag: number) => {
    const low = Math.floor(lag);
    return low + 1 < longest
      ? again[low]! + (again[low + 1]! - again[low]!) * (lag - low)
      : again[longest - 1]!;
  };
  const mean = again.slice(Math.floor(second / 4)).reduce((a, b) => a + b, 0) / longest;
  let best = 0;
  let most = 0;
  for (let bpm = SLOWEST; bpm <= FASTEST; bpm += 0.5) {
    const lag = (60 / bpm) * second;
    // A true beat comes back after two, three and four as well.
    const back = (at(lag) + at(lag * 2) + 0.5 * at(lag * 3) + at(lag * 4)) / 3.5;
    // Half and double the rhythm fit as well: people tap near to 105.
    const score = back * Math.exp(-0.5 * (Math.log2(bpm / 105) / 0.8) ** 2);
    if (score > most) {
      most = score;
      best = bpm;
    }
  }
  return most > mean * 1.05 ? Math.round(best) : 0;
}

async function decode(bytes: ArrayBuffer): Promise<Float32Array> {
  const audio = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(bytes);
  const all = audio.getChannelData(0);
  const length = Math.min(all.length, HEARD * RATE);
  const from = Math.floor((all.length - length) / 2);
  return all.slice(from, from + length);
}

/** Listens for the rhythm of a file. */
export async function tempoOfFile(file: Blob, seconds: number, type: string): Promise<number> {
  // Any piece of an MP3 can be played: a long song need not be read whole.
  const share = (HEARD + 5) / Math.max(1, seconds);
  if (/mpeg|mp3/i.test(type) && share < 0.7) {
    const from = Math.floor(file.size * (0.5 - share / 2));
    try {
      const piece = await decode(
        await file.slice(from, from + Math.ceil(file.size * share)).arrayBuffer(),
      );
      if (piece.length > 20 * RATE) return tempoOf(piece);
    } catch {
      // Not this one: read it all.
    }
  }
  return tempoOf(await decode(await file.arrayBuffer()));
}
