/** How long the app must have been out of sight before it may be opened afresh. */
const AWAY = 5 * 60_000;
const EVERY = 60 * 60_000;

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
 * new version now and then, and changes to it when nobody is looking and no music is playing.
 */
function keepFresh(worker: ServiceWorkerRegistration): void {
  let asked = Date.now();
  let hiddenAt = 0;
  // The first time there is nothing older to replace.
  let known = navigator.serviceWorker.controller !== null;
  let old = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (known) old = true;
    known = true;
  });
  const look = () => {
    if (Date.now() - asked > EVERY) {
      asked = Date.now();
      worker.update().catch(() => undefined);
    }
    const away = document.hidden && hiddenAt > 0 && Date.now() - hiddenAt > AWAY;
    const quiet = navigator.mediaSession?.playbackState !== "playing";
    if (old && away && quiet) location.reload();
  };
  document.addEventListener("visibilitychange", () => {
    hiddenAt = document.hidden ? Date.now() : 0;
    look();
  });
  setInterval(look, 60_000);
}
