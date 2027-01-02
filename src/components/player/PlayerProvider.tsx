import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { useHearing } from "@/hooks/use-hearing";
import { useCoverUrl, useTracks } from "@/hooks/use-library";
import { usePlayback, useSound } from "@/hooks/use-settings";
import { isApple, unlockPlayers } from "@/lib/apple";
import { applySound, resumeSound } from "@/lib/audio-graph";
import { Decks, overlapLength } from "@/lib/decks";
import { note } from "@/lib/diary";
import { getSetting, recordPlay, setSetting } from "@/lib/db";
import { FileMissingError, FolderLockedError, forgetFiles, getTrackFile } from "@/lib/folder";
import { heardOf } from "@/lib/hear";
import { volumeFor } from "@/lib/loudness";
import { artistOf, type Track } from "@/lib/music";
import {
  countsAsPlay,
  moveInQueue,
  nextIndex,
  nextRepeatMode,
  prevIndex,
  shuffleKeepingFirst,
  type RepeatMode,
} from "@/lib/queue";
import { mayGoOn, tellStopped, wasPlaying } from "@/lib/native";
import { wasRefreshed } from "@/lib/pwa";
import { makeRadio, relatedArtists } from "@/lib/radio";
import { Watch } from "@/lib/watch";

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

/** Finds songs to go on with, other than those already in the queue. */
type More = (had: ReadonlySet<string>, library: readonly Track[]) => Track[];

interface PlayerApi extends Omit<QueueState, "source" | "nonce"> {
  current: Track | null;
  playing: boolean;
  loading: boolean;
  /** The two players; null until the page is mounted. */
  decks: Decks | null;
  playTracks: (
    tracks: Track[],
    startIndex?: number,
    /** `at`: seconds into the first track. */
    options?: { shuffle?: boolean; more?: More; at?: number },
  ) => void;
  /** Goes on from a track with others of the library close to it. */
  startRadio: (track: Track) => void;
  toggle: () => void;
  /** Silent, and back to the start of the track. */
  stop: () => void;
  next: () => void;
  /** Back to the start of the track, or to the one before; `always` goes to the one before. */
  prev: (always?: boolean) => void;
  /** Opens a track before it is chosen, as soon as a finger lands on it. */
  warm: (track: Track) => void;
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
  const firstRef = useRef<HTMLAudioElement | null>(null);
  const secondRef = useRef<HTMLAudioElement | null>(null);
  const decksRef = useRef<Decks | null>(null);
  const [decks, setDecks] = useState<Decks | null>(null);
  const [state, setState] = useState<QueueState>(EMPTY);
  const stateRef = useRef(state);
  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState(false);
  const { tracks, isLoading: libraryLoading } = useTracks();
  const tracksRef = useRef(tracks);
  tracksRef.current = tracks;
  const queryClient = useQueryClient();
  const [sound] = useSound();
  const [playback] = usePlayback();
  const fadeRef = useRef(0);
  fadeRef.current = playback.overlap ? playback.fade : 0;
  /** Grows with every change of track, so a slow file never talks over a later choice. */
  const turn = useRef(0);
  /** When a finger last opened a track that may never be chosen. */
  const warmedAt = useRef(0);
  /** Where the songs come from when the queue has no end. */
  const more = useRef<More | null>(null);
  /** False only while the last session is being put back, so it does not start by itself. */
  const autoplayRef = useRef(true);
  /** True when the current track still has to be read, because the folder was closed. */
  const unread = useRef(false);
  /** Track already asked for again after its file did not read. */
  const retried = useRef<string | null>(null);
  /** Tracks skipped in a row because their file is gone. */
  const skipped = useRef(0);
  /** The last change of track that got as far as playing. */
  const settled = useRef(0);
  /** Times the playing track was opened again after its sound broke off, and where. */
  const rescued = useRef({ id: "", at: 0, times: 0 });
  const pendingSeek = useRef<{ id: string; position: number } | null>(null);
  const countedRef = useRef<string | null>(null);
  const [restored, setRestored] = useState(false);
  const [sleep, setSleepState] = useState<SleepTimer | null>(null);
  const sleepRef = useRef(sleep);
  sleepRef.current = sleep;

