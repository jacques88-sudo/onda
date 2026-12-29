import { getJson } from "@/lib/catalogue";
import { artistKey, getSetting, setSetting } from "@/lib/db";
import { getImage, norm, rows, str } from "@/lib/lookup";

export type Rgb = readonly [number, number, number];

/** The colours of a spine: the card, and what is written on it. */
export interface SpineColors {
  back: string;
  ink: string;
}

const WHITE: Rgb = [246, 241, 232];
const BLACK: Rgb = [20, 18, 26];
export const css = ([r, g, b]: Rgb) => `rgb(${r} ${g} ${b})`;

export function luminance(color: Rgb): number {
  const [r, g, b] = color.map((value) => {
    const v = value / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function contrast(a: Rgb, b: Rgb): number {
  const x = luminance(a);
  const y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/** Cream or near black, whichever reads on this colour; plain white and black when neither does. */
export function plainInk(back: Rgb): Rgb {
  const best = contrast(back, WHITE) > contrast(back, BLACK) ? WHITE : BLACK;
  if (contrast(back, best) >= 4.5) return best;
  return contrast(back, [255, 255, 255]) > contrast(back, [0, 0, 0]) ? [255, 255, 255] : [0, 0, 0];
}

const saturation = ([r, g, b]: Rgb) => {
  const top = Math.max(r, g, b);
  return top === 0 ? 0 : (top - Math.min(r, g, b)) / top;
};

/** The card takes the colour most of the cover has, the lettering one that stands out on it. */
export function pickColors(data: Uint8ClampedArray, side: number): { back: Rgb; ink: Rgb } {
  const groups = new Map<number, [number, number, number, number]>();
  let total = 0;
  for (let i = 0; i < data.length; i += 4) {
    const at = i / 4;
    const x = at % side;
    const y = Math.floor(at / side);
    // The edge of a cover is what goes on around the corner, onto the spine.
    const weight = x === 0 || y === 0 || x === side - 1 || y === side - 1 ? 3 : 1;
    const [r, g, b] = [data[i]!, data[i + 1]!, data[i + 2]!];
    const key = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5);
    const group = groups.get(key) ?? [0, 0, 0, 0];
    group[0] += r * weight;
    group[1] += g * weight;
    group[2] += b * weight;
    group[3] += weight;
    groups.set(key, group);
    total += weight;
  }
  const colors = [...groups.values()]
    .map(([r, g, b, n]) => ({
      color: [Math.round(r / n), Math.round(g / n), Math.round(b / n)] as Rgb,
      share: n / total,
    }))
    .sort((a, b) => b.share - a.share);
  const back = colors[0]?.color ?? BLACK;
  let ink = plainInk(back);
  let best = 0;
  for (const { color, share } of colors) {
    const reads = contrast(back, color);
    if (share < 0.012 || reads < 4.5 || saturation(color) < 0.25) continue;
    const score = saturation(color) * Math.sqrt(reads) * share ** 0.3;
    if (score > best) {
      best = score;
      ink = color;
    }
  }
  return { back, ink };
}

/* ---------- lettering cut out of a cover ---------- */

/** One piece of lettering, lying flat; `ratio` is how many times longer than tall it is. */
export interface Lettering {
  src: string;
  ratio: number;
}
/** What the listener framed on a cover for its spine. */
export interface SpineCut extends SpineColors {
  pieces: Lettering[];
}
export type SpineCuts = Record<string, SpineCut>;
/** Where they are kept among the settings, by album. */
export const SPINE_CUTS = "spine-cuts";

export function normalizeCuts(value: unknown): SpineCuts {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return {};
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).flatMap(([id, cut]): [string, SpineCut][] => {
      const { back, ink, pieces } = (cut ?? {}) as Record<string, unknown>;
      if (typeof back !== "string" || typeof ink !== "string" || !Array.isArray(pieces)) return [];
      const good = (pieces as unknown[]).filter((piece): piece is Lettering => {
        const { src, ratio } = (piece ?? {}) as Record<string, unknown>;
        return (
          typeof src === "string" &&
          src.startsWith("data:image/") &&
          typeof ratio === "number" &&
          ratio > 0
        );
      });
      return good.length > 0 ? [[id, { back, ink, pieces: good }]] : [];
    }),
  );
}

const apart = (a: Rgb, b: Rgb) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** What is behind the lettering, read along the edge of the frame, and how much it changes. */
export function readBackground(data: Uint8ClampedArray, width: number, height: number) {
  const edge: Rgb[] = [];
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      if (x > 0 && y > 0 && x < width - 1 && y < height - 1) continue;
      const i = (y * width + x) * 4;
      edge.push([data[i]!, data[i + 1]!, data[i + 2]!]);
    }
  const middle = (channel: 0 | 1 | 2) =>
    edge.map((color) => color[channel]).sort((a, b) => a - b)[edge.length >> 1] ?? 0;
  const color: Rgb = [middle(0), middle(1), middle(2)];
  const distances = edge.map((c) => apart(c, color)).sort((a, b) => a - b);
  return { color, spread: distances[Math.floor(distances.length * 0.85)] ?? 0 };
}

