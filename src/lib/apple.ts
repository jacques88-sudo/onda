/** iPhone and iPad, where Onda is a page kept on the home screen. An iPad calls itself a Mac. */
export function isApple(): boolean {
  if (typeof navigator === "undefined") return false;
  return (
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
  );
}

/** A real Mac, where the browser needs the leave of the system to read a disk. */
export const isMac = (): boolean =>
  typeof navigator !== "undefined" && navigator.userAgent.includes("Macintosh") && !isApple();

/** True when Onda was opened from its own icon and not inside the browser. */
export function isInstalled(): boolean {
  if ((navigator as { standalone?: boolean }).standalone === true) return true;
  return window.matchMedia?.("(display-mode: standalone)").matches ?? false;
}

/**
 * Apple's browser lets a player make sound by itself only after it was used during a tap, each
 * one on its own: without this the second deck would stay silent when its track comes. The first
 * tap anywhere opens both.
 */
export function unlockPlayers(players: readonly HTMLAudioElement[]): () => void {
  const unlock = () => {
    for (const player of players) {
      if (!player.paused) continue;
      const at = player.currentTime;
      player.load();
      if (at > 0)
        player.addEventListener("loadedmetadata", () => (player.currentTime = at), { once: true });
    }
  };
  window.addEventListener("click", unlock, { once: true, capture: true });
  return () => window.removeEventListener("click", unlock, { capture: true });
}
