export type RepeatMode = "off" | "all" | "one";

/** Index of the track that follows `index`, or null when playback should stop. */
export function nextIndex(index: number, length: number, repeat: RepeatMode): number | null {
  if (length <= 0) return null;
  if (index + 1 < length) return index + 1;
  return repeat === "off" ? null : 0;
}

/** Index of the track before `index`; wraps to the end only when repeating. */
export function prevIndex(index: number, length: number, repeat: RepeatMode): number {
  if (length <= 0) return 0;
  if (index > 0) return index - 1;
  return repeat === "off" ? 0 : length - 1;
}

export function nextRepeatMode(mode: RepeatMode): RepeatMode {
  return mode === "off" ? "all" : mode === "all" ? "one" : "off";
}

/** Shuffles the items, keeping the one at `keepIndex` first so it keeps playing. */
export function shuffleKeepingFirst<T>(
  items: readonly T[],
  keepIndex: number,
  random: () => number = Math.random,
): T[] {
  const first = items[keepIndex];
  const rest = items.filter((_, i) => i !== keepIndex);
  for (let i = rest.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    const a = rest[i] as T;
    rest[i] = rest[j] as T;
    rest[j] = a;
  }
  return first === undefined ? rest : [first, ...rest];
}

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

/**
 * Moves one queue entry and says where the playing track ends up. Nothing can
 * be dropped before the playing track: what already played stays behind it.
 */
export function moveInQueue<T>(
  queue: readonly T[],
  index: number,
  from: number,
  to: number,
): { queue: T[]; index: number } {
  const same = { queue: [...queue], index };
  if (from === index || from < 0 || from >= queue.length) return same;
  const target = Math.min(Math.max(to, index + 1), queue.length - 1);
  if (from < index) return same;
  if (target === from) return same;
  const next = [...queue];
  const [item] = next.splice(from, 1);
  if (item === undefined) return same;
  next.splice(target, 0, item);
  return { queue: next, index };
}

/** A track counts as listened after 30 seconds, or half of it when it is shorter. */
export function countsAsPlay(time: number, duration: number): boolean {
  const needed = Number.isFinite(duration) && duration > 0 ? Math.min(30, duration / 2) : 30;
  return time >= needed;
}

/**
 * Volume (0 to 1) for a track that fades in at its start and out at its end.
 * `seconds` is the length of the fade out; the fade in lasts half of it.
 * Tracks too short to fade both ways play at full volume.
 */
export function fadeVolume(time: number, duration: number, seconds: number): number {
  if (!(seconds > 0) || !Number.isFinite(duration) || duration < seconds * 3) return 1;
  if (!Number.isFinite(time) || time < 0) return 1;
  const rise = time / (seconds / 2);
  const fall = (duration - time) / seconds;
  return Math.max(0, Math.min(1, rise, fall));
}