/** Above this the letters stand on a photo, and clearing it would leave holes and stains. */
export const EVEN = 45;

/** Leaves only the letters, so they lie on the card of the spine without a box around them. */
export function clearBackground(data: Uint8ClampedArray, color: Rgb, spread: number): void {
  const from = spread + 10;
  for (let i = 0; i < data.length; i += 4) {
    const t = (apart([data[i]!, data[i + 1]!, data[i + 2]!], color) - from) / 50;
    const seen = Math.max(0, Math.min(1, t));
    data[i + 3] = Math.round(255 * seen * seen * (3 - 2 * seen));
  }
}

/**
 * Coloured letters across a photo, dark in one place and light in another: what tells them apart
 * is their hue. Leaves only them, all of their own colour; false when no hue stands out.
 */
export function keepHue(data: Uint8ClampedArray): boolean {
  const hue: [number, number, number] = [0, 0, 0];
  const tint = (i: number): [number, number, number] => {
    const [r, g, b] = [data[i]!, data[i + 1]!, data[i + 2]!];
    const grey = (r + g + b) / 3;
    return [r - grey, g - grey, b - grey];
  };
  for (let i = 0; i < data.length; i += 4) {
    const c = tint(i);
    const strong = Math.hypot(...c);
    for (const k of [0, 1, 2] as const) hue[k] += c[k] * strong * strong;
  }
  const size = Math.hypot(...hue);
  if (size === 0) return false;
  const much = (i: number) => {
    const c = tint(i);
    return (c[0] * hue[0] + c[1] * hue[1] + c[2] * hue[2]) / size;
  };
  const all: number[] = [];
  for (let i = 0; i < data.length; i += 4) all.push(much(i));
  const sorted = [...all].sort((a, b) => a - b);
  const full = sorted[Math.floor(sorted.length * 0.97)]!;
  // Letters cover little of the frame: when most of it has the hue, it is the picture's.
  if (full < 45 || sorted[Math.floor(sorted.length * 0.6)]! > full * 0.35) return false;
  const letter = [0, 0, 0];
  let count = 0;
  all.forEach((value, p) => {
    if (value < full * 0.85) return;
    for (const k of [0, 1, 2] as const) letter[k]! += data[p * 4 + k]!;
    count++;
  });
  all.forEach((value, p) => {
    const t = Math.max(0, Math.min(1, (value / full - 0.25) / 0.45));
    for (const k of [0, 1, 2] as const) data[p * 4 + k] = letter[k]! / count;
    data[p * 4 + 3] = Math.round(255 * t * t * (3 - 2 * t));
  });
  return true;
}

/* ---------- real spines and names, from TheAudioDB ---------- */

export const SPINE_SOURCE = "https://www.theaudiodb.com";
/** The key everybody without an account uses; it allows 30 questions a minute. */
const API = `${SPINE_SOURCE}/api/v1/json/123`;
const GAP = 2200;

/** A name drawn as the artist writes it. */
export interface Logo extends Lettering {
  /** Whether it needs a dark card behind it; the logo itself is never touched. */
  dark: boolean;
}

/** A card the logo reads on: the logo is shown as it is, so the card gives way. */
export function cardFor({ back, ink }: SpineColors, dark: boolean): SpineColors {
  const [r = 0, g = 0, b = 0] = (back.match(/\d+/g) ?? []).map(Number);
  const light = luminance([r, g, b]);
  if (dark ? light < 0.12 : light > 0.4) return { back, ink };
  const toward = dark ? BLACK : WHITE;
  const share = dark ? 0.7 : 0.78;
  const mix = [r, g, b].map((v, i) => Math.round(v * (1 - share) + toward[i]! * share));
  const card: Rgb = [mix[0]!, mix[1]!, mix[2]!];
  return { back: css(card), ink: css(plainInk(card)) };
}

