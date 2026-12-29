import { useSyncExternalStore } from "react";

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

export const useLowScreen = () => useSyncExternalStore(...LOW);
export const useLargeScreen = () => useSyncExternalStore(...LARGE);
