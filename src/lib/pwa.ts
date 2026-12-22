/** Lets the published app open without a connection; never used during development. */
export async function registerOffline(): Promise<void> {
  if (!import.meta.env.PROD || !("serviceWorker" in navigator)) return;
  try {
    const base = import.meta.env.BASE_URL;
    await navigator.serviceWorker.register(`${base}sw.js`, { scope: base });
  } catch {
    // Offline support is optional: the app works online without it.
  }
}
