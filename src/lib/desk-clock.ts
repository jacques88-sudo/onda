/**
 * The clock on the desktop of a Mac (mac/main.swift). It is an app of its own: Onda finds it at an
 * address that only the same computer can reach.
 */
import { isMac } from "@/lib/apple";
import { canFloat } from "@/lib/clock-window";

const ADDRESS = "http://127.0.0.1:47615";
const KEY = "onda:desk-clock";

/** Safari does not let a page speak to an app. */
export const canHaveDeskClock = () => isMac() && canFloat();

const listeners = new Set<() => void>();
export const hasDeskClock = () => canHaveDeskClock() && localStorage.getItem(KEY) === "1";
export function onDeskClock(tell: () => void): () => void {
  listeners.add(tell);
  return () => listeners.delete(tell);
}

async function ask(path: string, options: RequestInit = {}): Promise<Response> {
  const answer = await fetch(ADDRESS + path, {
    ...options,
    // What Chrome wants to read before it asks the person for the permission.
    targetAddressSpace: "loopback",
  } as RequestInit);
  if (!answer.ok) throw new Error(`The desktop clock answered ${answer.status}`);
  return answer;
}

/** To be called from a tap: the first time the browser asks for the permission. */
export async function joinDeskClock(): Promise<void> {
  await ask("/hello");
  localStorage.setItem(KEY, "1");
  for (const tell of listeners) tell();
}

export interface DeskSong {
  title: string;
  artist: string;
  cover: string;
}
export interface DeskHeard extends DeskSong {
  paused: boolean;
}
export interface DeskNews {
  songs?: readonly (DeskSong & { minute: number; words: string })[];
  heard: DeskHeard | null;
}

/** Tells the clock, and gives it the covers that it has not got yet. */
export async function tellDeskClock(
  news: DeskNews,
  picture: (cover: string) => Promise<Blob | null>,
): Promise<void> {
  const answer = await ask("/news", { method: "POST", body: JSON.stringify(news) });
  const { lacks } = (await answer.json()) as { lacks: string[] };
  for (const cover of lacks) {
    const body = await picture(cover).catch(() => null);
    if (body) await ask(`/cover/${cover}`, { method: "POST", body });
  }
}

/** The keys of the clock. */
export type DeskOrder = "play" | "pause" | "stop" | "next" | "previous";

/** Obeys the keys of the clock: the answer comes when one is pressed, or empty after a while. */
export async function obeyDeskClock(
  obey: (order: DeskOrder) => void,
  signal: AbortSignal,
  retry = 15_000,
): Promise<void> {
  while (!signal.aborted) {
    try {
      const { order } = (await (await ask("/order", { signal })).json()) as { order?: DeskOrder };
      if (order && !signal.aborted) obey(order);
    } catch {
      // The clock is closed, or too old to have keys.
      if (!signal.aborted) await new Promise((done) => setTimeout(done, retry));
    }
  }
}

/** Said while the page closes, when no answer can be waited for. */
export function leaveDeskClock(): void {
  void ask("/news", {
    method: "POST",
    body: JSON.stringify({ heard: null }),
    keepalive: true,
  }).catch(() => undefined);
}