const isWeb = (url: string) => url.startsWith("https://");

/** The same name; one in another alphabet leaves nothing to compare, and is never the same. */
const same = (a: string, b: string) => norm(a) !== "" && norm(a) === norm(b);

/** False only when it is said to be from somewhere else. */
function maybeItalian(artist: Record<string, unknown>): boolean {
  const code = str(artist["strCountryCode"]).trim();
  const country = str(artist["strCountry"]).trim();
  return (!code && !country) || code.toUpperCase() === "IT" || /\bital(y|ia)\b/i.test(country);
}

/**
 * The name as this artist draws it. Many share one: for an artist kept with the Italian ones,
 * somebody from another country is a namesake.
 */
export function readLogo(answer: unknown, artist: string, italian = false): string | null {
  const found = rows(answer, "artists").find(
    (a) => same(str(a["strArtist"]), artist) && (!italian || maybeItalian(a)),
  );
  const url = str(found?.["strArtistLogo"]);
  return isWeb(url) ? url : null;
}
export function readSpine(answer: unknown, artist: string, album: string): string | null {
  const found = rows(answer, "album").find(
    (a) => same(str(a["strAlbum"]), album) && same(str(a["strArtist"]), artist),
  );
  const url = str(found?.["strAlbumSpine"]);
  return isWeb(url) ? url : null;
}

interface Question {
  wanted: () => boolean;
  run: () => Promise<void>;
  skip: () => void;
}
const waiting: Question[] = [];
let asking = false;
let failures = 0;
const pause = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

/** One question at a time, the last asked for first: that is the shelf on screen. */
async function askAll() {
  if (asking) return;
  asking = true;
  while (waiting.length > 0) {
    const question = waiting.pop()!;
    // Nobody answers, or the page may not ask: enough for this visit.
    if (failures >= 3 || !question.wanted()) {
      question.skip();
      continue;
    }
    await question.run();
    await pause(GAP);
  }
  asking = false;
}

/** Null when nothing was asked, so it can be asked another time. */
function ask<T>(
  path: string,
  /** Names first: one serves all the records of an artist, and most artists have one. */
  first: boolean,
  wanted: () => boolean,
  read: (answer: unknown) => Promise<T>,
): Promise<{ found: T } | null> {
  return new Promise((done) => {
    waiting[first ? "push" : "unshift"]({
      wanted,
      skip: () => done(null),
      run: async () => {
        try {
          const found = await read(await getJson(`${API}/${path}`));
          failures = 0;
          done({ found });
        } catch (error) {
          if (error instanceof Error && error.message === "lookup 429") await pause(60_000);
          else failures++;
          done(null);
        }
      },
    });
    void askAll();
  });
}

const toDataUrl = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error("unreadable picture"));
    reader.readAsDataURL(blob);
  });

/** Logos come on a clear sheet of this shape, larger than the drawing. */
const SHEET = 800 / 310;
const LOGO_HEIGHT = 72;

/** Trims the empty sheet around a logo and sees whether it is light or dark. */
async function trimLogo(blob: Blob, url: string): Promise<Logo> {
  const bitmap = await createImageBitmap(blob);
  const { width, height } = bitmap;
  const sheet = new OffscreenCanvas(width, height);
  const context = sheet.getContext("2d", { willReadFrequently: true });
  if (!context) return { src: url, ratio: width / height, dark: true };
  context.drawImage(bitmap, 0, 0);
  bitmap.close();
  const { data } = context.getImageData(0, 0, width, height);
  let [left, top, right, bottom] = [width, height, 0, 0];
  let light = 0;
  let seen = 0;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      if (data[i + 3]! < 40) continue;
      left = Math.min(left, x);
      right = Math.max(right, x + 1);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y + 1);
      light += luminance([data[i]!, data[i + 1]!, data[i + 2]!]);
      seen++;
    }
  if (seen === 0) throw new Error("empty logo");
  const ratio = (right - left) / (bottom - top);
  const small = new OffscreenCanvas(Math.round(LOGO_HEIGHT * ratio), LOGO_HEIGHT);
  const pen = small.getContext("2d");
  if (!pen) return { src: url, ratio: width / height, dark: true };
  pen.imageSmoothingQuality = "high";
  pen.drawImage(sheet, left, top, right - left, bottom - top, 0, 0, small.width, small.height);
  const src = await toDataUrl(await small.convertToBlob({ type: "image/png" }));
  return { src, ratio, dark: light / seen > 0.18 };
}

