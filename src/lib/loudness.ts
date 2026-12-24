/** How loud a song is as people hear it, in the way of ITU-R BS.1770 (LUFS). */

type Coefficients = [b0: number, b1: number, b2: number, a1: number, a2: number];

/** A shelf for the head and a cut of the lowest notes, at any rate. */
function weighting(rate: number): [Coefficients, Coefficients] {
  const k1 = Math.tan((Math.PI * 1681.974450955533) / rate);
  const q1 = 0.7071752369554196;
  const vh = 10 ** (3.999843853973347 / 20);
  const vb = vh ** 0.4996667741545416;
  const n1 = 1 + k1 / q1 + k1 * k1;
  const k2 = Math.tan((Math.PI * 38.13547087602444) / rate);
  const q2 = 0.5003270373238773;
  const n2 = 1 + k2 / q2 + k2 * k2;
  return [
    [
      (vh + (vb * k1) / q1 + k1 * k1) / n1,
      (2 * (k1 * k1 - vh)) / n1,
      (vh - (vb * k1) / q1 + k1 * k1) / n1,
      (2 * (k1 * k1 - 1)) / n1,
      (1 - k1 / q1 + k1 * k1) / n1,
    ],
    [1, -2, 1, (2 * (k2 * k2 - 1)) / n2, (1 - k2 / q2 + k2 * k2) / n2],
  ];
}

/** Power of each tenth of a second, all channels together. */
function powers(channels: readonly Float32Array[], rate: number): Float64Array {
  const step = Math.round(rate / 10);
  const [first] = channels;
  const out = new Float64Array(first ? Math.floor(first.length / step) : 0);
  const [s, h] = weighting(rate);
  for (const sound of channels) {
    let x1 = 0;
    let x2 = 0;
    let y1 = 0;
    let y2 = 0;
    let z1 = 0;
    let z2 = 0;
    for (let n = 0; n < out.length; n++) {
      let sum = 0;
      for (let i = n * step; i < (n + 1) * step; i++) {
        const x = sound[i]!;
        const y = s[0] * x + s[1] * x1 + s[2] * x2 - s[3] * y1 - s[4] * y2;
        const z = h[0] * y + h[1] * y1 + h[2] * y2 - h[3] * z1 - h[4] * z2;
        x2 = x1;
        x1 = x;
        y2 = y1;
        y1 = y;
        z2 = z1;
        z1 = z;
        sum += z * z;
      }
      out[n]! += sum / step;
    }
  }
  return out;
}

const SILENCE = -70;
const level = (power: number) => -0.691 + 10 * Math.log10(power);

/** Loudness of one or more pieces of a song; -70 for silence. */
export function loudnessOf(pieces: readonly (readonly Float32Array[])[], rate: number): number {
  const blocks: number[] = [];
  for (const piece of pieces) {
    const power = powers(piece, rate);
    for (let i = 0; i + 4 <= power.length; i++)
      blocks.push((power[i]! + power[i + 1]! + power[i + 2]! + power[i + 3]!) / 4);
  }
  const mean = (list: number[]) => list.reduce((a, b) => a + b, 0) / list.length;
  const heard = blocks.filter((p) => level(p) > SILENCE);
  if (heard.length === 0) return SILENCE;
  // Quiet moments do not make a loud song any quieter.
  const gate = level(mean(heard)) - 10;
  return Math.round(level(mean(heard.filter((p) => level(p) > gate))) * 10) / 10;
}

/** Most old records are about this loud: from here on every song is brought down to it. */
export const TARGET = -16;
/** What a song not measured yet is taken for: most of today's are like this. */
const USUAL = -11;

/** How far to open the volume for a song, from 0 to 1. It is never pushed up: it would crackle. */
export const volumeFor = (loud: number | undefined): number =>
  Math.min(1, 10 ** ((TARGET - (loud ?? USUAL)) / 20));
