import type { PlayEvent } from "@/lib/db";
import { albumIdOf, albumOf, artistOf, type PlayStat, type Track } from "@/lib/music";

export interface Ranked {
  id: string;
  name: string;
  /** Artist of an album; empty for artists. */
  detail: string;
  coverId: string | null;
  plays: number;
  seconds: number;
}

export interface LibraryStats {
  plays: number;
  /** Listening time: each listen counted as the whole track. */
  seconds: number;
  played: number;
  artists: Ranked[];
  albums: Ranked[];
  tracks: { track: Track; plays: number }[];
}

function rank(
  entries: { track: Track; plays: number }[],
  idOf: (t: Track) => string,
  nameOf: (t: Track) => string,
  detailOf: (t: Track) => string,
): Ranked[] {
  const groups = new Map<string, Ranked>();
  for (const { track, plays } of entries) {
    const id = idOf(track);
    const group = groups.get(id) ?? {
      id,
      name: nameOf(track),
      detail: detailOf(track),
      coverId: null,
      plays: 0,
      seconds: 0,
    };
    if (group.detail !== detailOf(track)) group.detail = "Artisti vari";
    group.coverId ??= track.cover_id;
    group.plays += plays;
    group.seconds += plays * track.duration_seconds;
    groups.set(id, group);
  }
  return [...groups.values()].sort(
    (a, b) => b.plays - a.plays || b.seconds - a.seconds || a.name.localeCompare(b.name, "it"),
  );
}

/** What the listener heard most, from the counts kept on the device. */
export function libraryStats(
  tracks: readonly Track[],
  plays: readonly PlayStat[],
  top = 10,
): LibraryStats {
  const byId = new Map(tracks.map((t) => [t.id, t]));
  const entries = plays.flatMap((p) => {
    const track = byId.get(p.id);
    return track && p.count > 0 ? [{ track, plays: p.count }] : [];
  });
  return {
    plays: entries.reduce((sum, e) => sum + e.plays, 0),
    seconds: entries.reduce((sum, e) => sum + e.plays * e.track.duration_seconds, 0),
    played: entries.length,
    artists: rank(entries, artistOf, artistOf, () => "").slice(0, top),
    albums: rank(entries, albumIdOf, albumOf, artistOf).slice(0, top),
    tracks: [...entries].sort((a, b) => b.plays - a.plays).slice(0, top),
  };
}

export function listeningLabel(seconds: number): string {
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours} h ${minutes % 60} min`;
  return `${Math.floor(hours / 24)} giorni ${hours % 24} h`;
}

export interface HistoryDay {
  /** Local midnight of the day. */
  day: number;
  items: { track: Track; at: number }[];
}

/** The listening history grouped by day, newest first; listens of deleted tracks are left out. */
export function historyByDay(
  history: readonly PlayEvent[],
  tracks: readonly Track[],
): HistoryDay[] {
  const byId = new Map(tracks.map((t) => [t.id, t]));
  const days: HistoryDay[] = [];
  for (const event of [...history].sort((a, b) => b.at - a.at)) {
    const track = byId.get(event.track_id);
    if (!track) continue;
    const date = new Date(event.at);
    const day = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
    const last = days[days.length - 1];
    if (last && last.day === day) last.items.push({ track, at: event.at });
    else days.push({ day, items: [{ track, at: event.at }] });
  }
  return days;
}
