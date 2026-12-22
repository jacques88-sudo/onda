import { useEffect, useState } from "react";

import { useCoverUrl } from "@/hooks/use-library";

/** Sharp at 100 px on a phone, and about a seventh of the full picture to draw. */
const SIDE = 256;
/** Small pictures made in this visit, by the address of the full one. */
const thumbs = new Map<string, string>();

async function shrink(url: string): Promise<string> {
  const picture = await (await fetch(url)).blob();
  const bitmap = await createImageBitmap(picture);
  const scale = Math.min(1, SIDE / Math.min(bitmap.width, bitmap.height));
  const canvas = new OffscreenCanvas(
    Math.round(bitmap.width * scale),
    Math.round(bitmap.height * scale),
  );
  const context = canvas.getContext("2d");
  if (!context) return url;
  context.imageSmoothingQuality = "high";
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return URL.createObjectURL(await canvas.convertToBlob({ type: "image/jpeg", quality: 0.82 }));
}

/** A few at a time, the last asked for first: those are the ones on screen. */
const AT_ONCE = 3;
let working = 0;
const waiting: (() => void)[] = [];
async function shrinkInTurn(url: string, wanted: () => boolean): Promise<string | null> {
  if (working >= AT_ONCE) await new Promise<void>((go) => waiting.push(go));
  working++;
  try {
    if (!wanted()) return null;
    const known = thumbs.get(url);
    if (known) return known;
    // Where the browser cannot shrink it, the full picture does the job.
    const thumb = await shrink(url).catch(() => url);
    thumbs.set(url, thumb);
    return thumb;
  } finally {
    working--;
    waiting.pop()?.();
  }
}

/** A small copy of a cover, for places that show many at once; undefined until it is ready. */
export function useCoverThumb(coverId: string | null | undefined): string | undefined {
  const url = useCoverUrl(coverId);
  const [made, setMade] = useState<{ url: string; thumb: string } | null>(null);
  useEffect(() => {
    if (!url || thumbs.has(url)) return;
    let live = true;
    void shrinkInTurn(url, () => live).then((thumb) => {
      if (live && thumb) setMade({ url, thumb });
    });
    return () => {
      live = false;
    };
  }, [url]);
  if (!url) return undefined;
  return thumbs.get(url) ?? (made?.url === url ? made.thumb : undefined);
}
