/**
 * Putting together what two devices did, knowing what they last agreed on ("base"): what only one
 * of them has is new when the base lacks it, and was taken out by the other when the base has it.
 */

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

/** Same content; the order of the keys and those left undefined do not matter. */
export function same(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (!isObject(a) || !isObject(b) || Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a) && Array.isArray(b) && a.length !== b.length) return false;
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].every((key) => same(a[key], b[key]));
}

/** The value changed since the base; when both did, the one of this device. */
export const pick = <T>(base: T | undefined, here: T, there: T): T =>
  same(here, base) ? there : here;

/** Adds to a list what only the other one has, each after the item it follows there. */
export function weave(list: readonly string[], other: readonly string[]): string[] {
  const known = new Set(list);
  const first: string[] = [];
  const after = new Map<string, string[]>();
  let previous: string | null = null;
  for (const key of other) {
    if (known.has(key)) {
      previous = key;
      continue;
    }
    known.add(key);
    if (previous === null) first.push(key);
    else after.set(previous, [...(after.get(previous) ?? []), key]);
  }
  return [...first, ...list.flatMap((key) => [key, ...(after.get(key) ?? [])])];
}

/**
 * Merges two lists of things told apart by a key. A change made on one device is worth more than
 * the removal made on the other, so nothing just worked on disappears.
 */
export function mergeList<T>(
  base: readonly T[],
  here: readonly T[],
  there: readonly T[],
  keyOf: (item: T) => string,
  both: (base: T | undefined, here: T, there: T) => T = pick,
): T[] {
  const index = (list: readonly T[]) => new Map(list.map((item) => [keyOf(item), item]));
  const [b, h, t] = [index(base), index(here), index(there)];
  const merged = (key: string): T[] => {
    const [old, mine, theirs] = [b.get(key), h.get(key), t.get(key)];
    if (mine !== undefined && theirs !== undefined) return [both(old, mine, theirs)];
    const only = mine ?? theirs;
    return only === undefined || (old !== undefined && same(only, old)) ? [] : [only];
  };
  // The order is that of who moved something.
  const moved = !same([...h.keys()], [...b.keys()]);
  const [lead, rest] = moved ? [h, t] : [t, h];
  return weave([...lead.keys()], [...rest.keys()]).flatMap(merged);
}
