import { toast } from "sonner";

/** How long the app must have been out of sight before it may be opened afresh. */
const AWAY = 5 * 60_000;
const EVERY = 60 * 60_000;
/** When the app is seen again it asks sooner. */
const AGAIN = 5 * 60_000;
/** Just opened, it may still change without anybody noticing. */
const OPENING = 20_000;
const GOES_ON = "onda-goes-on";

/** True once, after changing to the new version in the middle of a song. */
export function wasRefreshed(): boolean {
  const goes = sessionStorage.getItem(GOES_ON) !== null;
  sessionStorage.removeItem(GOES_ON);
  return goes;
}

/** Lets the published app open without a connection; never used during development. */
export async function registerOffline(): Promise<void> {
  if (!import.meta.env.PROD || !("serviceWorker" in navigator)) return;
  try {
    const base = import.meta.env.BASE_URL;
    const worker = await navigator.serviceWorker.register(`${base}sw.js`, { scope: base });
    keepFresh(worker);
  } catch {
    // Offline support is optional: the app works online without it.
  }
}

/**
 * On the phone the app can stay open for days, always as it was the first time. It looks for a
 * new version now and then, and changes to it when nobody is looking and no music is playing. Until then a button offers it.
 */
function keepFresh(worker: ServiceWorkerRegistration): void {
  let asked = Date.now();
  let hiddenAt = 0;
  // The first time there is nothing older to replace.
  let known = navigator.serviceWorker.controller !== null;
  let old = false;
  let touched = false;
  window.addEventListener("pointerdown", () => (touched = true), { once: true, capture: true });
  const quiet = () => navigator.mediaSession?.playbackState !== "playing";
  const offer = () =>
    toast("C'è una nuova versione di Onda", {
      id: "new-version",
      duration: Infinity,
      action: {
        label: "Aggiorna",
        onClick: () => {
          if (!quiet()) sessionStorage.setItem(GOES_ON, "1");
          location.reload();
        },
      },
    });
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (known) {
      old = true;
      if (quiet() && !touched && performance.now() < OPENING) location.reload();
      else offer();
    }
    known = true;
  });
  const look = (wait = EVERY) => {
    if (Date.now() - asked > wait) {
      asked = Date.now();
      worker.update().catch(() => undefined);
    }
    const away = document.hidden && hiddenAt > 0 && Date.now() - hiddenAt > AWAY;
    if (old && away && quiet()) location.reload();
  };
  document.addEventListener("visibilitychange", () => {
    hiddenAt = document.hidden ? Date.now() : 0;
    look(document.hidden ? EVERY : AGAIN);
  });
  window.addEventListener("onda:seen", () => look(AGAIN));
  setInterval(() => look(), 60_000);
}
