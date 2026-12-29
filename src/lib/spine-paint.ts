import { dice } from "@/lib/record-art";
import {
  cardFor,
  type Lettering,
  type Logo,
  type PrintedSpine,
  type SpineColors,
} from "@/lib/spine";

/**
 * The spine of a sleeve as it looks in a full, dim shelf: a thin flat strip of card with sharp
 * edges, small lettering on part of it and the dark before the next one. No rounding and no
 * raised bands, which would make a book of it.
 */
export interface SpineLook {
  /** Decides everything left to chance, so a record always looks the same. */
  seed: number;
  /** What the cover gives: its card and an ink that reads on it. */
  colors: SpineColors;
  artist: string;
  name: string;
  /** On an artist or a filter: how many songs, written small at the foot. */
  count?: string | undefined;
  /** How this very sleeve is printed. */
  printed?: PrintedSpine | null | undefined;
  /** Lettering framed on the cover by the listener. */
  pieces?: readonly Lettering[] | undefined;
  logo?: Logo | null | undefined;
  /** Address of a picture of the real spine. */
  spine?: string | null | undefined;
  /** The edge of the cover, for a sleeve whose picture goes on around the corner. */
  strip?: CanvasImageSource | null | undefined;
}
type Pictures = ReadonlyMap<string, CanvasImageSource>;

const DARK = [
  "#0f1216",
  "#131b2b",
  "#1b1310",
  "#0e1c1a",
  "#1a1a1e",
  "#231411",
  "#0b0c0e",
  "#1b1626",
];
const PAPER = ["#cdd4d4", "#d8d0bd", "#b6c1c8", "#ddd9cf", "#c3bba9"];
const LIGHT = ["#e4e8e6", "#c9d2d6", "#e6d9b4", "#d8a24c", "#d9604a", "#8fb7cf", "#e9e4da"];
const INK = ["#17191d", "#1c2f4d", "#8e1f1a", "#2a2a2a", "#3a2c1c"];

/** Weight and family, size against the spine, space between the letters, capitals. */
const TYPE = [
  ['500 # "Archivo Narrow Variable"', 0.84, 0.03, true],
  ['500 # "Archivo Narrow Variable"', 0.86, 0.02, false],
  ["500 # Oswald", 0.8, 0.05, true],
  ['400 # "Bebas Neue"', 0.95, 0.06, true],
  ['600 # "Figtree Variable"', 0.74, 0.02, false],
  ['600 # "Figtree Variable"', 0.68, 0.06, true],
  ['600 # "Josefin Sans"', 0.7, 0.24, true],
  ["400 # Anton", 0.76, 0.05, true],
  ["700 # Syncopate", 0.5, 0.08, true],
  ['500 # "Archivo Narrow Variable"', 0.8, 0.16, true],
  ['700 # "Courier Prime"', 0.74, 0, false],
  ['700 # "Libre Baskerville"', 0.66, 0.03, true],
] as const;
/** Of the sleeves known by sight. */
const PRINTED_TYPE = ['800 # "Figtree Variable"', 0.78, 0.03, true] as const;
/** Letters a face lacks come from the plain one. */
const fontOf = (face: string, size: number) =>
  `${face.replace("#", `${size.toFixed(2)}px`)}, "Archivo Narrow Variable", sans-serif`;

let fonts: Promise<unknown> | undefined;
/** A canvas does not wait for its fonts: they have to be there first. */
export const spineFonts = () =>
  (fonts ??= Promise.all(
    [...new Set(TYPE.map(([face]) => face))].map((face) =>
      document.fonts?.load(fontOf(face, 10)).catch(() => undefined),
    ),
  ));

export type SpineKind = "dark" | "paper" | "cover" | "art";
/** About half of the sleeves are nearly black; one in five wraps its cover around the corner. */
export function kindOf(seed: number): SpineKind {
  const k = dice(seed)();
  return k < 0.5 ? "dark" : k < 0.66 ? "paper" : k < 0.8 ? "cover" : "art";
}

/** With a drawn name on it. */
export const LETTERED = 17.5;
/** Millimetres of card: more songs, a thicker sleeve. */
export function spineWidth(seed: number, songs: number, lettered: boolean): number {
  if (lettered) return LETTERED;
  const roll = dice(seed ^ 0x51)();
  const width = songs > 9 ? 14 + roll * 3 : songs > 3 ? 12.8 + roll * 2.8 : 11.6 + roll * 2.8;
  return Math.round(width * 10) / 10;
}
/** Records never stand perfectly straight. */
export const spineTilt = (seed: number) => ((dice(seed ^ 0x33)() - 0.5) * 0.44).toFixed(2);

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

