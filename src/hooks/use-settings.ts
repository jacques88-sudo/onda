import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useMemo } from "react";

import { getSetting, setSetting } from "@/lib/db";
import { normalizeDiscover, type DiscoverState } from "@/lib/discover";
import { normalizeSmart, type SmartPlaylist } from "@/lib/smart";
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
    queryFn: async () => (await getSetting(key)) ?? null,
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

export function useSound(): [SoundSettings, (value: SoundSettings) => Promise<void>] {
  const [raw, save] = useSetting("sound");
  return [useMemo(() => normalizeSound(raw), [raw]), save];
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

/** Playlists made of rules. */
export function useSmartPlaylists(): [
  SmartPlaylist[],
  (value: SmartPlaylist[]) => Promise<void>,
  boolean,
] {
  const [raw, save, ready] = useSetting("smart-playlists");
  return [useMemo(() => normalizeSmart(raw), [raw]), save, ready];
}
