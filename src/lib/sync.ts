import type { PlayEvent, Playlist, PlayStat, SharedChanges, SharedStores, Track } from "@/lib/db";
import { normalizeDiscover, songKey, type Suggestion } from "@/lib/discover";
import { LOVED_ARTISTS, lovedKey, normalizeLoved } from "@/lib/loved-artists";
import { normalizePlaylistCovers, PLAYLIST_COVERS } from "@/lib/playlist-covers";
import { normalizeFolders, PLAYLIST_FOLDERS, type PlaylistFolder } from "@/lib/playlist-folders";
import { normalizeProfile, PROFILE, type Profile } from "@/lib/profile";
import { normalizeSmart, type SmartPlaylist } from "@/lib/smart";
import { mergeList, pick, same, weave } from "@/lib/sync-merge";
import { Songs, type SongRef } from "@/lib/sync-songs";

/**
 * What the devices of one account share. Files, pictures, corrections and sound stay where they
 * are; songs that only another device has are kept in here, so that nobody takes them out.
 */
export interface SharedPlaylist {
  id: string;
  name: string;
  created_at: number;
  songs: SongRef[];
}

/** A song of "Da avere". The ids below zero are given by each device, so they are left out. */
export type SharedWanted = Omit<Suggestion, "id" | "despite"> & {
  id?: number;
  despite?: Record<SongRef, number>;
};

export interface SharedPlays {
  /** Listens counted by each device: adding them up never counts one twice. */
  by: Record<string, number>;
  last: number;
  /** When, for the history. */
  at: number[];
}

export interface Shared {
  likes: SongRef[];
  playlists: { own: SharedPlaylist[]; smart: SmartPlaylist[]; folders: PlaylistFolder[] };
  artists: string[];
  wanted: SharedWanted[];
  plays: Record<SongRef, SharedPlays>;
  profile: Profile;
}
export type Part = keyof Shared;
export const PARTS: readonly Part[] = [
  "likes",
  "playlists",
  "artists",
  "wanted",
  "plays",
  "profile",
];

const nothing = (): Shared => ({
  likes: [],
  playlists: { own: [], smart: [], folders: [] },
  artists: [],
  wanted: [],
  plays: {},
  profile: { photo: "" },
});

/** Where the state of the exchange is kept, among the settings. */
export const ACCOUNT_SYNC = "account-sync";
/** The settings that go from one device to the other, or change with them. */
export const SHARED_SETTINGS = [
  "discover",
  "smart-playlists",
  PLAYLIST_FOLDERS,
  PLAYLIST_COVERS,
  LOVED_ARTISTS,
  PROFILE,
  ACCOUNT_SYNC,
] as const;

export interface SyncState {
  user: string;
  /** Name of this device, only to keep its listens apart. */
  device: string;
  /** What the account held the last time, part by part, and its version there. */
  base: Partial<Shared>;
  versions: Partial<Record<Part, number>>;
  seen: Record<SongRef, string>;
}

/** The state left by the last exchange, or a new one for an account never met here. */
export function readState(value: unknown, user: string): SyncState {
  const state = value as SyncState | undefined;
  if (state?.user === user) return state;
  return { user, device: crypto.randomUUID(), base: {}, versions: {}, seen: {} };
}

/** What came from the account: a part it has never held comes as null, with version 0. */
export type Incoming = Partial<Record<Part, { version: number; data: unknown }>>;

/** The most listens remembered with their time, as on each device. */
const HISTORY = 2000;

const wantedKey = (song: Pick<Suggestion, "artist" | "title">) => {
  const key = songKey(song.artist, song.title);
  // Names in other alphabets leave nothing to compare.
  return key.startsWith("|") || key.endsWith("|")
    ? `${song.artist}|${song.title}`.toLowerCase()
    : key;
};
const idKey = (item: { id: string }) => item.id;
const newestFirst = (a: { id: string; created_at: number }, b: typeof a) =>
  b.created_at - a.created_at || (a.id < b.id ? -1 : 1);
const itself = (item: string) => item;
const plainName = (name: string) => name.trim().toLowerCase();

/** What this device holds of a list of songs, with those it cannot know about left as they were. */
const withUnknown = (songs: Songs, here: SongRef[], base: readonly SongRef[]): SongRef[] => {
  const present = new Set(here);
  const keep = base.filter((ref) => present.has(ref) || !songs.counts(ref));
  return weave(here, keep);
};

const refsOf = (songs: Songs, ids: readonly string[]): SongRef[] => [
  ...new Set(ids.flatMap((id) => songs.refOf(id) ?? [])),
];

