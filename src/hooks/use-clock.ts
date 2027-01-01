import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { usePlayer } from "@/components/player/PlayerProvider";
import { usePlayback } from "@/hooks/use-settings";
import { CLIP, leadOf, songDue, type ClockSettings, type ClockSong } from "@/lib/clock";
import { FileMissingError, FolderLockedError, getTrackFile } from "@/lib/folder";
import { heardOf } from "@/lib/hear";
import { volumeFor } from "@/lib/loudness";
import { keepAwake, playableUrl } from "@/lib/native";

export interface Clip {
  song: ClockSong;
  /** Chosen by hand, at another time of the day. */
  tried: boolean;
  /** When it began, as in Date.now(). */
  began: number;
}

/** Loud for most of it, coming in and going out softly. */
const fadeAt = (second: number) => Math.max(0, Math.min(1, second / 1.5, (CLIP - second) / 2.5));

/**
 * The short pieces of the clock. They have a player of their own, so the queue and the song the
 * listener was at stay as they are.
 */
export function useClock(songs: readonly ClockSong[], { on, quiet }: ClockSettings) {
  const player = usePlayer();
  const [{ level }] = usePlayback();
  const [clip, setClip] = useState<Clip | null>(null);
  const stopSound = useRef<() => void>(() => undefined);
  /** Whether the music was paused for a song tried by hand, and goes on after it. */
  const paused = useRef(false);
  const struck = useRef(0);
  const live = useRef({ player, songs, on, quiet, clip, level });
  live.current = { player, songs, on, quiet, clip, level };

  const stop = useCallback(() => {
    stopSound.current();
    stopSound.current = () => undefined;
    setClip(null);
    if (!paused.current) return;
    paused.current = false;
    if (!live.current.player.playing) live.current.player.toggle();
  }, []);

  const start = useCallback(
    (song: ClockSong, tried: boolean) => {
      stopSound.current();
      if (tried && live.current.player.playing) {
        paused.current = true;
        live.current.player.toggle();
      }
      const began = Date.now();
      setClip({ song, tried, began });
      const audio = new Audio();
      const loud = live.current.level ? volumeFor(heardOf(song.track).loud) : 1;
      let url = "";
      let over = false;
      const turn = setInterval(() => {
        audio.volume = loud * fadeAt((Date.now() - began) / 1000);
      }, 50);
      const end = setTimeout(stop, CLIP * 1000);
      stopSound.current = () => {
        over = true;
        clearInterval(turn);
        clearTimeout(end);
        audio.pause();
        audio.removeAttribute("src");
        if (url) URL.revokeObjectURL(url);
      };
      void (async () => {
        try {
          const file = await getTrackFile(song.track, tried);
          if (over) return;
          url = playableUrl(file);
          audio.volume = 0;
          audio.src = url;
          // What opening the file took is made up for, or the words would come late.
          audio.currentTime = song.at - leadOf(song) + (Date.now() - began) / 1000;
          await audio.play();
        } catch (error) {
          if (over) return;
          stop();
          toast.error(reason(error, song));
        }
      })();
    },
    [stop],
  );

  useEffect(() => {
    const timer = setInterval(() => {
      const now = live.current;
      // Music the listener chose is never interrupted.
      if (!now.on || now.clip || now.player.playing) return;
      const due = songDue(now.songs, new Date(), now.quiet);
      if (!due || due.strikes === struck.current) return;
      struck.current = due.strikes;
      start(due.song, false);
    }, 200);
    return () => clearInterval(timer);
  }, [start]);

  // Play pressed on the keyboard, or on the phone: the piece gives way.
  useEffect(() => {
    if (!player.playing || !live.current.clip) return;
    paused.current = false;
    stop();
  }, [player.playing, stop]);

  useEffect(() => stop, [stop]);

  return { clip, start, stop };
}

function reason(error: unknown, song: ClockSong): string {
  if (error instanceof FolderLockedError)
    return "Per far suonare l'orologio devo poter leggere la cartella della musica.";
  if (error instanceof FileMissingError)
    return `Il file di “${song.track.title}” non è più nella cartella.`;
  if (error instanceof DOMException && error.name === "NotAllowedError")
    return "Il browser ha fermato il suono: spegni e riaccendi l'orologio.";
  return `Non riesco a riprodurre “${song.track.title}”.`;
}

/** Keeps the screen awake: with the screen off the page sleeps, and so does the clock. */
export function useAwake(on: boolean): void {
  useEffect(() => {
    if (!on) return;
    if (keepAwake) {
      keepAwake(true);
      return () => keepAwake?.(false);
    }
    if (!("wakeLock" in navigator)) return;
    let lock: WakeLockSentinel | undefined;
    let live = true;
    const ask = () => {
      if (document.visibilityState !== "visible") return;
      navigator.wakeLock.request("screen").then(
        (given) => {
          if (live) lock = given;
          else void given.release();
        },
        () => undefined,
      );
    };
    ask();
    document.addEventListener("visibilitychange", ask);
    return () => {
      live = false;
      document.removeEventListener("visibilitychange", ask);
      void lock?.release();
    };
  }, [on]);
}
