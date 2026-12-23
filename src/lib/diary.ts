/**
 * What the player went through lately: why it stopped, and how it started again. It stays on the
 * phone and holds no titles; the listener can copy it from the settings when something goes wrong.
 */
const KEY = "onda-diary";
const KEPT = 150;

export function readDiary(): string[] {
  try {
    const lines: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(lines) ? lines.filter((line) => typeof line === "string") : [];
  } catch {
    return [];
  }
}

export function note(what: string): void {
  try {
    const when = new Date().toLocaleString("it-IT", { dateStyle: "short", timeStyle: "medium" });
    const seen = document.visibilityState === "visible" ? "" : " (schermo spento)";
    localStorage.setItem(
      KEY,
      JSON.stringify([...readDiary(), `${when}${seen}: ${what}`].slice(-KEPT)),
    );
  } catch {
    // Without room for it, the music matters more.
  }
}
