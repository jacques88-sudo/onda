import { currentOutput } from "@/lib/native";
import { normalizeSound, type SoundSettings } from "@/lib/settings";

/** Where the sound comes out: the car, a loudspeaker, headphones. Only the Android app knows. */
export const SOUND_OUTPUTS = "sound-outputs";

export type OutputKind = "speaker" | "bluetooth" | "wired";
export interface Output {
  /** The same every time this device is connected. */
  id: string;
  kind: OutputKind;
  name: string;
}

export function readOutput(text: string): Output | null {
  try {
    const { kind, name } = JSON.parse(text) as Record<string, unknown>;
    if (kind === "bluetooth" && typeof name === "string" && name)
      return { id: `bluetooth:${name}`, kind, name };
    if (kind === "wired") return { id: kind, kind, name: "Cuffie o cavo" };
    if (kind === "speaker") return { id: kind, kind, name: "Altoparlante del telefono" };
  } catch {
    // An app that does not tell.
  }
  return null;
}

let current: Output | null | undefined;
const listeners = new Set<() => void>();

function look() {
  const next = readOutput(currentOutput());
  if (next?.id === current?.id) return;
  current = next;
  listeners.forEach((listener) => listener());
}

/** Two devices may be connected together, and the choice between them goes unannounced. */
const ON = ["onda:output", "onda:seen", "focus", "visibilitychange"];

export function watchOutput(listener: () => void): () => void {
  if (listeners.size === 0) ON.forEach((name) => window.addEventListener(name, look));
  listeners.add(listener);
  look();
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) ON.forEach((name) => window.removeEventListener(name, look));
  };
}

export function outputNow(): Output | null {
  if (current === undefined) current = readOutput(currentOutput());
  return current;
}

export type OutputSounds = Record<string, { name: string; sound: SoundSettings }>;

export function normalizeOutputs(value: unknown): OutputSounds {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return {};
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).flatMap(([id, one]) => {
      if (typeof one !== "object" || one === null) return [];
      const { name, sound } = one as Record<string, unknown>;
      return typeof name === "string" ? [[id, { name, sound: normalizeSound(sound) }]] : [];
    }),
  );
}
