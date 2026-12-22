import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { useCoverUrl, useTracks } from "@/hooks/use-library";
import { usePlayback, useSound } from "@/hooks/use-settings";
import { applySound, resumeSound } from "@/lib/audio-graph";
import { getSetting, recordPlay, setSetting } from "@/lib/db";
import { FileMissingError, FolderLockedError, forgetFiles, getTrackFile } from "@/lib/folder";
import { artistOf, type Track } from "@/lib/music";
import {
  countsAsPlay,
  fadeVolume,
  moveInQueue,
  nextIndex,
  nextRepeatMode,
  prevIndex,
  shuffleKeepingFirst,
  type RepeatMode,
} from "@/lib/queue";

interface QueueState {
  /** Tracks in the order they play. */
  queue: Track[];
  /** The same tracks in their original order, restored when shuffle is turned off. */
  source: Track[];
  index: number;
  shuffle: boolean;
  repeat: RepeatMode;
  /** Bumped to restart the current track. */
  nonce: number;
}

export type SleepTimer = { kind: "time"; endsAt: number } | { kind: "track" };

interface SavedSession {
  queue: string[];
  source: string[];
  index: number;
  shuffle: boolean;
  repeat: RepeatMode;
}

const isIdList = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((id) => typeof id === "string");

function readSession(value: unknown): SavedSession | null {
  if (typeof value !== "object" || value === null) return null;
  const v = value as Record<string, unknown>;
  const queue = v["queue"];
  const source = v["source"];
  const index = v["index"];
  const repeat = v["repeat"];
  if (!isIdList(queue) || queue.length === 0 || typeof index !== "number") return null;
  return {
    queue,
    source: isIdList(source) ? source : queue,
    index,
    shuffle: v["shuffle"] === true,
    repeat: repeat === "all" || repeat === "one" ? repeat : "off",
  };
}

function readPosition(value: unknown): { id: string; position: number } | null {
  if (typeof value !== "object" || value === null) return null;
  const v = value as Record<string, unknown>;
  const id = v["id"];
  const position = v["position"];
  if (typeof id !== "string" || typeof position !== "number" || !(position > 0)) return null;
  return { id, position };
}

interface PlayerApi extends Omit<QueueState, "source" | "nonce"> {
  current: Track | null;
  playing: boolean;
  loading: boolean;
  audioRef: RefObject<HTMLAudioElement | null>;
  playTracks: (tracks: Track[], startIndex?: number, options?: { shuffle?: boolean }) => void;
  toggle: () => void;
  next: () => void;
  prev: () => void;
  seek: (seconds: number) => void;
  jumpTo: (index: number) => void;
  toggleShuffle: () => void;
  cycleRepeat: () => void;
  playNext: (track: Track) => void;
  addToQueue: (track: Track) => void;
  removeFromQueue: (index: number) => void;
  moveQueueItem: (from: number, to: number) => void;
  sleep: SleepTimer | null;
  /** Minutes from now, "track" for the end of the playing track, null to cancel. */
  setSleep: (value: number | "track" | null) => void;
}

const PlayerContext = createContext<PlayerApi | null>(null);

const EMPTY: QueueState = {
  queue: [],
  source: [],
  index: 0,
  shuffle: false,
  repeat: "off",
  nonce: 0,
};

