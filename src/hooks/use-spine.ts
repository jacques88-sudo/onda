import { useEffect, useState, type RefObject } from "react";

import { useCoverUrl, useOnline } from "@/hooks/use-library";
import { getSetting, setSetting } from "@/lib/db";
import { UNKNOWN_ARTIST } from "@/lib/music";
import { isFiledItalian, type Standing } from "@/lib/shelf";
import {
  css,
  findLogo,
  findSpine,
  keptLogo,
  keptSpine,
  pickColors,
  plainInk,
  recallLogo,
  type Logo,
  type SpineColors,
} from "@/lib/spine";

/** Colours already read from the covers, kept so that a shelf has them at once next time. */
const COLORS = "spine-colors";
const colors = new Map<string, SpineColors>();
let loading: Promise<void> | undefined;
const loadColors = () =>
  (loading ??= getSetting(COLORS)
    .then((saved) => {
      if (typeof saved !== "object" || saved === null) return;
      for (const [id, pair] of Object.entries(saved as Record<string, unknown>))
        if (Array.isArray(pair) && typeof pair[0] === "string" && typeof pair[1] === "string")
          colors.set(id, { back: pair[0], ink: pair[1] });
    })
    .catch(() => undefined));
let saving: ReturnType<typeof setTimeout> | undefined;
function saveColors() {
  clearTimeout(saving);
  saving = setTimeout(() => {
    const all = Object.fromEntries([...colors].map(([id, { back, ink }]) => [id, [back, ink]]));
    void setSetting(COLORS, all).catch(() => undefined);
  }, 2000);
}

const SIDE = 32;
async function readColors(url: string): Promise<SpineColors | null> {
  const picture = await (await fetch(url)).blob();
  const bitmap = await createImageBitmap(picture, { resizeWidth: SIDE, resizeHeight: SIDE });
  const canvas = new OffscreenCanvas(SIDE, SIDE);
  const context = canvas.getContext("2d", { willReadFrequently: true });
  context?.drawImage(bitmap, 0, 0);
  bitmap.close();
  if (!context) return null;
  const { back, ink } = pickColors(context.getImageData(0, 0, SIDE, SIDE).data, SIDE);
  return { back: css(back), ink: css(ink) };
}

/** A few covers at a time, so a full shelf never makes scrolling stutter. */
const AT_ONCE = 3;
let working = 0;
const waiting: (() => void)[] = [];
async function colorsOf(id: string, url: string, wanted: () => boolean) {
  await loadColors();
  if (!colors.has(id)) {
    if (working >= AT_ONCE) await new Promise<void>((go) => waiting.push(go));
    working++;
    try {
      const read = wanted() && !colors.has(id) ? await readColors(url) : null;
      if (read) {
        colors.set(id, read);
        saveColors();
      }
    } catch {
      // A cover that cannot be read leaves the plain card.
    } finally {
      working--;
      waiting.pop()?.();
    }
  }
  return colors.get(id) ?? null;
}

/** Cards for records without a cover, each always the same. */
const CARDS = [
  [23, 22, 26],
  [160, 42, 44],
  [34, 64, 95],
  [56, 84, 74],
  [61, 44, 77],
  [181, 101, 47],
  [42, 50, 64],
  [203, 183, 147],
] as const;
export function hashOf(text: string): number {
  let h = 7;
  for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) >>> 0;
  return h;
}

export function useSpineColors(coverId: string | null, seed: string): SpineColors {
  const url = useCoverUrl(coverId);
  const [read, setRead] = useState<{ id: string; colors: SpineColors } | null>(null);
  useEffect(() => {
    if (!coverId || !url || colors.has(coverId)) return;
    let live = true;
    void colorsOf(coverId, url, () => live).then((found) => {
      if (live && found) setRead({ id: coverId, colors: found });
    });
    return () => {
      live = false;
    };
  }, [coverId, url]);
  const known = coverId && (colors.get(coverId) ?? (read?.id === coverId ? read.colors : null));
  if (known) return known;
  const card = CARDS[hashOf(seed) % CARDS.length]!;
  return { back: css(card), ink: css(plainInk(card)) };
}

const watched = new WeakMap<Element, (seen: boolean) => void>();
let watcher: IntersectionObserver | undefined;
/** One observer for all the spines: a library has hundreds. */
function watch(node: Element, tell: (seen: boolean) => void) {
  watcher ??= new IntersectionObserver((entries) => {
    for (const { target, isIntersecting } of entries) watched.get(target)?.(isIntersecting);
  });
  watched.set(node, tell);
  watcher.observe(node);
  return () => {
    watcher?.unobserve(node);
    watched.delete(node);
  };
}

/** The real spine of a record and the name as its artist draws it, looked for once on screen. */
export function useSpineArt(
  ref: RefObject<HTMLElement | null>,
  record: Standing,
  needed: boolean,
): { spine: string | null; logo: Logo | null } {
  const online = useOnline();
  const { artist, name } = record;
  // Only an album has a spine of its own; the others carry the name of the artist.
  const id = record.kind === "album" ? record.album : null;
  const nobody = record.kind === "filter" || artist === UNKNOWN_ARTIST || artist === "Artisti vari";
  const italian = isFiledItalian(record.tracks);
  const [, redraw] = useState(0);
  useEffect(() => {
    const node = ref.current;
    if (!node || !needed || nobody) return;
    let seen = false;
    let started = false;
    const look = async () => {
      const wanted = () => seen && online && document.visibilityState === "visible";
      const before = await recallLogo(artist);
      if (before) redraw((n) => n + 1);
      // One kept from before goes when it turns out to be of a namesake.
      if ((await findLogo(artist, italian, wanted)) !== before) redraw((n) => n + 1);
      if (id && (await findSpine(id, artist, name, wanted))) redraw((n) => n + 1);
    };
    const stop = watch(node, (now) => {
      seen = now;
      if (!now || started) return;
      started = true;
      void look()
        .catch(() => undefined)
        .finally(() => (started = false));
    });
    return () => {
      seen = false;
      stop();
    };
  }, [ref, needed, nobody, online, id, artist, name, italian]);
  return needed
    ? { spine: id ? keptSpine(id) : null, logo: keptLogo(artist) }
    : { spine: null, logo: null };
}