export function paintSpine(
  g: CanvasRenderingContext2D,
  w: number,
  h: number,
  look: SpineLook,
  pictures: Pictures,
): void {
  const { seed, colors, logo } = look;
  const roll = dice(seed ^ 77);
  const pick = <T>(all: readonly T[]) => all[Math.floor(roll() * all.length)]!;
  const cut = look.pieces?.flatMap((piece) => {
    const picture = pictures.get(piece.src);
    return picture ? [{ picture, ratio: piece.ratio }] : [];
  });
  const real = look.spine ? pictures.get(look.spine) : undefined;
  const drawn = logo ? pictures.get(logo.src) : undefined;
  const lettered = Boolean(cut?.length || real || drawn);

  let kind = kindOf(seed);
  let back = colors.back;
  let ink = colors.ink;
  if (look.pieces || look.printed) kind = "cover";
  else if (logo && drawn) {
    // The logo stays as it is, so the card is one it reads on.
    if (kind === "cover" || kind === "art") {
      kind = "cover";
      ({ back, ink } = cardFor(colors, logo.dark));
    } else kind = logo.dark ? "dark" : "paper";
  }
  if (kind === "art" && !look.strip) kind = "cover";
  if (kind === "dark") [back, ink] = [pick(DARK), pick(LIGHT)];
  if (kind === "paper") [back, ink] = [pick(PAPER), pick(INK)];
  const second = roll() < 0.35 ? pick(kind === "dark" ? LIGHT : INK) : ink;
  const ink2 = look.printed?.title ?? (kind === "dark" || kind === "paper" ? second : ink);

  const top = 3 + roll() * 1.6;
  const gap = lettered ? 1.4 : 1.3 + roll() * 2.3;
  const b = w - gap;
  g.fillStyle = "#020304";
  g.fillRect(0, 0, w, h);
  // The front of the sleeve, barely seen in the dark, and the pale edge of what is inside it.
  g.fillStyle = colors.back;
  g.globalAlpha = 0.32;
  g.fillRect(b, top + 1, gap * 0.5, h);
  if (roll() < 0.62) {
    g.fillStyle = roll() < 0.75 ? "#a9c6d2" : "#e6d9bd";
    g.globalAlpha = 0.35 + roll() * 0.5;
    g.fillRect(b + gap * 0.35, top + roll() * 3, 0.45 + roll() * 0.35, h);
    if (gap > 2.6) {
      g.globalAlpha *= 0.6;
      g.fillRect(b + gap * 0.72, top + 2, 0.4, h);
    }
  }
  g.globalAlpha = 1;
  g.fillStyle = back;
  g.fillRect(0, top, b, h);
  if (kind === "art" && look.strip && !real) {
    g.drawImage(look.strip, 0, top, b, h - top);
    g.fillStyle = "#0005";
    g.fillRect(0, top, b, h);
    ink = "#f4f1ea";
  }

  wear(g, roll, { b, h, top, pale: kind === "paper" });
  // A cold, dim light, weaker towards the top.
  g.globalCompositeOperation = "multiply";
  const light = g.createLinearGradient(0, 0, 0, h);
  light.addColorStop(0, "#8b99a2");
  light.addColorStop(0.2, "#c6d2d8");
  light.addColorStop(0.8, "#d2dadc");
  light.addColorStop(1, "#a6b1b6");
  g.fillStyle = light;
  g.fillRect(0, 0, w, h);
  g.globalCompositeOperation = "source-over";

  // Pictures of others go on last, as they are.
  g.imageSmoothingQuality = "high";
  if (real && !cut?.length) {
    g.drawImage(real, 0, top, b, h - top);
    return;
  }
  const lying = (picture: CanvasImageSource, y: number, thick: number, long: number) => {
    g.save();
    g.translate(b / 2, y);
    g.rotate(Math.PI / 2);
    g.drawImage(picture, 0, -thick / 2, long, thick);
    g.restore();
  };
  const start = top + 9;
  const end = h - 10;
  if (cut?.length) {
    const sum = cut.reduce((total, { ratio }) => total + ratio, 0);
    const thick = Math.min(b - 1.6, (end - start - (cut.length - 1) * 9) / sum);
    let y = start;
    for (const { picture, ratio } of cut) {
      lying(picture, y, thick, thick * ratio);
      y += thick * ratio + 9;
    }
    return;
  }
  let from = start;
  if (logo && drawn) {
    const thick = Math.min(b - 1.4, ((end - start) * 0.62) / logo.ratio);
    lying(drawn, start, thick, thick * logo.ratio);
    from += thick * logo.ratio + 9;
  }

  g.save();
  g.translate(b / 2, 0);
  g.rotate(Math.PI / 2);
  g.textBaseline = "middle";
  const face = look.printed ? PRINTED_TYPE : pick(TYPE);
  const other = look.printed || roll() < 0.75 ? face : pick(TYPE);
  const word = (
    text: string,
    [font, size, space, capitals]: (typeof TYPE)[number] | typeof PRINTED_TYPE,
    most: number,
  ) => {
    let said = capitals ? text.toUpperCase() : text;
    let px = Math.min(9.4, Math.max(5.8, b * size * 0.82));
    const set = () => {
      g.font = fontOf(font, px);
      g.letterSpacing = `${(space * px).toFixed(2)}px`;
    };
    set();
    while (g.measureText(said).width > most && px > 5.6) {
      px -= 0.3;
      set();
    }
    if (g.measureText(said).width > most) {
      while (said.length > 2 && g.measureText(`${said}…`).width > most) said = said.slice(0, -1);
      said = `${said.trimEnd()}…`;
    }
    return { said, font: g.font, space: g.letterSpacing, long: g.measureText(said).width };
  };
  const put = (what: ReturnType<typeof word>, x: number, color: string) => {
    g.font = what.font;
    g.letterSpacing = what.space;
    g.fillStyle = color;
    g.fillText(what.said, x, 0.3);
  };
  if (look.count) {
    const songs = word(look.count, TYPE[1], 60);
    g.globalAlpha = 0.7;
    put(songs, end - songs.long, ink);
    g.globalAlpha = 1;
    if (drawn) return g.restore();
    const who = word(look.artist, face, end - from - songs.long - 12);
    const spare = end - from - songs.long - 12 - who.long;
    put(who, from + spare * (roll() < 0.65 ? 0 : roll()), ink);
    return g.restore();
  }
  const room = end - from;
  const alone = Boolean(drawn) || same(look.artist, look.name) || !look.artist;
  const first = alone ? null : word(look.artist, face, room * 0.46);
  const title = word(look.name, other, room - (first ? first.long + 10 : 0));
  const between = 7 + roll() * 7;
  const total = (first ? first.long + between : 0) + title.long;
  // Lettering takes only a part of the spine, high up on most.
  const place = roll();
  if (first && place > 0.88) {
    put(first, from, ink);
    put(title, end - title.long, ink2);
  } else {
    const at =
      place < 0.55
        ? from + roll() * 8
        : place < 0.75
          ? end - total
          : from + (room - total) * (0.3 + roll() * 0.4);
    const x = Math.max(from, Math.min(at, end - total));
    if (first) put(first, x, ink);
    put(title, first ? x + first.long + between : x, kind === "art" ? ink : ink2);
  }
  g.restore();
}

