import { norm } from "@/lib/lookup";

/** Artists the listener put a heart on, by name: "Novità" follows only them. */
export const LOVED_ARTISTS = "loved-artists";

export function normalizeLoved(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const names = (value as unknown[]).filter((v): v is string => typeof v === "string" && !!v);
  return [...new Map(names.map((name) => [lovedKey(name), name])).values()];
}

/** Names in other alphabets leave nothing once simplified: they are kept as they are. */
export const lovedKey = (name: string) => norm(name) || name.trim().toLowerCase();

export const isLoved = (loved: readonly string[], name: string) =>
  loved.some((other) => lovedKey(other) === lovedKey(name));

export const toggleLoved = (loved: readonly string[], name: string): string[] =>
  isLoved(loved, name)
    ? loved.filter((other) => lovedKey(other) !== lovedKey(name))
    : [...loved, name.trim()];
