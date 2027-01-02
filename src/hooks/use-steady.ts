import { useEffect, useState } from "react";

/** Between two songs the music stops for a moment: not enough to go back to the clock. */
export function useSteady(playing: boolean): boolean {
  const [steady, setSteady] = useState(playing);
  useEffect(() => {
    if (playing) {
      setSteady(true);
      return;
    }
    const timer = setTimeout(() => setSteady(false), 1500);
    return () => clearTimeout(timer);
  }, [playing]);
  return steady;
}