export function PlayerProvider({ children }: { children: ReactNode }) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const urlRef = useRef<string | null>(null);
  const [state, setState] = useState<QueueState>(EMPTY);
  const stateRef = useRef(state);
  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState(false);
  const { tracks, isLoading: libraryLoading } = useTracks();
  const queryClient = useQueryClient();
  const [sound] = useSound();
  const [playback] = usePlayback();
  const fadeRef = useRef(playback.fade);
  fadeRef.current = playback.fade;
  /** The file of the track that plays next, read ahead so the change has no wait. */
  const aheadRef = useRef<{ id: string; file: Promise<Blob | undefined> } | null>(null);
  /** False only while the last session is being put back, so it does not start by itself. */
  const autoplayRef = useRef(true);
  /** True when the current track still has to be read, because the folder was closed. */
  const unread = useRef(false);
  /** Track already asked for again after its file did not read. */
  const retried = useRef<string | null>(null);
  /** Tracks skipped in a row because their file is gone. */
  const skipped = useRef(0);
  const pendingSeek = useRef<{ id: string; position: number } | null>(null);
  const countedRef = useRef<string | null>(null);
  const [restored, setRestored] = useState(false);
  const [sleep, setSleepState] = useState<SleepTimer | null>(null);
  const sleepRef = useRef(sleep);
  sleepRef.current = sleep;

  const update = useCallback((patch: Partial<QueueState>) => {
    const next = { ...stateRef.current, ...patch };
    stateRef.current = next;
    setState(next);
  }, []);

  const current = state.queue[state.index] ?? null;
  const currentId = current?.id ?? null;

  /* ----- queue actions ----- */

  const playTracks = useCallback<PlayerApi["playTracks"]>(
    (list, startIndex = 0, options) => {
      if (list.length === 0) return;
      autoplayRef.current = true;
      const shuffle = options?.shuffle ?? stateRef.current.shuffle;
      const start = Math.min(Math.max(startIndex, 0), list.length - 1);
      update({
        source: list,
        queue: shuffle ? shuffleKeepingFirst(list, start) : list,
        index: shuffle ? 0 : start,
        shuffle,
        nonce: stateRef.current.nonce + 1,
      });
    },
    [update],
  );

  const restart = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.currentTime = 0;
    void audio.play().catch(() => setPlaying(false));
  }, []);

  const goTo = useCallback(
    (index: number) => {
      autoplayRef.current = true;
      if (index === stateRef.current.index) restart();
      else update({ index });
    },
    [restart, update],
  );

  const next = useCallback(() => {
    const s = stateRef.current;
    const target = nextIndex(s.index, s.queue.length, s.repeat === "one" ? "all" : s.repeat);
    if (target === null) {
      const audio = audioRef.current;
      if (audio) {
        audio.pause();
        audio.currentTime = 0;
      }
      return;
    }
    goTo(target);
  }, [goTo]);

  const prev = useCallback(() => {
    const s = stateRef.current;
    const audio = audioRef.current;
    if (audio && audio.currentTime > 3) {
      audio.currentTime = 0;
      return;
    }
    goTo(prevIndex(s.index, s.queue.length, s.repeat));
  }, [goTo]);

  const nextRef = useRef(next);
  const prevRef = useRef(prev);
  nextRef.current = next;
  prevRef.current = prev;

  const toggle = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || !stateRef.current.queue.length) return;
    if (unread.current) {
      // This tap is what lets the browser ask for the folder again.
      autoplayRef.current = true;
      update({ nonce: stateRef.current.nonce + 1 });
    } else if (audio.paused) void audio.play().catch(() => setPlaying(false));
    else audio.pause();
  }, [update]);

  const seek = useCallback((seconds: number) => {
    const audio = audioRef.current;
    if (audio && Number.isFinite(seconds)) audio.currentTime = Math.max(0, seconds);
  }, []);

  const toggleShuffle = useCallback(() => {
    const s = stateRef.current;
    const playingNow = s.queue[s.index];
    if (!playingNow) {
      update({ shuffle: !s.shuffle });
      return;
    }
    if (s.shuffle) {
      const index = s.source.findIndex((t) => t.id === playingNow.id);
      update({ shuffle: false, queue: s.source, index: Math.max(index, 0) });
    } else {
      const at = s.source.findIndex((t) => t.id === playingNow.id);
      update({ shuffle: true, queue: shuffleKeepingFirst(s.source, Math.max(at, 0)), index: 0 });
    }
  }, [update]);

  const cycleRepeat = useCallback(
    () => update({ repeat: nextRepeatMode(stateRef.current.repeat) }),
    [update],
  );

  const insert = useCallback(
    (track: Track, where: "next" | "end") => {
      const s = stateRef.current;
      const playingNow = s.queue[s.index];
      if (!playingNow) {
        playTracks([track], 0, { shuffle: false });
        return;
      }
      if (playingNow.id === track.id) return;
      const queue = s.queue.filter((t) => t.id !== track.id);
      const index = queue.findIndex((t) => t.id === playingNow.id);
      queue.splice(where === "next" ? index + 1 : queue.length, 0, track);
      update({
        queue,
        index,
        source: [...s.source.filter((t) => t.id !== track.id), track],
      });
    },
    [playTracks, update],
  );

  const playNext = useCallback(
    (track: Track) => {
      insert(track, "next");
      toast.success("Verrà riprodotto dopo");
    },
    [insert],
  );
  const addToQueue = useCallback(
    (track: Track) => {
      insert(track, "end");
      toast.success("Aggiunto alla coda");
    },
    [insert],
  );

  const removeFromQueue = useCallback(
    (index: number) => {
      const s = stateRef.current;
      const removed = s.queue[index];
      if (!removed || index === s.index) return;
      update({
        queue: s.queue.filter((_, i) => i !== index),
        source: s.source.filter((t) => t.id !== removed.id),
        index: index < s.index ? s.index - 1 : s.index,
      });
    },
    [update],
  );

  const moveQueueItem = useCallback(
    (from: number, to: number) => {
      const s = stateRef.current;
      update(moveInQueue(s.queue, s.index, from, to));
    },
    [update],
  );

  const setSleep = useCallback<PlayerApi["setSleep"]>((value) => {
    setSleepState(
      value === null
        ? null
        : value === "track"
          ? { kind: "track" }
          : { kind: "time", endsAt: Date.now() + value * 60_000 },
    );
  }, []);

  useEffect(() => {
    if (sleep?.kind !== "time") return;
    const timer = setTimeout(
      () => {
        audioRef.current?.pause();
        setSleepState(null);
        toast.info("Timer scaduto: musica in pausa");
      },
      Math.max(0, sleep.endsAt - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [sleep]);

  /* ----- pick up where the last listening session stopped ----- */

  useEffect(() => {
    if (libraryLoading || restored) return;
    let live = true;
    void (async () => {
      try {
        const [saved, position] = await Promise.all([
          getSetting("session"),
          getSetting("session-position"),
        ]);
        if (!live) return;
        const session = readSession(saved);
        if (session && stateRef.current.queue.length === 0) {
          const byId = new Map(tracks.map((t) => [t.id, t]));
          const queue = session.queue.flatMap((id) => byId.get(id) ?? []);
          const playingId = session.queue[session.index];
          const at = Math.max(
            0,
            queue.findIndex((t) => t.id === playingId),
          );
          const current = queue[at];
          if (current) {
            const source = session.source.flatMap((id) => byId.get(id) ?? []);
            const where = readPosition(position);
            autoplayRef.current = false;
            pendingSeek.current = where && where.id === current.id ? where : null;
            update({
              queue,
              source: source.length === queue.length ? source : queue,
              index: at,
              shuffle: session.shuffle,
              repeat: session.repeat,
            });
          }
        }
      } catch {
        // Without a saved session the player simply starts empty.
      } finally {
        if (live) setRestored(true);
      }
    })();
    return () => {
      live = false;
    };
  }, [libraryLoading, restored, tracks, update]);

  useEffect(() => {
    if (!restored) return;
    const timer = setTimeout(() => {
      void setSetting("session", {
        queue: state.queue.map((t) => t.id),
        source: state.source.map((t) => t.id),
        index: state.index,
        shuffle: state.shuffle,
        repeat: state.repeat,
      }).catch(() => undefined);
    }, 400);
    return () => clearTimeout(timer);
  }, [restored, state.queue, state.source, state.index, state.shuffle, state.repeat]);

  /* ----- equalizer and loudness levelling ----- */

  useEffect(() => {
    const audio = audioRef.current;
    if (audio) applySound(audio, sound);
  }, [sound]);

  /* ----- keep the queue in step with the library (edits, deletions) ----- */

  useEffect(() => {
    const s = stateRef.current;
    if (libraryLoading || s.queue.length === 0) return;
    const byId = new Map(tracks.map((t) => [t.id, t]));
    const queue = s.queue.flatMap((t) => byId.get(t.id) ?? []);
    const unchanged = queue.length === s.queue.length && queue.every((t, i) => t === s.queue[i]);
    if (unchanged) return;
    const playingNow = s.queue[s.index];
    const kept = playingNow ? queue.findIndex((t) => t.id === playingNow.id) : -1;
    update({
      queue,
      source: s.source.flatMap((t) => byId.get(t.id) ?? []),
      index: kept >= 0 ? kept : Math.max(0, Math.min(s.index, queue.length - 1)),
    });
  }, [tracks, libraryLoading, update]);

  /* ----- load and start the current track ----- */

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    if (!currentId) {
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    unread.current = false;
    const ahead = aheadRef.current;
    const ask = autoplayRef.current;
    void (ahead && ahead.id === currentId ? ahead.file : Promise.resolve(undefined))
      .then((blob) => blob ?? getTrackFile(currentId, ask))
      .then((blob) => {
        if (cancelled) return;
        skipped.current = 0;
        const url = URL.createObjectURL(blob);
        if (urlRef.current) URL.revokeObjectURL(urlRef.current);
        urlRef.current = url;
        audio.src = url;
        const resumeAt = pendingSeek.current;
        if (resumeAt && resumeAt.id === currentId) {
          audio.addEventListener(
            "loadedmetadata",
            () => {
              const end = Number.isFinite(audio.duration) ? audio.duration - 1 : resumeAt.position;
              audio.currentTime = Math.max(0, Math.min(resumeAt.position, end));
              pendingSeek.current = null;
            },
            { once: true },
          );
        } else {
          pendingSeek.current = null;
        }
        if (!autoplayRef.current) {
          setLoading(false);
          return;
        }
        return audio.play();
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setLoading(false);
        setPlaying(false);
        // Browsers may refuse to start sound without a tap; the play button still works.
        if (error instanceof DOMException && error.name === "NotAllowedError") return;
        if (error instanceof DOMException && error.name === "AbortError") return;
        if (
          error instanceof DOMException &&
          error.name === "NotSupportedError" &&
          retried.current !== currentId
        ) {
          // The file may have changed since it was opened: ask for it once more.
          retried.current = currentId;
          aheadRef.current = null;
          forgetFiles();
          update({ nonce: stateRef.current.nonce + 1 });
          return;
        }
        if (error instanceof FolderLockedError) {
          unread.current = true;
          audio.removeAttribute("src");
          if (ask) toast.error("Per ascoltare devo poter leggere la cartella della musica.");
          return;
        }
        if (error instanceof FileMissingError && ask) {
          unread.current = true;
          toast.error("Il file di questo brano non è più nella cartella.", {
            description: "Aggiorna la libreria dal pulsante Aggiungi.",
          });
          if (skipped.current < 3 && stateRef.current.queue.length > 1) {
            skipped.current++;
            nextRef.current();
          }
          return;
        }
        if (error instanceof FileMissingError) {
          unread.current = true;
          return;
        }
        toast.error("Non riesco a riprodurre questo brano.");
      });
    return () => {
      cancelled = true;
    };
  }, [currentId, state.nonce, update]);

  /* ----- read the next track ahead ----- */

  const upcoming =
    state.queue[
      nextIndex(state.index, state.queue.length, state.repeat === "one" ? "all" : state.repeat) ?? -1
    ];
  const upcomingId = upcoming && upcoming.id !== currentId ? upcoming.id : null;
  useEffect(() => {
    if (!upcomingId) return;
    if (aheadRef.current?.id === upcomingId) return;
    aheadRef.current = { id: upcomingId, file: getTrackFile(upcomingId).catch(() => undefined) };
  }, [upcomingId]);

  /* ----- fade between tracks ----- */

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    if (playback.fade === 0) {
      audio.volume = 1;
      return;
    }
    const apply = () => {
      audio.volume = fadeVolume(audio.currentTime, audio.duration, fadeRef.current);
    };
    // The browser reports the position only a few times a second: too coarse for a smooth fade.
    const timer = setInterval(() => {
      if (!audio.paused) apply();
    }, 80);
    audio.addEventListener("timeupdate", apply);
    audio.addEventListener("seeked", apply);
    return () => {
      clearInterval(timer);
      audio.removeEventListener("timeupdate", apply);
      audio.removeEventListener("seeked", apply);
      audio.volume = 1;
    };
  }, [playback.fade]);

  /* ----- audio element events ----- */

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    const playingTrack = () => stateRef.current.queue[stateRef.current.index];
    let lastSaved = 0;
    const savePosition = () => {
      const track = playingTrack();
      if (!track || pendingSeek.current || !audio.currentSrc) return;
      void setSetting("session-position", { id: track.id, position: audio.currentTime }).catch(
        () => undefined,
      );
    };
    const onHidden = () => {
      if (document.visibilityState === "hidden") savePosition();
    };
    const onTime = () => {
      const track = playingTrack();
      if (!track || audio.paused) return;
      const now = Date.now();
      if (now - lastSaved > 5000) {
        lastSaved = now;
        savePosition();
      }
      const timer = sleepRef.current;
      if (timer?.kind === "time" && now >= timer.endsAt) {
        audio.pause();
        setSleepState(null);
        return;
      }
      const key = `${track.id}:${stateRef.current.nonce}`;
      if (countedRef.current !== key && countsAsPlay(audio.currentTime, audio.duration)) {
        countedRef.current = key;
        void recordPlay(track.id)
          .then(() =>
            Promise.all([
              queryClient.invalidateQueries({ queryKey: ["plays"] }),
              queryClient.invalidateQueries({ queryKey: ["history"] }),
            ]),
          )
          .catch(() => undefined);
      }
    };
    const onPlay = () => {
      resumeSound();
      setPlaying(true);
    };
    const onPause = () => {
      setPlaying(false);
      savePosition();
    };
    const onWaiting = () => setLoading(true);
    const onReady = () => setLoading(false);
    const onEnded = () => {
      countedRef.current = null;
      if (sleepRef.current?.kind === "track") {
        setSleepState(null);
        toast.info("Timer: fine del brano, musica in pausa");
        return;
      }
      if (stateRef.current.repeat === "one") {
        audio.currentTime = 0;
        void audio.play().catch(() => setPlaying(false));
      } else nextRef.current();
    };
    audio.addEventListener("play", onPlay);
    audio.addEventListener("pause", onPause);
    audio.addEventListener("waiting", onWaiting);
    audio.addEventListener("canplay", onReady);
    audio.addEventListener("playing", onReady);
    audio.addEventListener("ended", onEnded);
    audio.addEventListener("timeupdate", onTime);
    window.addEventListener("pagehide", savePosition);
    document.addEventListener("visibilitychange", onHidden);
    return () => {
      audio.removeEventListener("timeupdate", onTime);
      window.removeEventListener("pagehide", savePosition);
      document.removeEventListener("visibilitychange", onHidden);
      audio.removeEventListener("play", onPlay);
      audio.removeEventListener("pause", onPause);
      audio.removeEventListener("waiting", onWaiting);
      audio.removeEventListener("canplay", onReady);
      audio.removeEventListener("playing", onReady);
      audio.removeEventListener("ended", onEnded);
    };
  }, [queryClient]);

  /* ----- lock screen and headset controls ----- */

  const coverUrl = useCoverUrl(current?.cover_id);
  useEffect(() => {
    if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
    if (!current) {
      navigator.mediaSession.metadata = null;
      return;
    }
    navigator.mediaSession.metadata = new MediaMetadata({
      title: current.title,
      artist: artistOf(current),
      album: current.album,
      artwork: coverUrl
        ? ["96x96", "256x256", "512x512"].map((sizes) => ({ src: coverUrl, sizes }))
        : [
            { src: `${import.meta.env.BASE_URL}icon-192.png`, sizes: "192x192", type: "image/png" },
            { src: `${import.meta.env.BASE_URL}icon-512.png`, sizes: "512x512", type: "image/png" },
          ],
    });
  }, [current, coverUrl]);

  useEffect(() => {
    if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
    const session = navigator.mediaSession;
    const audio = audioRef.current;
    const set = (action: MediaSessionAction, handler: MediaSessionActionHandler) => {
      try {
        session.setActionHandler(action, handler);
      } catch {
        // Not every browser knows every action.
      }
    };
    set("play", () => void audio?.play().catch(() => setPlaying(false)));
    set("pause", () => audio?.pause());
    set("nexttrack", () => nextRef.current());
    set("previoustrack", () => prevRef.current());
    set("seekto", (details) => {
      if (audio && typeof details.seekTime === "number") audio.currentTime = details.seekTime;
    });
    const skip = (direction: 1 | -1) => (details: MediaSessionActionDetails) => {
      if (!audio) return;
      const end = Number.isFinite(audio.duration) ? audio.duration : Infinity;
      const target = audio.currentTime + direction * (details.seekOffset ?? 10);
      audio.currentTime = Math.min(Math.max(0, target), end);
    };
    set("seekbackward", skip(-1));
    set("seekforward", skip(1));
    set("stop", () => {
      if (!audio) return;
      audio.pause();
      audio.currentTime = 0;
    });
  }, []);

  useEffect(() => {
    if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
    navigator.mediaSession.playbackState = !current ? "none" : playing ? "playing" : "paused";
  }, [current, playing]);

  // The lock screen shows the position even while the app itself is not on screen.
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
    const report = () => {
      if (!Number.isFinite(audio.duration) || audio.duration <= 0) return;
      try {
        navigator.mediaSession.setPositionState({
          duration: audio.duration,
          position: Math.min(audio.currentTime, audio.duration),
          playbackRate: audio.playbackRate || 1,
        });
      } catch {
        // Position reporting is optional.
      }
    };
    const events = ["loadedmetadata", "durationchange", "seeked", "play", "pause", "ratechange"];
    events.forEach((e) => audio.addEventListener(e, report));
    return () => events.forEach((e) => audio.removeEventListener(e, report));
  }, []);

  const api = useMemo<PlayerApi>(
    () => ({
      queue: state.queue,
      index: state.index,
      shuffle: state.shuffle,
      repeat: state.repeat,
      current,
      playing,
      loading,
      audioRef,
      playTracks,
      toggle,
      next,
      prev,
      seek,
      jumpTo: goTo,
      toggleShuffle,
      cycleRepeat,
      playNext,
      addToQueue,
      removeFromQueue,
      moveQueueItem,
      sleep,
      setSleep,
    }),
    [
      state,
      current,
      playing,
      loading,
      playTracks,
      toggle,
      next,
      prev,
      seek,
      goTo,
      toggleShuffle,
      cycleRepeat,
      playNext,
      addToQueue,
      removeFromQueue,
      moveQueueItem,
      sleep,
      setSleep,
    ],
  );

  return (
    <PlayerContext.Provider value={api}>
      {children}
      <audio ref={audioRef} preload="auto" className="hidden" />
    </PlayerContext.Provider>
  );
}

export function usePlayer(): PlayerApi {
  const api = useContext(PlayerContext);
  if (!api) throw new Error("usePlayer must be used inside PlayerProvider");
  return api;
}

/** Position of the playing track, updated as it plays. */
export function useProgress(): { time: number; duration: number } {
  const { audioRef, current } = usePlayer();
  const [progress, setProgress] = useState({ time: 0, duration: 0 });

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    const read = () => {
      const duration = Number.isFinite(audio.duration) ? audio.duration : 0;
      setProgress({ time: audio.currentTime, duration });
      if ("mediaSession" in navigator && duration > 0) {
        try {
          navigator.mediaSession.setPositionState({
            duration,
            position: Math.min(audio.currentTime, duration),
            playbackRate: audio.playbackRate,
          });
        } catch {
          // Position reporting is optional.
        }
      }
    };
    read();
    const events = ["timeupdate", "durationchange", "loadedmetadata", "seeked", "emptied"];
    events.forEach((e) => audio.addEventListener(e, read));
    return () => events.forEach((e) => audio.removeEventListener(e, read));
  }, [audioRef]);

  return {
    time: current ? progress.time : 0,
    duration: progress.duration || current?.duration_seconds || 0,
  };
}