function sharePlaylists(
  stores: SharedStores,
  songs: Songs,
  base: Shared["playlists"],
): Shared["playlists"] {
  const before = new Map(base.own.map((p) => [p.id, p.songs]));
  return {
    own: [...stores.playlists].sort(newestFirst).map(({ id, name, created_at, trackIds }) => ({
      id,
      name,
      created_at,
      songs: withUnknown(songs, refsOf(songs, trackIds), before.get(id) ?? []),
    })),
    smart: normalizeSmart(stores.settings["smart-playlists"]),
    folders: normalizeFolders(stores.settings[PLAYLIST_FOLDERS]),
  };
}

/**
 * The first time, playlists and folders with the same name are the same thing, made twice: here
 * they take the id they have in the account. Gives the ids changed.
 */
function adoptNames(here: Shared["playlists"], there: Shared["playlists"]): Map<string, string> {
  const renamed = new Map<string, string>();
  const adopt = (mine: { id: string; name: string }[], theirs: { id: string; name: string }[]) => {
    const taken = new Set(mine.map(idKey));
    for (const item of mine) {
      if (theirs.some((t) => t.id === item.id)) continue;
      const twin = theirs.find(
        (t) => !taken.has(t.id) && plainName(t.name) === plainName(item.name),
      );
      if (!twin) continue;
      taken.add(twin.id);
      renamed.set(item.id, twin.id);
      item.id = twin.id;
    }
  };
  adopt(here.own, there.own);
  adopt(here.smart, there.smart);
  adopt(here.folders, there.folders);
  for (const folder of here.folders)
    folder.playlists = folder.playlists.map((id) => renamed.get(id) ?? id);
  return renamed;
}

function mergePlaylists(
  base: Shared["playlists"],
  here: Shared["playlists"],
  there: Shared["playlists"],
): Shared["playlists"] {
  return {
    own: mergeList(base.own, here.own, there.own, idKey, (old, mine, theirs) => ({
      id: mine.id,
      name: pick(old?.name, mine.name, theirs.name),
      created_at: Math.min(mine.created_at, theirs.created_at),
      songs: mergeList(old?.songs ?? [], mine.songs, theirs.songs, itself),
    })).sort(newestFirst),
    smart: mergeList(base.smart, here.smart, there.smart, idKey),
    // Read again as one list: a playlist is in one folder at most.
    folders: normalizeFolders(
      mergeList(base.folders, here.folders, there.folders, idKey, (old, mine, theirs) => ({
        id: mine.id,
        name: pick(old?.name, mine.name, theirs.name),
        playlists: mergeList(old?.playlists ?? [], mine.playlists, theirs.playlists, itself),
      })),
    ),
  };
}

function shareWanted(
  saved: readonly Suggestion[],
  songs: Songs,
  base: readonly SharedWanted[],
): SharedWanted[] {
  const before = new Map(base.map((song) => [wantedKey(song), song]));
  return saved.map(({ id, despite, ...song }) => {
    const known = Object.entries(before.get(wantedKey(song))?.despite ?? {}).filter(
      ([ref]) => !songs.counts(ref),
    );
    const versions = Object.fromEntries([
      ...known,
      ...Object.entries(despite ?? {}).flatMap(([track, seconds]) => {
        const ref = songs.refOf(track);
        return ref === null ? [] : [[ref, seconds] as const];
      }),
    ]);
    return {
      ...song,
      ...(id > 0 ? { id } : {}),
      ...(Object.keys(versions).length > 0 ? { despite: versions } : {}),
    };
  });
}

function mergeWanted(
  base: readonly SharedWanted[],
  here: readonly SharedWanted[],
  there: readonly SharedWanted[],
): SharedWanted[] {
  const known = (song: SharedWanted) =>
    Number(song.id !== undefined) +
    Number(song.looked === true) +
    Number(song.placed === true) +
    Number(song.original === true);
  const merged = mergeList(base, here, there, wantedKey, (old, mine, theirs) => {
    if (same(mine, old)) return theirs;
    if (same(theirs, old)) return mine;
    // Both looked it up: the one that found more.
    return known(theirs) > known(mine) ? theirs : mine;
  });
  const ids = new Set<number>();
  return merged.filter(({ id }) => id === undefined || (!ids.has(id) && ids.add(id) !== undefined));
}

