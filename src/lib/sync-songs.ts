import type { Track } from "@/lib/db";
import { songKey } from "@/lib/discover";
import type { TrackIdentity } from "@/lib/music";

/**
 * Each device gives its tracks ids of its own and keeps the files where it likes. Between devices
 * a song is called by what it is: this text, written once by the first device that names it.
 */
export type SongRef = string;

const refOf = (t: TrackIdentity, twin: number): SongRef =>
  JSON.stringify([
    t.title,
    t.artist,
    t.album,
    Math.round(t.duration_seconds * 10) / 10,
    t.size_bytes,
    ...(twin > 0 ? [twin] : []),
  ]);

function readRef(ref: SongRef): TrackIdentity | null {
  try {
    const [title, artist, album, duration_seconds, size_bytes] = JSON.parse(ref) as unknown[];
    if (typeof title !== "string" || typeof artist !== "string" || typeof album !== "string")
      return null;
    if (typeof duration_seconds !== "number" || typeof size_bytes !== "number") return null;
    return { title, artist, album, duration_seconds, size_bytes };
  } catch {
    return null;
  }
}

const plain = (text: string) => text.trim().toLowerCase().replace(/\s+/g, " ");

/**
 * How a song is looked for, the surest way first for all of them; `within` is how many seconds
 * two readings of the same recording may differ.
 */
const WAYS: readonly { keyOf: (song: TrackIdentity) => string | null; within: number }[] = [
  // The same names.
  { keyOf: (t) => [t.title, t.artist, t.album].map(plain).join("|"), within: 2 },
  // The same file, before or after its names were corrected in Onda.
  { keyOf: (t) => (t.size_bytes > 0 ? String(t.size_bytes) : null), within: 1 },
  // Filed under another album, or written a little differently.
  {
    keyOf: (t) => {
      const key = songKey(t.artist, t.title);
      return key.startsWith("|") || key.endsWith("|") ? null : key;
    },
    within: 2,
  },
];

/**
 * Which track of this device each song is. A track is one song only, and stays that one (`seen`)
 * even if its information is corrected later.
 */
export class Songs {
  private readonly ids = new Map<SongRef, string>();
  private readonly refs = new Map<string, SongRef>();
  private readonly tracks: Map<string, Track>;
  /** Songs that were on this device already the last time, on the same track. */
  private readonly held = new Set<SongRef>();

  constructor(
    tracks: readonly Track[],
    seen: Readonly<Record<SongRef, string>>,
    known: Iterable<SongRef>,
  ) {
    this.tracks = new Map(tracks.map((t) => [t.id, t]));
    for (const [ref, id] of Object.entries(seen)) {
      if (!this.tracks.has(id) || this.refs.has(id)) continue;
      this.link(ref, id);
      this.held.add(ref);
    }
    let waiting = [...new Set(known)].flatMap((ref) => {
      const song = this.ids.has(ref) ? null : readRef(ref);
      return song ? [{ ref, song }] : [];
    });
    for (const { keyOf, within } of WAYS) {
      if (waiting.length === 0) return;
      const free = new Map<string, Track[]>();
      for (const track of tracks) {
        const key = this.refs.has(track.id) ? null : keyOf(track);
        if (key !== null) free.set(key, [...(free.get(key) ?? []), track]);
      }
      waiting = waiting.filter(({ ref, song }) => {
        const track = free
          .get(keyOf(song) ?? "")
          ?.find(
            (t) =>
              !this.refs.has(t.id) &&
              Math.abs(t.duration_seconds - song.duration_seconds) <= within,
          );
        if (track) this.link(ref, track.id);
        return !track;
      });
    }
  }

  private link(ref: SongRef, id: string) {
    this.ids.set(ref, id);
    this.refs.set(id, ref);
  }

  /** The track of this device, when there is one. */
  idOf(ref: SongRef): string | undefined {
    return this.ids.get(ref);
  }

  /** How a track is called between devices, if it ever was. */
  nameOf(id: string): SongRef | undefined {
    return this.refs.get(id);
  }

  /** The same, giving it a name when it has none; null when it is not in the library any more. */
  refOf(id: string): SongRef | null {
    const known = this.refs.get(id);
    if (known !== undefined) return known;
    const track = this.tracks.get(id);
    if (!track) return null;
    let twin = 0;
    while (this.ids.has(refOf(track, twin))) twin++;
    const ref = refOf(track, twin);
    this.link(ref, id);
    return ref;
  }

  /**
   * True when what this device says about a song counts. A song it does not have, or has only
   * just found, was never liked nor taken out here: its absence means nothing.
   */
  counts(ref: SongRef): boolean {
    return this.held.has(ref);
  }

  /** To be remembered for the next time. */
  seen(): Record<SongRef, string> {
    return Object.fromEntries(this.ids);
  }
}
