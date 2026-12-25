import { hueOf } from "@/components/Cover";

/** A playlist as the icon on the home screen of the phone remembers it. */
export interface IconList {
  kind: "playlist" | "smart" | "auto" | "liked";
  /** Empty for the liked songs, which are one list only. */
  id: string;
}

export interface IconRequest extends IconList {
  shuffle: boolean;
}

export function writeRequest({ kind, id, shuffle }: IconRequest): string {
  return new URLSearchParams({ kind, id, ...(shuffle ? { shuffle: "1" } : {}) }).toString();
}

export function readRequest(text: string): IconRequest | null {
  const fields = new URLSearchParams(text);
  const kind = fields.get("kind");
  const id = fields.get("id") ?? "";
  if (kind !== "playlist" && kind !== "smart" && kind !== "auto" && kind !== "liked") return null;
  if (!id && kind !== "liked") return null;
  return { kind, id, shuffle: fields.get("shuffle") === "1" };
}

/* ---------- the request waiting for its page ---------- */

/** After this long the listener has moved on, and music starting by itself would surprise. */
const PATIENCE = 60_000;
let waiting: { request: IconRequest; since: number } | null = null;
const listeners = new Set<() => void>();

export function askToPlay(request: IconRequest): void {
  waiting = { request, since: Date.now() };
  for (const tell of listeners) tell();
}

export const waitingRequest = () => waiting;

export function onRequest(tell: () => void): () => void {
  listeners.add(tell);
  return () => listeners.delete(tell);
}

/** Hands the request over, once, to the page of its own playlist. */
export function takeRequest({ kind, id }: IconList): IconRequest | null {
  if (!waiting || waiting.request.kind !== kind || waiting.request.id !== id) return null;
  const { request, since } = waiting;
  waiting = null;
  return Date.now() - since < PATIENCE ? request : null;
}

/* ---------- the picture ---------- */

const SIDE = 432;
/** Android cuts the edges in the shape of the phone's icons: only this much surely shows. */
const SEEN = 288;

/** The cover whole in the part that shows, and its colours around it. */
export async function drawIcon(url: string | undefined, name: string, liked: boolean) {
  const canvas = new OffscreenCanvas(SIDE, SIDE);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("no canvas");
  const edge = (SIDE - SEEN) / 2;
  const cover = url
    ? await fetch(url)
        .then((answer) => answer.blob())
        .then((blob) => createImageBitmap(blob))
        .catch(() => null)
    : null;
  if (cover) {
    const side = Math.min(cover.width, cover.height);
    const from = [(cover.width - side) / 2, (cover.height - side) / 2, side, side] as const;
    context.imageSmoothingQuality = "high";
    context.filter = "blur(24px)";
    context.drawImage(cover, ...from, -40, -40, SIDE + 80, SIDE + 80);
    context.filter = "none";
    context.drawImage(cover, ...from, edge, edge, SEEN, SEEN);
    cover.close();
  } else {
    const hue = liked ? 350 : hueOf(name);
    const ground = context.createLinearGradient(edge, edge, SIDE - edge, SIDE - edge);
    ground.addColorStop(0, `oklch(0.58 0.18 ${hue})`);
    ground.addColorStop(1, `oklch(0.36 0.12 ${(hue + 50) % 360})`);
    context.fillStyle = ground;
    context.fillRect(0, 0, SIDE, SIDE);
    context.fillStyle = "white";
    context.font = "700 150px 'Bricolage Grotesque Variable', sans-serif";
    context.textAlign = "center";
    context.textBaseline = "middle";
    // The letter form of the heart, not the red picture.
    const sign = liked ? "\u2665\uFE0E" : ([...name.trim()][0] ?? "♪").toLocaleUpperCase("it");
    context.fillText(sign, SIDE / 2, SIDE / 2 + 8);
  }
  return canvas.convertToBlob({ type: "image/png" });
}