/** The list as this device keeps it. */
function placeWanted(
  merged: readonly SharedWanted[],
  saved: readonly Suggestion[],
  songs: Songs,
): Suggestion[] {
  const mine = new Map(saved.filter((s) => s.id < 0).map((s) => [wantedKey(s), s.id]));
  let free = Math.min(0, ...saved.map((s) => s.id));
  return merged.map(({ id, despite, ...song }) => {
    const versions = Object.entries(despite ?? {}).flatMap(([ref, seconds]) => {
      const track = songs.idOf(ref);
      return track === undefined ? [] : [[track, seconds] as const];
    });
    return {
      ...song,
      id: id ?? mine.get(wantedKey(song)) ?? --free,
      ...(versions.length > 0 ? { despite: Object.fromEntries(versions) } : {}),
    };
  });
}

const others = (plays: SharedPlays | undefined, device: string) =>
  Object.entries(plays?.by ?? {}).reduce((sum, [by, n]) => (by === device ? sum : sum + n), 0);

function mergePlays(
  stores: SharedStores,
  songs: Songs,
  device: string,
  base: Shared["plays"] | undefined,
  there: Shared["plays"],
): Shared["plays"] {
  const here = new Map<SongRef, { count: number; last: number; at: Set<number> }>();
  const entry = (id: string) => {
    const ref = songs.refOf(id);
    if (ref === null) return null;
    const found = here.get(ref) ?? { count: 0, last: 0, at: new Set<number>() };
    here.set(ref, found);
    return found;
  };
  for (const { id, count, last_played } of stores.plays) {
    const found = entry(id);
    if (found) Object.assign(found, { count, last: last_played });
  }
  for (const { track_id, at } of stores.history) entry(track_id)?.at.add(at);

  // The very same listens on both sides, the first time: this device was filled from a backup of
  // the other, and its numbers already hold those.
  const copied =
    base === undefined &&
    [...here].some(([ref, { at }]) => (there[ref]?.at ?? []).some((time) => at.has(time)));

  const merged: Shared["plays"] = {};
  for (const ref of new Set([...Object.keys(there), ...here.keys()])) {
    const mine = here.get(ref);
    const theirs = there[ref];
    const old = base?.[ref];
    const count = mine?.count ?? 0;
    const own =
      old && !songs.counts(ref)
        ? // Back after a while, or on a new track: it starts counting again from here.
          (old.by[device] ?? 0) + count
        : Math.max(0, count - others(copied ? theirs : old, device));
    const by = { ...theirs?.by };
    if (own > 0) by[device] = own;
    else delete by[device];
    merged[ref] = {
      by,
      last: Math.max(mine?.last ?? 0, theirs?.last ?? 0),
      at: [...new Set([...(theirs?.at ?? []), ...(mine?.at ?? [])])].sort((a, b) => a - b),
    };
  }

  const times = Object.values(merged).flatMap(({ at }) => at);
  if (times.length > HISTORY) {
    const oldest = times.sort((a, b) => b - a)[HISTORY - 1]!;
    for (const plays of Object.values(merged)) plays.at = plays.at.filter((at) => at >= oldest);
  }
  for (const [ref, plays] of Object.entries(merged))
    if (plays.at.length === 0 && Object.keys(plays.by).length === 0) delete merged[ref];
  return merged;
}

/** Every song named in what is shared. */
function* namedIn(shared: Partial<Shared>): Generator<SongRef> {
  yield* shared.likes ?? [];
  for (const { songs } of shared.playlists?.own ?? []) yield* songs;
  for (const { despite } of shared.wanted ?? []) yield* Object.keys(despite ?? {});
  yield* Object.keys(shared.plays ?? {});
}

export interface Exchange {
  /** What to write on this device, the state included; empty when all is as it was. */
  changes: SharedChanges;
  state: SyncState;
  /** The parts the account has to receive. */
  outgoing: Partial<Shared>;
}

/**
 * Brings this device in step with the account and says what the account is missing. Touches
 * nothing by itself: whoever calls it reads the stores and writes the changes in one go, so what
 * the listener does in the meantime is never lost.
 */
