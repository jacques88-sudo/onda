import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";

import { isApple } from "@/lib/apple";
import { FolderLockedError } from "@/lib/folder";
import { hear, isHeard } from "@/lib/hear";
import type { Track } from "@/lib/music";

/** Between one song and the next, so the phone stays free for whoever is using it. */
const REST = 250;
const NOTHING = 3000;
const LOCKED = 60_000;
/** Every so many songs the pages hear of what was found. */
const TELL = 40;

/**
 * Listens to the whole library, one song at a time, while Onda is on the screen. The songs
 * about to be played come first, and are listened to also with the screen off.
 */
export function useHearing(tracks: readonly Track[], soon: () => (Track | undefined)[]): void {
  const queryClient = useQueryClient();
  const latest = useRef({ tracks, soon });
  latest.current = { tracks, soon };

  useEffect(() => {
    let live = true;
    let untold = 0;
    let timer: ReturnType<typeof setTimeout>;
    /** Files that cannot be read are not tried again until Onda is reopened. */
    const failed = new Set<string>();
    // An iPhone closes a page that opens whole songs: only MP3s can be read in pieces.
    const light = (track: Track) => !isApple() || /mpeg|mp3/i.test(track.mime_type);
    const tell = async () => {
      if (untold === 0) return;
      untold = 0;
      await queryClient.invalidateQueries({ queryKey: ["tracks"] });
    };
    const step = async (): Promise<number> => {
      const wanted = (track: Track | undefined): track is Track =>
        track !== undefined && !failed.has(track.id) && !isHeard(track) && light(track);
      const { tracks: all, soon: first } = latest.current;
      const track =
        first().find(wanted) ??
        (document.visibilityState === "visible" ? all.find(wanted) : undefined);
      if (!track) {
        await tell();
        return NOTHING;
      }
      try {
        await hear(track);
        untold++;
      } catch (error) {
        if (error instanceof FolderLockedError) return LOCKED;
        failed.add(track.id);
      }
      if (untold >= TELL) await tell();
      return REST;
    };
    const go = () => {
      void step()
        .catch(() => NOTHING)
        .then((pause) => {
          if (live) timer = setTimeout(go, pause);
        });
    };
    // The first moments are for the page itself.
    timer = setTimeout(go, 4000);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [queryClient]);
}
