import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";

import { usePlayer } from "@/components/player/PlayerProvider";
import { clockPicture, coverName, widgetSongs } from "@/hooks/use-clock-widget";
import { useTracks } from "@/hooks/use-library";
import { useSteady } from "@/hooks/use-steady";
import { clockSongs } from "@/lib/clock";
import {
  hasDeskClock,
  leaveDeskClock,
  obeyDeskClock,
  onDeskClock,
  tellDeskClock,
  type DeskNews,
} from "@/lib/desk-clock";
import { artistOf } from "@/lib/music";

/** The clock goes back to the hour by itself if this stops, as when the browser is closed. */
const BEAT = 30_000;
/** A song left in the middle stays on the clock this long. */
const PAUSED = 10 * 60_000;

/** Kept running by the frame of the app: the clock on the desktop follows the music. */
export function useDeskClock(): void {
  const joined = useSyncExternalStore(onDeskClock, hasDeskClock);
  const { tracks, isLoading } = useTracks();
  const songs = useMemo(
    () => (joined && !isLoading ? JSON.stringify(widgetSongs(clockSongs(tracks))) : ""),
    [joined, tracks, isLoading],
  );
  const player = usePlayer();
  const { current, playing } = player;
  const steady = useSteady(playing);
  /** Nothing to go on with: stopped, or left in the middle long ago. */
  const [over, setOver] = useState(true);
  useEffect(() => {
    if (steady) {
      setOver(false);
      return;
    }
    const timer = setTimeout(() => setOver(true), PAUSED);
    return () => clearTimeout(timer);
  }, [steady]);
  const heard =
    current && (steady || !over)
      ? JSON.stringify({
          title: current.title,
          artist: artistOf(current),
          cover: coverName(current),
          paused: !steady,
        })
      : "";
  /** The songs that the clock has already: it may have been closed when they changed. */
  const given = useRef("");

  useEffect(() => {
    if (!songs) return;
    const tell = () => {
      const news: DeskNews = { heard: heard ? (JSON.parse(heard) as DeskNews["heard"]) : null };
      if (given.current !== songs) news.songs = JSON.parse(songs) as DeskNews["songs"] & object;
      tellDeskClock(news, clockPicture).then(
        () => (given.current = songs),
        () => (given.current = ""),
      );
    };
    // While the folder is read the library changes many times.
    const first = setTimeout(tell, given.current === songs ? 0 : 1000);
    const beat = heard ? setInterval(tell, BEAT) : undefined;
    return () => {
      clearTimeout(first);
      clearInterval(beat);
    };
  }, [songs, heard]);

  const latest = useRef(player);
  latest.current = player;
  const ready = joined && current !== null;
  useEffect(() => {
    if (!ready) return;
    const gone = new AbortController();
    void obeyDeskClock((order) => {
      const { playing, toggle, stop, next, prev } = latest.current;
      if (order === "next") next();
      else if (order === "previous") prev();
      else if (order === "stop") {
        stop();
        setOver(true);
      } else if (playing !== (order === "play")) toggle();
    }, gone.signal);
    return () => gone.abort();
  }, [ready]);

  useEffect(() => {
    if (!joined) return;
    addEventListener("pagehide", leaveDeskClock);
    return () => removeEventListener("pagehide", leaveDeskClock);
  }, [joined]);
}