export function exchange(stores: SharedStores, before: SyncState, incoming: Incoming): Exchange {
  const empty = nothing();
  const there: Shared = { ...empty, ...before.base };
  const versions = { ...before.versions };
  for (const part of PARTS) {
    const news = incoming[part];
    if (!news) continue;
    Object.assign(there, { [part]: news.data ?? empty[part] });
    versions[part] = news.version;
  }
  const base: Shared = { ...empty, ...before.base };
  const songs = new Songs(stores.tracks, before.seen, [...namedIn(base), ...namedIn(there)]);

  const liked = refsOf(
    songs,
    stores.tracks.filter((t) => t.liked).map((t) => t.id),
  );
  const discover = normalizeDiscover(stores.settings["discover"]);
  const loved = normalizeLoved(stores.settings[LOVED_ARTISTS]);
  const playlists = sharePlaylists(stores, songs, base.playlists);
  const mine = normalizeProfile(stores.settings[PROFILE]);
  // Just entered: the picture here, if any, is of whoever was in before.
  const entering = Object.keys(before.versions).length === 0;
  const renamed =
    before.base.playlists === undefined
      ? adoptNames(playlists, there.playlists)
      : new Map<string, string>();
  const merged: Shared = {
    // Each device has its own order for the tracks: without one of their own they would keep
    // correcting each other.
    likes: mergeList(base.likes, withUnknown(songs, liked, base.likes), there.likes, itself).sort(),
    playlists: mergePlaylists(base.playlists, playlists, there.playlists),
    artists: mergeList(base.artists, loved, there.artists, lovedKey),
    wanted: mergeWanted(base.wanted, shareWanted(discover.saved, songs, base.wanted), there.wanted),
    plays: mergePlays(stores, songs, before.device, before.base.plays, there.plays),
    profile: entering ? there.profile : pick(base.profile, mine, there.profile),
  };

  /* what changes on this device */
  const likes = new Set(merged.likes);
  const tracks: Track[] = stores.tracks.flatMap((track) => {
    const ref = songs.nameOf(track.id);
    const now = ref !== undefined && likes.has(ref);
    return now === track.liked ? [] : [{ ...track, liked: now }];
  });

  const old = new Map(stores.playlists.map((p) => [p.id, p]));
  const next = merged.playlists.own.map(({ songs: refs, ...rest }): Playlist => ({
    ...rest,
    trackIds: refs.flatMap((ref) => songs.idOf(ref) ?? []),
  }));
  const kept = new Set(next.map((p) => p.id));

  const counts = new Map(stores.plays.map((p) => [p.id, p]));
  const plays: PlayStat[] = [];
  const history: PlayEvent[] = [];
  for (const [ref, { by, last, at }] of Object.entries(merged.plays)) {
    const id = songs.idOf(ref);
    if (id === undefined) continue;
    history.push(...at.map((time) => ({ track_id: id, at: time })));
    const count = Object.values(by).reduce((sum, n) => sum + n, 0);
    const now: PlayStat = { id, count, last_played: last };
    if (count > 0 && !same(now, counts.get(id))) plays.push(now);
  }
  const heard = new Set(stores.history.map((e) => `${e.track_id}:${e.at}`));
  const missed = history.some((e) => !heard.has(`${e.track_id}:${e.at}`));

  const settings: Record<string, unknown> = {};
  const saved = placeWanted(merged.wanted, discover.saved, songs);
  if (!same(saved, discover.saved)) settings["discover"] = { ...discover, saved };
  if (!same(merged.artists, loved)) settings[LOVED_ARTISTS] = merged.artists;
  if (!same(merged.playlists.smart, normalizeSmart(stores.settings["smart-playlists"])))
    settings["smart-playlists"] = merged.playlists.smart;
  if (!same(merged.playlists.folders, normalizeFolders(stores.settings[PLAYLIST_FOLDERS])))
    settings[PLAYLIST_FOLDERS] = merged.playlists.folders;
  if (!same(merged.profile, mine)) settings[PROFILE] = merged.profile;
  const covers = normalizePlaylistCovers(stores.settings[PLAYLIST_COVERS]);
  if (Object.keys(covers).some((id) => renamed.has(id)))
    settings[PLAYLIST_COVERS] = Object.fromEntries(
      Object.entries(covers).map(([id, cover]) => [renamed.get(id) ?? id, cover]),
    );

  // From now on the two devices agree on what the account held.
  const state: SyncState = { ...before, base: there, versions, seen: songs.seen() };
  if (!same(state, before)) settings[ACCOUNT_SYNC] = state;

  return {
    state,
    changes: {
      tracks,
      playlists: next.filter((p) => !same(p, old.get(p.id))),
      gonePlaylists: [...old.keys()].filter((id) => !kept.has(id)),
      plays,
      history: missed ? history.sort((a, b) => a.at - b.at) : null,
      settings,
    },
    outgoing: Object.fromEntries(
      PARTS.filter((part) => versions[part] === undefined || !same(merged[part], there[part])).map(
        (part) => [part, merged[part]],
      ),
    ),
  };
}
