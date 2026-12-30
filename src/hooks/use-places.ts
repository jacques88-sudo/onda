import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";

import { useOnline } from "@/hooks/use-library";
import { patchTracks } from "@/lib/db";
import type { Track } from "@/lib/music";
import { findPlaces, isListed } from "@/lib/track-numbers";

/** Albums being looked for, so that opening one twice asks once. */
const asking = new Set<string>();

/** Looks for the numbers of the songs on their record, the first time an album is opened. */
export function usePlaces(tracks: readonly Track[] | undefined): void {
  const queryClient = useQueryClient();
  const online = useOnline();
  useEffect(() => {
    if (!online || !tracks?.some((t) => t.album.trim() && !isListed(t))) return;
    const key = tracks.map((t) => t.id).join();
    if (asking.has(key)) return;
    asking.add(key);
    void findPlaces(tracks)
      .then(async (places) => {
        for (const [id, listed] of places) await patchTracks([id], { listed });
        await queryClient.invalidateQueries({ queryKey: ["tracks"] });
      })
      // The catalogue does not answer: asked again the next time the album is opened.
      .catch(() => undefined)
      .finally(() => asking.delete(key));
  }, [tracks, online, queryClient]);
}