interface Kept<T> {
  at: number;
  found: T | null;
  /** Told from the namesakes of other countries. */
  checked?: boolean;
}
/** After this long, what was not there is looked for again. */
const AGAIN = 60 * 86_400_000;
const known = new Map<string, Kept<unknown>>();

async function recall<T>(key: string): Promise<Kept<T> | undefined> {
  const here = (known.get(key) ?? (await getSetting(key))) as Kept<T> | undefined;
  if (here && !known.has(key)) known.set(key, here);
  return known.get(key) as Kept<T> | undefined;
}

/** Reads what is kept on the device, or asks for it once and keeps the answer, even a no. */
async function keep<T>(
  key: string,
  wanted: () => boolean,
  find: (wanted: () => boolean) => Promise<{ found: T | null } | null>,
  /** What was found before may be of a namesake: look once more. */
  check = false,
): Promise<T | null> {
  const here = await recall<T>(key);
  if (here) {
    const good = here.found ? !check || here.checked : Date.now() - here.at < AGAIN;
    if (good) return here.found;
  }
  if (!wanted()) return here?.found ?? null;
  // Another record of the same artist may have had the answer while this one waited.
  const answer = await find(() => wanted() && known.get(key) === here);
  if (!answer) return kept<T>(key);
  const now: Kept<T> = { at: Date.now(), found: answer.found, ...(check && { checked: true }) };
  known.set(key, now);
  await setSetting(key, now);
  return now.found;
}

const kept = <T>(key: string) => (known.get(key) as Kept<T> | undefined)?.found ?? null;
const logoKey = (artist: string) => `spine-logo:${artistKey(artist)}`;
const spineKey = (album: string) => `spine-album:${album}`;
export const keptLogo = (artist: string) => kept<Logo>(logoKey(artist));
export const keptSpine = (album: string) => kept<string>(spineKey(album));

/** The logo kept on the device, to show while it is checked. */
export const recallLogo = async (artist: string): Promise<Logo | null> =>
  (await recall<Logo>(logoKey(artist)))?.found ?? null;

export const findLogo = (
  artist: string,
  italian: boolean,
  wanted: () => boolean,
): Promise<Logo | null> =>
  keep(
    logoKey(artist),
    wanted,
    (needed) =>
      ask(`search.php?s=${encodeURIComponent(artist)}`, true, needed, async (answer) => {
        const url = readLogo(answer, artist, italian);
        if (!url) return null;
        const before = keptLogo(artist);
        if (before) return before;
        // Where its site does not let it be read, it can still be shown from there.
        const blob = await getImage(url).catch(() => null);
        return blob ? trimLogo(blob, url) : { src: url, ratio: SHEET, dark: true };
      }),
    italian,
  );

/* ---------- spines known by sight ---------- */

/** How a sleeve is printed: its card, and the inks of the artist and of the title. */
export interface PrintedSpine extends SpineColors {
  title: string;
}
/** Records the listener has shown, which neither the cover nor the web tells rightly. */
const PRINTED: Record<string, PrintedSpine> = {
  "meg|psychodelice": { back: "rgb(246 244 245)", ink: "rgb(26 24 26)", title: "rgb(232 52 140)" },
};
export const printedSpine = (artist: string, album: string): PrintedSpine | null =>
  PRINTED[`${norm(artist)}|${norm(album)}`] ?? null;

export const findSpine = (
  id: string,
  artist: string,
  album: string,
  wanted: () => boolean,
): Promise<string | null> =>
  keep(spineKey(id), wanted, (needed) => {
    const query = `s=${encodeURIComponent(artist)}&a=${encodeURIComponent(album)}`;
    return ask(`searchalbum.php?${query}`, false, needed, async (answer) => {
      const url = readSpine(answer, artist, album);
      if (!url) return null;
      const blob = await getImage(url).catch(() => null);
      return blob ? toDataUrl(blob) : url;
    });
  });
