import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react";

import { getSetting, setSetting, timesWritten } from "@/lib/db";
import { LOOK, normalizeLook, wearLook, type Look } from "@/lib/look";
import type { Track } from "@/lib/music";
import { LOVED_ARTISTS, normalizeLoved, toggleLoved } from "@/lib/loved-artists";
import { normalizeOutputs, outputNow, SOUND_OUTPUTS, watchOutput, type Output } from "@/lib/output";
import { normalizeDiscover, type DiscoverState } from "@/lib/discover";
import {
  normalizePlaylistCovers,
  PLAYLIST_COVERS,
  type PlaylistCovers,
} from "@/lib/playlist-covers";
import { normalizeFolders, PLAYLIST_FOLDERS, type PlaylistFolder } from "@/lib/playlist-folders";
import { isNative } from "@/lib/native";
import { normalizeSmart, readyToGive, type SmartPlaylist } from "@/lib/smart";
import { normalizeReleases, type ReleasesState } from "@/lib/releases";
import {
  normalizeHome,
  normalizePlayback,
  normalizeSound,
  type HomeItem,
  type PlaybackSettings,
  type SoundSettings,
} from "@/lib/settings";

/** One saved choice, read from the device; null until the listener sets it. */
export function useSetting(key: string): [unknown, (value: unknown) => Promise<void>, boolean] {
  const queryClient = useQueryClient();
  const { data } = useQuery({
    queryKey: ["settings", key],
    queryFn: async () => {
      // A choice saved during the reading would be hidden by what was there before it.
      for (;;) {
        const writes = timesWritten(key);
        const value = (await getSetting(key)) ?? null;
        if (timesWritten(key) === writes) return value;
      }
    },
    staleTime: Infinity,
    gcTime: Infinity,
    networkMode: "always",
  });
  const save = useCallback(
    async (value: unknown) => {
      queryClient.setQueryData(["settings", key], value);
      await setSetting(key, value);
    },
    [queryClient, key],
  );
  return [data ?? null, save, data !== undefined];
}

/**
 * The sound for the device that is playing now, where Onda knows it: each one keeps its own,
 * and starts from the one chosen before there were any.
 */
export function useSound(): [
  SoundSettings,
  (value: SoundSettings) => Promise<void>,
  Output | null,
] {
  const output = useSyncExternalStore(watchOutput, outputNow, () => null);
  const [raw, save] = useSetting("sound");
  const [all, saveAll] = useSetting(SOUND_OUTPUTS);
  const outputs = useMemo(() => normalizeOutputs(all), [all]);
  const own = output ? outputs[output.id]?.sound : undefined;
  const sound = useMemo(() => own ?? normalizeSound(raw), [own, raw]);
  const change = useCallback(
    (value: SoundSettings) =>
      output
        ? saveAll({ ...outputs, [output.id]: { name: output.name, sound: value } })
        : save(value),
    [output, outputs, save, saveAll],
  );
  return [sound, change, output];
}

/** The list of the week; the last value is false until it has been read from the device. */
export function useDiscover(): [DiscoverState, (value: DiscoverState) => Promise<void>, boolean] {
  const [raw, save, ready] = useSetting("discover");
  return [useMemo(() => normalizeDiscover(raw), [raw]), save, ready];
}

export function useHomeLayout(): [HomeItem[], (value: HomeItem[]) => Promise<void>] {
  const [raw, save] = useSetting("home");
  return [useMemo(() => normalizeHome(raw), [raw]), save];
}

export function usePlayback(): [PlaybackSettings, (value: PlaybackSettings) => Promise<void>] {
  const [raw, save] = useSetting("playback");
  return [useMemo(() => normalizePlayback(raw), [raw]), save];
}

/** The colours of Onda and the drawing of its home. */
export function useLook(): [Look, (value: Look) => Promise<void>, boolean] {
  const [raw, save, ready] = useSetting(LOOK);
  return [useMemo(() => normalizeLook(raw), [raw]), save, ready];
}

/** Dresses the page with the look that was chosen, also when it comes from a backup. */
export function useWornLook(): void {
  const [look, , ready] = useLook();
  useEffect(() => {
    if (ready) wearLook(look);
  }, [look, ready]);
}

/** Whether the words missing from a file are looked for in the online archive. */
export function useOnlineLyrics(): [boolean, (value: boolean) => Promise<void>] {
  const [raw, save] = useSetting("online-lyrics");
  return [raw !== false, save];
}

/** Records lately out by the artists of the library, with what has been looked at so far. */
export function useReleases(): [ReleasesState, (value: ReleasesState) => Promise<void>, boolean] {
  const [raw, save, ready] = useSetting("releases");
  return [useMemo(() => normalizeReleases(raw), [raw]), save, ready];
}

/** Artists with a heart, and what puts or takes one. */
export function useLovedArtists(): [string[], (name: string) => void, boolean] {
  const queryClient = useQueryClient();
  const [raw, save, ready] = useSetting(LOVED_ARTISTS);
  const toggle = useCallback(
    (name: string) => {
      // Read again, so that two quick touches both count.
      const now = queryClient.getQueryData(["settings", LOVED_ARTISTS]);
      void save(toggleLoved(normalizeLoved(now), name));
    },
    [queryClient, save],
  );
  return [useMemo(() => normalizeLoved(raw), [raw]), toggle, ready];
}

/** Pictures the listener chose for the playlists. */
export function usePlaylistCovers(): PlaylistCovers {
  const [raw] = useSetting(PLAYLIST_COVERS);
  return useMemo(() => normalizePlaylistCovers(raw), [raw]);
}

/** Playlists made of rules. */
export function useSmartPlaylists(): [
  SmartPlaylist[],
  (value: SmartPlaylist[]) => Promise<void>,
  boolean,
] {
  const [raw, save, ready] = useSetting("smart-playlists");
  return [useMemo(() => normalizeSmart(raw), [raw]), save, ready];
}

/** Folders with playlists inside. */
export function usePlaylistFolders(): [
  PlaylistFolder[],
  (value: PlaylistFolder[]) => Promise<void>,
  boolean,
] {
  const [raw, save, ready] = useSetting(PLAYLIST_FOLDERS);
  return [useMemo(() => normalizeFolders(raw), [raw]), save, ready];
}

/**
 * Adds each ready-made playlist once: whoever deletes one does not find it again. They were asked
 * for by the owner of the Android app: other listeners start with none.
 */
export function useReadyPlaylists(tracks: Track[]): void {
  const [playlists, save, ready] = useSmartPlaylists();
  const [raw, setGiven, known] = useSetting("ready-playlists");
  useEffect(() => {
    if (!isNative || !ready || !known) return;
    const given: unknown[] = Array.isArray(raw) ? raw : [];
    const next = readyToGive(playlists, given, tracks);
    if (next.length === 0) return;
    void save([...next, ...playlists]).then(() => setGiven([...given, ...next.map((p) => p.id)]));
  }, [ready, known, raw, playlists, tracks, save, setGiven]);
}
