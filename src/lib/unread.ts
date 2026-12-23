/** What Shazam wrote and Onda could not read, kept so that the listener can report it. */
const KEY = "onda-shazam-unread";
const KEPT = 20;

export function readUnread(): string[] {
  try {
    const lines: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(lines) ? lines.filter((line) => typeof line === "string") : [];
  } catch {
    return [];
  }
}

export function keepUnread(line: string): void {
  const lines = readUnread();
  if (lines.includes(line)) return;
  try {
    localStorage.setItem(KEY, JSON.stringify([...lines, line].slice(-KEPT)));
    window.dispatchEvent(new Event("onda:unread"));
  } catch {
    // Only an aid: nothing depends on it.
  }
}
