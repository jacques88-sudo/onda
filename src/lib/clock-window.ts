/** The little clock that stays above the other windows of a computer. */
interface PictureInPicture {
  requestWindow(size: { width: number; height: number }): Promise<Window>;
}
declare global {
  interface Window {
    documentPictureInPicture?: PictureInPicture;
  }
}

let open: Window | null = null;
const listeners = new Set<() => void>();
function set(next: Window | null): void {
  open = next;
  for (const tell of listeners) tell();
}

export const clockWindow = () => open;
export function onClockWindow(tell: () => void): () => void {
  listeners.add(tell);
  return () => listeners.delete(tell);
}

/** Only Chrome and Edge on a computer can keep a page above the rest. */
export const canFloat = () => "documentPictureInPicture" in window;

/** To be called from a tap, or the browser refuses. */
export async function openClockWindow(): Promise<void> {
  const made = await window.documentPictureInPicture?.requestWindow({ width: 260, height: 330 });
  if (!made) return;
  const { documentElement: page, head } = made.document;
  for (const { name, value } of document.documentElement.attributes) page.setAttribute(name, value);
  for (const style of document.querySelectorAll('style, link[rel="stylesheet"]')) {
    const copy = style.cloneNode(true);
    // The address in full: the new window has none of its own.
    if (style instanceof HTMLLinkElement) (copy as HTMLLinkElement).href = style.href;
    head.append(copy);
  }
  made.document.title = "Orologio di Onda";
  made.addEventListener("pagehide", () => open === made && set(null));
  set(made);
}

export const closeClockWindow = () => open?.close();
