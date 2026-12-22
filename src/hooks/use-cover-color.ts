import { useEffect, useState } from "react";

import { useCoverUrl } from "@/hooks/use-library";

export interface SpineColor {
  /** Average colour of the cover, as a CSS colour. */
  background: string;
  /** Whether dark lettering reads better than light on it. */
  light: boolean;
}

const cache = new Map<string, SpineColor>();

function sample(image: HTMLImageElement): SpineColor | null {
  const canvas = document.createElement("canvas");
  canvas.width = 8;
  canvas.height = 8;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return null;
  context.drawImage(image, 0, 0, 8, 8);
  const { data } = context.getImageData(0, 0, 8, 8);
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
  return { background: `rgb(${r} ${g} ${b})`, light: 0.299 * r + 0.587 * g + 0.114 * b > 150 };
}

/** The colour a record's spine takes from its cover; null until the cover is known. */
export function useCoverColor(coverId: string | null | undefined): SpineColor | null {
  const url = useCoverUrl(coverId);
  const [color, setColor] = useState<SpineColor | null>(() => (coverId ? (cache.get(coverId) ?? null) : null));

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
    const image = new Image();
    image.onload = () => {
      const sampled = sample(image);
      if (!sampled) return;
      cache.set(coverId, sampled);
      if (live) setColor(sampled);
    };
    image.src = url;
    return () => {
      live = false;
    };
  }, [coverId, url]);

  return color;
}
