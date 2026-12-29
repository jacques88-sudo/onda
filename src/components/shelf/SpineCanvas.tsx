import { useEffect, useRef, useState, useSyncExternalStore } from "react";

import { useCoverUrl } from "@/hooks/use-library";
import { kindOf, paintSpine, spineFonts, type SpineLook } from "@/lib/spine-paint";

/** Painting shares each frame with scrolling: a few spines at a time, in order. */
const queue = new Set<() => void>();
let frame = 0;
function work() {
  frame = 0;
  const until = performance.now() + 5;
  for (const job of queue) {
    queue.delete(job);
    job();
    if (performance.now() > until) break;
  }
  if (queue.size > 0) frame = requestAnimationFrame(work);
}
function soon(job: () => void) {
  queue.add(job);
  frame ||= requestAnimationFrame(work);
  return () => void queue.delete(job);
}

const near = new WeakMap<Element, (close: boolean) => void>();
let watcher: IntersectionObserver | undefined;
/** Tells when a spine comes near the screen, also from the side of its row. */
function watch(node: Element, tell: (close: boolean) => void) {
  watcher ??= new IntersectionObserver(
    (entries) => {
      for (const { target, isIntersecting } of entries) near.get(target)?.(isIntersecting);
    },
    { rootMargin: "500px 0px", scrollMargin: "0px 400px" } as IntersectionObserverInit,
  );
  near.set(node, tell);
  watcher.observe(node);
  return () => {
    watcher?.unobserve(node);
    near.delete(node);
  };
}

/** Logos, real spines and framed lettering, ready to be drawn. */
const pictures = new Map<string, HTMLImageElement>();
async function picture(src: string) {
  if (pictures.has(src)) return;
  const image = new Image();
  image.referrerPolicy = "no-referrer";
  image.src = src;
  await image.decode();
  pictures.set(src, image);
}

const strips = new Map<string, HTMLCanvasElement>();
/** The left edge of a cover, where the picture goes on around the corner. */
async function strip(id: string, url: string) {
  if (strips.has(id)) return;
  const cover = await createImageBitmap(await (await fetch(url)).blob(), {
    resizeWidth: 256,
    resizeHeight: 256,
    resizeQuality: "medium",
  });
  const canvas = document.createElement("canvas");
  [canvas.width, canvas.height] = [10, 256];
  canvas.getContext("2d")?.drawImage(cover, 2, 0, 10, 256, 0, 0, 10, 256);
  cover.close();
  strips.set(id, canvas);
}

const media = (query: string) =>
  [
    (tell: () => void) => {
      const list = matchMedia(query);
      list.addEventListener("change", tell);
      return () => list.removeEventListener("change", tell);
    },
    () => matchMedia(query).matches,
    () => false,
  ] as const;
/** The same two as in the styles: a phone lying on its side, and the screen of a computer. */
const LOW = media("(max-height: 520px)");
const LARGE = media("(min-width: 1100px) and (min-height: 640px)");
/** How much larger the whole shelf is, seen from a desk and not from the hand. */
export const useShelfScale = () => (useSyncExternalStore(...LARGE) ? 1.4 : 1);

/** The picture of a spine: painted when it comes near the screen, let go when it is far. */
export function SpineCanvas({
  width,
  height,
  scale: larger = 1,
  coverId = null,
  look,
  onBroken,
}: {
  width: number;
  height?: number;
  /** Everything on it grows by this. */
  scale?: number;
  coverId?: string | null;
  look: Omit<SpineLook, "strip">;
  /** A picture that cannot be had. */
  onBroken?: (src: string) => void;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const url = useCoverUrl(coverId);
  const low = useSyncExternalStore(...LOW);
  const h = height ?? (low ? 206 : 256);
  const [close, setClose] = useState(false);
  useEffect(() => (ref.current ? watch(ref.current, setClose) : undefined), []);

  const { seed, artist, name, count, colors, pieces, logo, spine } = look;
  const { back, ink } = colors;
  const broken = useRef(onBroken);
  useEffect(() => {
    broken.current = onBroken;
  });
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    if (!close) {
      canvas.width = canvas.height = 0;
      return;
    }
    let live = true;
    const paint = () => {
      const scale = Math.min(3, Math.max(2, devicePixelRatio)) * larger;
      canvas.width = Math.round(width * scale);
      canvas.height = Math.round(h * scale);
      const g = canvas.getContext("2d");
      if (!g) return;
      g.scale(canvas.width / width, scale);
      paintSpine(
        g,
        width,
        h,
        {
          seed,
          artist,
          name,
          count,
          colors: { back, ink },
          pieces,
          logo,
          spine,
          strip: coverId ? strips.get(coverId) : null,
        },
        pictures,
      );
    };
    let cancel: (() => void) | undefined;
    const start = () => {
      if (!live) return;
      cancel?.();
      cancel = soon(paint);
    };
    const load = [...(pieces ?? []).map(({ src }) => src), spine, logo?.src].filter(
      (src): src is string => Boolean(src) && !pictures.has(src!),
    );
    const wraps =
      kindOf(seed) === "art" && !pieces && coverId && url && !strips.has(coverId)
        ? [strip(coverId, url).catch(() => undefined)]
        : [];
    const wanted = load.map((src) =>
      picture(src).catch(() => {
        if (live) broken.current?.(src);
      }),
    );
    void spineFonts().then(() => {
      start();
      if (wanted.length + wraps.length > 0) void Promise.all([...wanted, ...wraps]).then(start);
    });
    return () => {
      live = false;
      cancel?.();
    };
  }, [
    close,
    width,
    h,
    larger,
    seed,
    artist,
    name,
    count,
    back,
    ink,
    pieces,
    logo,
    spine,
    coverId,
    url,
  ]);
  return <canvas ref={ref} width={0} height={0} aria-hidden />;
}