  const loadRef = useRef<(track: Track | null, overlap: number) => void>(() => undefined);
  /** Changes the queue; when that changes the track, it starts right here, before drawing. */
  const update = useCallback((patch: Partial<QueueState>, overlap = 0) => {
    const before = stateRef.current;
    const after = { ...before, ...patch };
    stateRef.current = after;
    const track = after.queue[after.index] ?? null;
    if (track?.id !== before.queue[before.index]?.id || after.nonce !== before.nonce)
      loadRef.current(track, overlap);
    setState(after);
  }, []);

  const current = state.queue[state.index] ?? null;

  /* ----- queue actions ----- */

  const playTracks = useCallback<PlayerApi["playTracks"]>(
    (list, startIndex = 0, options) => {
      if (list.length === 0) return;
      autoplayRef.current = true;
      more.current = options?.more ?? null;
      const shuffle = options?.shuffle ?? stateRef.current.shuffle;
      const start = Math.min(Math.max(startIndex, 0), list.length - 1);
      pendingSeek.current = options?.at ? { id: list[start]!.id, position: options.at } : null;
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

  /** The sound broke off: opens the track again where it was, or goes on with the next one. */
  const rescue = useCallback(
    (why: string) => {
      const player = decksRef.current;
      const s = stateRef.current;
      const track = s.queue[s.index];
      if (!player || !track) return;
      const waiting = pendingSeek.current;
      const at = waiting?.id === track.id ? waiting.position : player.audio.currentTime;
      const last = rescued.current;
      const again = last.id === track.id && Math.abs(at - last.at) < 10;
      const times = again ? last.times + 1 : 1;
      rescued.current = { id: track.id, at, times };
      note(`audio interrotto (${why}) a ${Math.round(at)} s, tentativo ${times}`);
      player.drop();
      autoplayRef.current = true;
      if (times > 2) {
        pendingSeek.current = null;
        if (skipped.current < 3 && s.queue.length > 1) {
          skipped.current++;
          nextRef.current();
        } else {
          player.pause();
          setPlaying(false);
        }
        return;
      }
      pendingSeek.current = at > 0 ? { id: track.id, position: at } : null;
      forgetFiles();
      resumeSound();
      update({ nonce: s.nonce + 1 });
    },
    [update],
  );

  const resume = useCallback(() => {
    const player = decksRef.current;
    if (!player) return;
    if (player.broken) {
      // Asked for by the listener: it deserves a new round of attempts.
      rescued.current = { id: "", at: 0, times: 0 };
      skipped.current = 0;
      rescue("ripresa");
      return;
    }
    resumeSound();
    player.play().catch((error: unknown) => {
      // Paused again, or replaced by another track, before the sound began.
      if (error instanceof DOMException && error.name === "AbortError") return;
      if (player.broken) return;
      note(`ripresa rifiutata: ${String(error)}`);
      player.wanted = false;
      setPlaying(false);
      tellStopped();
    });
  }, [rescue]);

  /** Play, whatever the state the player was left in. */
  const goOn = useCallback(() => {
    const player = decksRef.current;
    if (!player) return;
    if (!stateRef.current.queue.length) {
      note("play premuto, ma la coda è vuota");
      return;
    }
    if (unread.current) {
      // This tap is what lets the browser ask for the folder again.
      autoplayRef.current = true;
      update({ nonce: stateRef.current.nonce + 1 });
      return;
    }
    if (player.wanted && !player.broken && !player.audio.paused) {
      // Whoever pressed the button believes it is off: the phone is told again.
      if ("mediaSession" in navigator) navigator.mediaSession.playbackState = "playing";
      return;
    }
    setPlaying(true);
    resume();
  }, [resume, update]);

  const startRadio = useCallback(
    (from: Track) => {
      const put = (list: Track[]) => ({ source: list, queue: list, index: 0, shuffle: false });
      const list = [from, ...makeRadio(from, tracksRef.current)];
      if (list.length === 1) {
        toast.info("Non trovo brani simili a questo nella tua libreria.");
        return;
      }
      autoplayRef.current = true;
      more.current = null;
      const s = stateRef.current;
      // A song already being heard goes on: only what follows it changes.
      const same = s.queue[s.index]?.id === from.id;
      update({ ...put(list), ...(same ? {} : { nonce: s.nonce + 1 }) });
      if (same && !decksRef.current?.wanted) {
        setPlaying(true);
        resume();
      }
      toast.success(`Radio da “${from.title}”`, {
        description: "Brani simili della tua libreria.",
      });
      if (!navigator.onLine) return;
      const albums = tracksRef.current.filter((t) => t.artist === from.artist).map((t) => t.album);
      void relatedArtists(from.artist, [from.album, ...albums]).then((related) => {
        // Only while the radio is still at its first song, as it was made.
        if (related.size === 0 || stateRef.current.queue !== list || stateRef.current.index) return;
        update(put([from, ...makeRadio(from, tracksRef.current, related)]));
      });
    },
    [resume, update],
  );

  const goTo = useCallback(
    (index: number, overlap = 0) => {
      autoplayRef.current = true;
      const s = stateRef.current;
      if (index === s.index) update({ nonce: s.nonce + 1 });
      else update({ index }, overlap);
    },
    [update],
  );
  const jumpTo = useCallback((index: number) => goTo(index), [goTo]);

  const stop = useCallback(() => {
    decksRef.current?.pause();
    decksRef.current?.seek(0);
    setPlaying(false);
  }, []);

  const next = useCallback(() => {
    const s = stateRef.current;
    const target = nextIndex(s.index, s.queue.length, s.repeat === "one" ? "all" : s.repeat);
    if (target === null) {
      stop();
      return;
    }
    goTo(target);
  }, [goTo, stop]);

  const prev = useCallback(
    (always = false) => {
      const s = stateRef.current;
      const player = decksRef.current;
      if (!always && player && player.audio.currentTime > 3) {
        player.seek(0);
        return;
      }
      goTo(prevIndex(s.index, s.queue.length, s.repeat));
    },
    [goTo],
  );

  const nextRef = useRef(next);
  const prevRef = useRef(prev);
  nextRef.current = next;
  prevRef.current = prev;

  const toggle = useCallback(() => {
    const player = decksRef.current;
    if (!player || !stateRef.current.queue.length) return;
    if (player.wanted && !unread.current) {
      player.pause();
      setPlaying(false);
    } else goOn();
  }, [goOn]);

  const seek = useCallback((seconds: number) => {
    if (Number.isFinite(seconds)) decksRef.current?.seek(seconds);
  }, []);

  const warm = useCallback((track: Track) => {
    const s = stateRef.current;
    if (s.queue[s.index]?.id === track.id) return;
    warmedAt.current = Date.now();
    decksRef.current?.prepare(track.id, () => getTrackFile(track));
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
        decksRef.current?.pause();
        setSleepState(null);
        toast.info("Timer scaduto: musica in pausa");
      },
      Math.max(0, sleep.endsAt - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [sleep]);

  /* ----- pick up where the last listening session stopped ----- */

  useEffect(() => {
    if (!decks || libraryLoading || restored) return;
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
            // The page was closed by Android in the middle of a song: it goes on by itself.
            const refreshed = wasRefreshed();
            const closed = wasPlaying();
            const goes = refreshed || closed;
            if (closed) note("pagina riaperta da Android, la musica riprende");
            autoplayRef.current = goes;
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
  }, [decks, libraryLoading, restored, tracks, update]);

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

  /* ----- a queue without an end grows before it gets there ----- */

  useEffect(() => {
    if (!more.current || state.queue.length - state.index > 5) return;
    const { queue, source } = stateRef.current;
    const next = more.current(new Set(queue.map((t) => t.id)), tracksRef.current);
    // A song is in the queue once: when they are over, those heard long ago come back.
    const ahead = new Set(queue.slice(state.index).map((t) => t.id));
    const fresh = next.filter((t) => !ahead.has(t.id));
    if (fresh.length === 0) return;
    const ids = new Set(fresh.map((t) => t.id));
    const kept = queue.filter((t) => !ids.has(t.id));
    update({
      queue: [...kept, ...fresh],
      source: [...source.filter((t) => !ids.has(t.id)), ...fresh],
      index: Math.max(
        0,
        kept.findIndex((t) => t.id === queue[state.index]?.id),
      ),
    });
  }, [state.index, state.queue, update]);

  /* ----- every song at the same volume ----- */

  useEffect(() => {
    if (!decks) return;
    decks.levelOf = (id) => {
      if (!playback.level) return 1;
      const track = stateRef.current.queue.find((t) => t.id === id);
      return volumeFor(track && heardOf(track).loud);
    };
  }, [decks, playback.level]);
  useHearing(tracks, () => {
    const s = stateRef.current;
    return s.queue.slice(s.index, s.index + 3);
  });

  /* ----- equalizer ----- */

  useEffect(() => {
    if (decks) applySound(decks.elements, sound);
  }, [decks, sound]);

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

  loadRef.current = (track, overlap) => {
    const player = decksRef.current;
    if (!player) return;
    const mine = ++turn.current;
    unread.current = false;
    if (!track) {
      player.stop();
      setLoading(false);
      setPlaying(false);
      return;
    }
    const ask = autoplayRef.current;
    const where = pendingSeek.current;
    const at = where?.id === track.id ? where.position : 0;
    // The controls answer the tap at once; a wait is shown only when there really is one.
    setPlaying(ask);
    setLoading(false);
    const slow = setTimeout(() => setLoading(true), 350);
    player
      .start(track.id, () => getTrackFile(track, ask), { play: ask, at, overlap })
      .then(() => {
        if (mine !== turn.current) return;
        settled.current = mine;
        retried.current = null;
        pendingSeek.current = null;
      })
      .catch((error: unknown) => {
        if (mine === turn.current) onFailure(track, ask, error);
      })
      .finally(() => {
        clearTimeout(slow);
        if (mine === turn.current) setLoading(false);
      });
  };

  function onFailure(track: Track, ask: boolean, error: unknown) {
    // Paused before the sound began.
    if (error instanceof DOMException && error.name === "AbortError") return;
    note(`brano non partito: ${String(error)}`);
    const player = decksRef.current;
    if (player) player.wanted = false;
    setPlaying(false);
    // Browsers may refuse to start sound without a tap; the play button still works.
    if (error instanceof DOMException && error.name === "NotAllowedError") return;
    if (
      error instanceof DOMException &&
      error.name === "NotSupportedError" &&
      retried.current !== track.id
    ) {
      // The file may have changed since it was opened: ask for it once more.
      retried.current = track.id;
      forgetFiles();
      update({ nonce: stateRef.current.nonce + 1 });
      return;
    }
    if (error instanceof FolderLockedError) {
      unread.current = true;
      if (ask) toast.error("Per ascoltare devo poter leggere la cartella della musica.");
      return;
    }
    if (error instanceof FileMissingError) {
      unread.current = true;
      if (!ask) return;
      toast.error("Il file di questo brano non è più nella cartella.", {
        description: "Aggiorna la libreria dal pulsante Aggiungi.",
      });
      if (skipped.current < 3 && stateRef.current.queue.length > 1) {
        skipped.current++;
        nextRef.current();
      }
      return;
    }
    toast.error("Non riesco a riprodurre questo brano.");
    if (ask && skipped.current < 3 && stateRef.current.queue.length > 1) {
      skipped.current++;
      nextRef.current();
    }
  }

  useEffect(() => {
    if (!firstRef.current || !secondRef.current) return;
    const made = new Decks(firstRef.current, secondRef.current);
    decksRef.current = made;
    setDecks(made);
    const lock = isApple() ? unlockPlayers(made.elements) : undefined;
    return () => {
      lock?.();
      made.stop();
    };
  }, []);

  /* ----- the next track: ready on the other deck, then over the end of this one ----- */

  useEffect(() => {
    if (!decks) return;
    const upcoming = () => {
      const s = stateRef.current;
      const at = nextIndex(s.index, s.queue.length, s.repeat === "one" ? "all" : s.repeat);
      const track = at === null ? undefined : s.queue[at];
      return track && track.id !== s.queue[s.index]?.id ? track : undefined;
    };
    // The browser reports the position only a few times a second: too coarse for a fade.
    const timer = setInterval(() => {
      const { audio } = decks;
      if (audio.paused) return;
      decks.blend();
      const track = upcoming();
      if (!track || decks.overlapping || audio.readyState < 3) return;
      // What a finger opened keeps its place for a moment, in case the tap follows.
      if (decks.readyId !== track.id && Date.now() - warmedAt.current > 1500)
        decks.prepare(track.id, () => getTrackFile(track));
      const s = stateRef.current;
      if (s.repeat === "one" || sleepRef.current?.kind === "track") return;
      const length = overlapLength(audio.duration, fadeRef.current);
      const left = audio.duration - audio.currentTime;
      if (left > 0 && left <= length && decks.readyId === track.id) {
        countedRef.current = null;
        const at = nextIndex(s.index, s.queue.length, s.repeat);
        if (at !== null) goTo(at, length);
      }
    }, 50);
    return () => clearInterval(timer);
  }, [decks, goTo]);

  /* ----- a player that falls silent by itself is set going again ----- */

  useEffect(() => {
    if (!decks) return;
    const watch = new Watch();
    const timer = setInterval(() => {
      const { audio } = decks;
      const expected = decks.wanted && !audio.ended && !unread.current;
      if (expected) resumeSound();
      const place = `${turn.current} ${audio.currentTime}`;
      if (watch.stuck(expected ? place : null, Date.now())) rescue("fermo");
    }, 2000);
    return () => clearInterval(timer);
  }, [decks, rescue]);

  /* ----- audio element events ----- */

  useEffect(() => {
    if (!decks) return;
    const playingTrack = () => stateRef.current.queue[stateRef.current.index];
    let lastSaved = 0;
    const savePosition = () => {
      const track = playingTrack();
      if (!track || pendingSeek.current || !decks.audio.currentSrc) return;
      void setSetting("session-position", {
        id: track.id,
        position: decks.audio.currentTime,
      }).catch(() => undefined);
    };
    const onHidden = () => {
      if (document.visibilityState === "hidden") savePosition();
    };
    const onTime = (audio: HTMLAudioElement) => {
      const track = playingTrack();
      if (!track || audio.paused) return;
      const now = Date.now();
      // The sound is really there: past failures are forgotten.
      if (audio.currentTime > 10) skipped.current = 0;
      if (now - lastSaved > 5000) {
        lastSaved = now;
        savePosition();
      }
      const timer = sleepRef.current;
      if (timer?.kind === "time" && now >= timer.endsAt) {
        decks.pause();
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
      if (!decks.wanted && !mayGoOn()) {
        note("il telefono faceva ripartire la musica senza il Bluetooth: resto in pausa");
        decks.pause();
        return;
      }
      resumeSound();
      // Also when it is Android that starts it again, after a call.
      if (!decks.wanted) note("il telefono fa ripartire la musica");
      decks.wanted = true;
      setPlaying(true);
    };
    const onPause = (audio: HTMLAudioElement) => {
      // At its end a track pauses too, just before the next one starts.
      if (!audio.paused || audio.ended) return;
      if (decks.wanted && !audio.error) {
        // A call or another app: the browser paused it by itself.
        note(`messo in pausa dal telefono a ${Math.round(audio.currentTime)} s`);
        tellStopped();
      }
      decks.wanted = false;
      setPlaying(false);
      savePosition();
    };
    const onError = (audio: HTMLAudioElement) => {
      // While a track is starting, whoever started it takes care of this.
      if (!audio.error || !decks.wanted || settled.current !== turn.current) return;
      rescue(`errore ${audio.error.code} ${audio.error.message}`.trim());
    };
    const onWaiting = () => setLoading(true);
    const onReady = () => setLoading(false);
    const onEnded = () => {
      countedRef.current = null;
      if (sleepRef.current?.kind === "track") {
        setSleepState(null);
        decks.pause();
        setPlaying(false);
        toast.info("Timer: fine del brano, musica in pausa");
        return;
      }
      if (stateRef.current.repeat === "one") {
        decks.seek(0);
        resume();
      } else nextRef.current();
    };
    const stopListening = decks.listen(
      ["play", "pause", "waiting", "canplay", "playing", "ended", "timeupdate", "error"],
      (audio, type) => {
        if (type === "timeupdate") onTime(audio);
        else if (type === "play") onPlay();
        else if (type === "pause") onPause(audio);
        else if (type === "waiting") onWaiting();
        else if (type === "ended") onEnded();
        else if (type === "error") onError(audio);
        else onReady();
      },
    );
    window.addEventListener("pagehide", savePosition);
    document.addEventListener("visibilitychange", onHidden);
    return () => {
      stopListening();
      window.removeEventListener("pagehide", savePosition);
      document.removeEventListener("visibilitychange", onHidden);
    };
  }, [decks, queryClient, rescue, resume]);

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
    if (!decks) return;
    const session = navigator.mediaSession;
    const set = (action: MediaSessionAction, handler: MediaSessionActionHandler) => {
      try {
        session.setActionHandler(action, handler);
      } catch {
        // Not every browser knows every action.
      }
    };
    // From the lock screen, the headphones or the car: the same as the buttons in the app.
    set("play", goOn);
    set("pause", () => decks.pause());
    set("nexttrack", () => nextRef.current());
    set("previoustrack", () => prevRef.current());
    set("seekto", (details) => {
      if (typeof details.seekTime === "number") decks.seek(details.seekTime);
    });
    const skip = (direction: 1 | -1) => (details: MediaSessionActionDetails) => {
      const { audio } = decks;
      const end = Number.isFinite(audio.duration) ? audio.duration : Infinity;
      decks.seek(Math.min(audio.currentTime + direction * (details.seekOffset ?? 10), end));
    };
    set("seekbackward", skip(-1));
    set("seekforward", skip(1));
    set("stop", () => {
      decks.pause();
      decks.seek(0);
    });
  }, [decks, goOn]);

  useEffect(() => {
    if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
    navigator.mediaSession.playbackState = !current ? "none" : playing ? "playing" : "paused";
  }, [current, playing]);

  // The lock screen and the car show the position even while the app is not on screen.
  useEffect(() => {
    if (!decks || typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
    return decks.listen(
      ["loadedmetadata", "durationchange", "seeked", "playing", "pause", "swap"],
      ({ duration, currentTime, playbackRate }) => {
        try {
          if (!Number.isFinite(duration) || duration <= 0)
            navigator.mediaSession.setPositionState();
          else
            navigator.mediaSession.setPositionState({
              duration,
              position: Math.min(currentTime, duration),
              playbackRate: playbackRate || 1,
            });
        } catch {
          // Position reporting is optional.
        }
      },
    );
  }, [decks]);

  const api = useMemo<PlayerApi>(
    () => ({
      queue: state.queue,
      index: state.index,
      shuffle: state.shuffle,
      repeat: state.repeat,
      current,
      playing,
      loading,
      decks,
      playTracks,
      startRadio,
      toggle,
      stop,
      next,
      prev,
      seek,
      warm,
      jumpTo,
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
      decks,
      playTracks,
      startRadio,
      toggle,
      stop,
      next,
      prev,
      seek,
      warm,
      jumpTo,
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
      <audio ref={firstRef} preload="auto" className="hidden" />
      <audio ref={secondRef} preload="auto" className="hidden" />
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
  const { decks, current } = usePlayer();
  const [progress, setProgress] = useState({ time: 0, duration: 0 });

  useEffect(() => {
    if (!decks) return;
    const read = (audio: HTMLAudioElement) =>
      setProgress({
        time: audio.currentTime,
        duration: Number.isFinite(audio.duration) ? audio.duration : 0,
      });
    read(decks.audio);
    return decks.listen(
      ["timeupdate", "durationchange", "loadedmetadata", "seeked", "emptied", "swap"],
      read,
    );
  }, [decks]);

  return {
    time: current ? progress.time : 0,
    duration: progress.duration || current?.duration_seconds || 0,
  };
}