/** Card whitened on its edges, two crisp lines at the sides, and now and then the plastic. */
function wear(
  g: CanvasRenderingContext2D,
  roll: () => number,
  { b, h, top, pale }: { b: number; h: number; top: number; pale: boolean },
) {
  for (let n = 0; n < 14; n++) {
    g.fillStyle = pale
      ? `rgba(50,40,30,${roll() * 0.25})`
      : `rgba(255,255,255,${0.08 + roll() * 0.3})`;
    const y = roll() < 0.6 ? top + roll() ** 2 * 26 : h - roll() ** 2 * 22;
    g.fillRect(roll() < 0.5 ? 0 : b - 0.5, y, 0.3 + roll() * 0.4, 1 + roll() * 5);
  }
  g.fillStyle = pale ? "#ffffff59" : "#ffffff30";
  g.fillRect(0, top, 0.45, h);
  g.fillStyle = "#0006";
  g.fillRect(b - 0.5, top, 0.5, h);
  g.fillStyle = pale ? "#ffffff80" : "#ffffff4d";
  g.fillRect(0, top, b, 0.5);
  const shine = roll();
  if (shine >= 0.3) return;
  g.fillStyle = g.strokeStyle = "#dff0f6";
  g.globalAlpha = 0.32;
  g.fillRect(b * (0.12 + roll() * 0.2), top + roll() * 40, 0.45, h * (0.4 + roll() * 0.6));
  if (shine < 0.13) {
    g.globalAlpha = 0.4;
    g.lineWidth = 0.4;
    g.strokeRect(0.2, 0.6, b - 0.3, h);
    for (let n = 0; n < 7; n++) {
      g.globalAlpha = 0.2 + roll() * 0.3;
      const y = top + roll() * 34;
      const x = roll() * b;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + (roll() - 0.5) * 2, y + 3 + roll() * 9);
      g.stroke();
    }
  }
  g.globalAlpha = 1;
}
