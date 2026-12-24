/** Choices the listener makes; kept on the device next to the library. */

export const EQ_BANDS = [60, 230, 910, 3600, 14000] as const;
export const EQ_RANGE = 12;

export const EQ_PRESETS = {
  flat: { label: "Piatto", gains: [0, 0, 0, 0, 0] },
  bass: { label: "Bassi potenti", gains: [7, 4, 0, 0, 0] },
  rock: { label: "Rock", gains: [5, 3, -1, 3, 4] },
  pop: { label: "Pop", gains: [-1, 2, 4, 2, -1] },
  jazz: { label: "Jazz", gains: [3, 2, 0, 2, 3] },
  classical: { label: "Classica", gains: [3, 1, 0, 1, 3] },
  voice: { label: "Voce", gains: [-3, -1, 4, 3, 0] },
  treble: { label: "Acuti brillanti", gains: [0, 0, 0, 3, 6] },
} as const;
export type EqPreset = keyof typeof EQ_PRESETS | "custom";

export interface SoundSettings {
  eq: boolean;
  preset: EqPreset;
  /** Decibels for each band of EQ_BANDS. */
  gains: number[];
}

export const DEFAULT_SOUND: SoundSettings = {
  eq: false,
  preset: "flat",
  gains: [0, 0, 0, 0, 0],
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export function normalizeSound(value: unknown): SoundSettings {
  if (!isRecord(value)) return DEFAULT_SOUND;
  const raw = Array.isArray(value["gains"]) ? value["gains"] : [];
  const gains = EQ_BANDS.map((_, i) => {
    const gain: unknown = raw[i];
    return typeof gain === "number" && Number.isFinite(gain)
      ? Math.min(EQ_RANGE, Math.max(-EQ_RANGE, gain))
      : 0;
  });
  const preset = value["preset"];
  return {
    eq: value["eq"] === true,
    preset: typeof preset === "string" && preset in EQ_PRESETS ? (preset as EqPreset) : "custom",
    gains,
  };
}

export const FADE_CHOICES = [2, 4, 6, 8] as const;
export interface PlaybackSettings {
  /** Whether the end of a track goes over the start of the next. */
  overlap: boolean;
  /** For how many seconds; kept while it is off. */
  fade: number;
  /** Every song at the same volume, however loud it was recorded. */
  level: boolean;
}
export const DEFAULT_PLAYBACK: PlaybackSettings = { overlap: true, fade: 4, level: true };

export function normalizePlayback(value: unknown): PlaybackSettings {
  if (!isRecord(value)) return DEFAULT_PLAYBACK;
  const fade = value["fade"];
  return {
    // Earlier versions turned it off with 0 seconds.
    overlap: value["overlap"] !== false && fade !== 0,
    fade:
      typeof fade === "number" && (FADE_CHOICES as readonly number[]).includes(fade)
        ? fade
        : DEFAULT_PLAYBACK.fade,
    level: value["level"] !== false,
  };
}

export const HOME_SECTIONS = {
  moods: "Che musica ti va?",
  albums: "Album aggiunti",
  recent: "Ascoltati di recente",
  top: "I più ascoltati",
  playlists: "Le mie playlist",
  artists: "I tuoi artisti",
} as const;
export type HomeSectionId = keyof typeof HOME_SECTIONS;
export interface HomeItem {
  id: HomeSectionId;
  visible: boolean;
}

const HOME_ORDER = Object.keys(HOME_SECTIONS) as HomeSectionId[];
export const DEFAULT_HOME: HomeItem[] = HOME_ORDER.map((id) => ({ id, visible: true }));

/** Keeps the saved order, drops unknown sections and puts those added since where they belong. */
export function normalizeHome(value: unknown): HomeItem[] {
  if (!Array.isArray(value)) return DEFAULT_HOME;
  const items: HomeItem[] = [];
  for (const entry of value as unknown[]) {
    if (!isRecord(entry)) continue;
    const id = entry["id"];
    if (typeof id !== "string" || !(id in HOME_SECTIONS)) continue;
    if (items.some((item) => item.id === id)) continue;
    items.push({ id: id as HomeSectionId, visible: entry["visible"] !== false });
  }
  for (const [at, id] of HOME_ORDER.entries()) {
    if (!items.some((item) => item.id === id)) items.splice(at, 0, { id, visible: true });
  }
  return items;
}

export function moveHomeItem(items: readonly HomeItem[], index: number, delta: -1 | 1): HomeItem[] {
  const target = index + delta;
  const next = [...items];
  const item = next[index];
  const other = next[target];
  if (!item || !other) return next;
  next[index] = other;
  next[target] = item;
  return next;
}
