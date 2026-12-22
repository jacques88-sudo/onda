import { useEffect, useState } from "react";

import { useCoverUrl } from "@/hooks/use-library";

export interface CoverColor {
  /** Average colour of the cover, as a CSS colour. */
  background: string;
  /** Whether dark lettering reads better than light on it. */
  light: boolean;
  /** The cover reduced to a few dots: stretched over the screen it is already blurred. */
  blurred: string;
}

const DOTS = 12;
const cache = new Map<string, CoverColor>();

/** Reads a tiny version of the picture, shrunk by the browser away from the page's own work. */
async function sample(url: string): Promise<CoverColor | null> {
  const picture = await (await fetch(url)).blob();
  const bitmap = await createImageBitmap(picture, { resizeWidth: DOTS, resizeHeight: DOTS });
  const canvas = document.createElement("canvas");
  canvas.width = DOTS;
  canvas.height = DOTS;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  context?.drawImage(bitmap, 0, 0);
  bitmap.close();
  if (!context) return null;
  const { data } = context.getImageData(0, 0, DOTS, DOTS);
  let r = 0;
  let g = 0;
  let b = 0;
  for (let i = 0; i < data.length; i += 4) {
    r += data[i] ?? 0;
    g += data[i + 1] ?? 0;
    b += data[i + 2] ?? 0;
  }
  const pixels = data.length / 4;
  r = Math.round(r / pixels);
  g = Math.round(g / pixels);
  b = Math.round(b / pixels);
  return {
    background: `rgb(${r} ${g} ${b})`,
    light: 0.299 * r + 0.587 * g + 0.114 * b > 150,
    blurred: canvas.toDataURL(),
  };
}

/** A few pictures at a time, so a whole shelf never makes scrolling stutter. */
const AT_ONCE = 3;
let working = 0;
const waiting: (() => void)[] = [];
async function sampleInTurn(url: string, wanted: () => boolean): Promise<CoverColor | null> {
  if (working >= AT_ONCE) await new Promise<void>((go) => waiting.push(go));
  working++;
  try {
    return wanted() ? await sample(url) : null;
  } catch {
    return null;
  } finally {
    working--;
    waiting.shift()?.();
  }
}

/** The main colour of a cover; null until the cover is known. */
export function useCoverColor(coverId: string | null | undefined): CoverColor | null {
  const url = useCoverUrl(coverId);
  const [color, setColor] = useState<CoverColor | null>(() =>
    coverId ? (cache.get(coverId) ?? null) : null,
  );

  useEffect(() => {
    if (!coverId || !url) {
      setColor(null);
      return;
    }
    const known = cache.get(coverId);
    if (known) {
      setColor(known);
      return;
    }
    let live = true;
    void sampleInTurn(url, () => live).then((sampled) => {
      if (!sampled) return;
      cache.set(coverId, sampled);
      if (live) setColor(sampled);
    });
    return () => {
      live = false;
    };
  }, [coverId, url]);

  return color;
}
