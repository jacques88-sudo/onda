import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { usePlayer } from "@/components/player/PlayerProvider";
import { useTracks } from "@/hooks/use-library";
import { useAccount } from "@/lib/account";
import {
  cutQueue,
  fetchListening,
  findSongs,
  isAlive,
  onPlace,
  positionNow,
  readExchange,
  thisPlace,
  worthOffering,
  WRITE_EVERY,
  writeListening,
  type Listening,
} from "@/lib/listening";
import type { SyncState } from "@/lib/sync";
import { Songs } from "@/lib/sync-songs";

/** How often the account is asked what the other device is doing. */
const LOOK = 10_000;
/** After a change of song: skipping through several is one change. */
const SETTLE = 1500;
/** The listening the listener has said no to. */
const REFUSED = "onda-listening-refused";

const refused = () => {
  try {
    return localStorage.getItem(REFUSED);
  } catch {
    return null;
  }
};

export interface Offer {
  listening: Listening;
  /** Null when the song is not on this device. */
  found: ReturnType<typeof findSongs>;
}

/**
 * Tells the account what plays here, and says what was playing on the other device. Nothing here
 * ever gets in the way of the music: without a connection it is tried again later.
 */
export function useListening() {
  const player = usePlayer();
  const { tracks } = useTracks();
  const { status, last: synced } = useAccount();
  const signedIn = status === "in";
  const [offer, setOffer] = useState<Offer | null>(null);
  const exchange = useRef<SyncState | null>(null);
  const now = useRef({ player, tracks });
  now.current = { player, tracks };
  /** The music since it was last started here, and the one on another device it goes on from. */
  const run = useRef({ id: "", from: null as string | null });
  /** The music about to start goes on from another device: it has its name already. */
  const taking = useRef(false);
  /** When the music stopped here. */
  const stopped = useRef(0);
  /** What is being heard here has yet to reach the account. */
  const unsent = useRef(false);
  const written = useRef(0);
  const busy = useRef(false);
  const again = useRef(false);

  // The first exchange gives this device its name.
  useEffect(() => {
    if (signedIn)
      void readExchange().then(
        (state) => (exchange.current = state),
        () => undefined,
      );
    else {
      exchange.current = null;
      setOffer(null);
    }
  }, [signedIn, synced]);

  const step = useCallback(async (force = false) => {
    const state = exchange.current;
    if (!state) return;
    if (busy.current) {
      again.current ||= force;
      return;
    }
    const { playing } = now.current.player;
    const due = playing && Date.now() - written.current >= WRITE_EVERY;
    if (!playing && !unsent.current && document.hidden) return;
    busy.current = true;
    try {
      const there = await fetchListening();
      const { player, tracks } = now.current;
      const here = run.current;
      if (there && there.device !== state.device && here.id && there.from === here.id) {
        // Somebody went on from here on the other device.
        unsent.current = false;
        run.current = { id: "", from: null };
        if (player.playing) {
          player.toggle();
          toast.info(`La musica continua ${onPlace(there.place)}`);
        }
        return;
      }
      // Stopped here while it plays there, or before it did: that one counts.
      if (
        there &&
        there.device !== state.device &&
        !player.playing &&
        here.from !== there.run &&
        (isAlive(there, Date.now()) || there.at > stopped.current)
      )
        unsent.current = false;
      const { current, decks, queue, index } = player;
      if (here.id && current && decks && (due || unsent.current)) {
        const { audio } = decks;
        // While a file is being opened the position is not the one of this song yet.
        if (player.playing && audio.paused) return;
        const cut = cutQueue(queue, index);
        const songs = new Songs(tracks, state.seen, []);
        const refs = cut.tracks.map((t) => songs.refOf(t.id));
        const mine = refs[cut.index];
        if (mine) {
          unsent.current = false;
          const value: Listening = {
            device: state.device,
            place: thisPlace(),
            run: here.id,
            from: here.from,
            playing: player.playing,
            at: player.playing ? Date.now() : stopped.current,
            position: Math.round(audio.currentTime * 10) / 10,
            songs: refs.filter((ref) => ref !== null),
            index: refs.slice(0, cut.index).filter((ref) => ref !== null).length,
            title: current.title,
            artist: current.artist,
          };
          try {
            await writeListening(value);
            written.current = Date.now();
          } catch (error) {
            unsent.current = true;
            throw error;
          }
        }
      }
      if (
        !now.current.player.playing &&
        there &&
        worthOffering(there, state.device, Date.now()) &&
        refused() !== there.run
      )
        setOffer({ listening: there, found: findSongs(there, tracks, state.seen) });
      else setOffer(null);
    } catch {
      // No connection, or the account does not answer: the next time.
    } finally {
      busy.current = false;
      if (again.current) {
        again.current = false;
        void step();
      }
    }
  }, []);

  useEffect(() => {
    if (!signedIn) return;
    const look = () => void step();
    look();
    const timer = setInterval(look, LOOK);
    document.addEventListener("visibilitychange", look);
    window.addEventListener("online", look);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", look);
      window.removeEventListener("online", look);
    };
  }, [signedIn, synced, step]);

  const { playing, current } = player;
  const was = useRef(false);
  useEffect(() => {
    const started = playing && !was.current;
    if (!playing && was.current) stopped.current = Date.now();
    was.current = playing;
    if (started) {
      setOffer(null);
      // Going on from another device has already given this listening its name.
      if (taking.current) taking.current = false;
      else run.current = { id: crypto.randomUUID(), from: null };
    }
    if (!run.current.id) return;
    unsent.current = true;
    const timer = setTimeout(() => void step(true), playing ? SETTLE : 0);
    return () => clearTimeout(timer);
  }, [playing, current?.id, step]);

  const resume = () => {
    if (!offer?.found) return;
    const { listening, found } = offer;
    const length = found.tracks[found.index]!.duration_seconds;
    const at = Math.min(positionNow(listening, Date.now()), Math.max(0, length - 3));
    taking.current = true;
    run.current = { id: crypto.randomUUID(), from: listening.run };
    setOffer(null);
    player.playTracks(found.tracks, found.index, { shuffle: false, at });
  };
  const refuse = () => {
    if (!offer) return;
    try {
      localStorage.setItem(REFUSED, offer.listening.run);
    } catch {
      // It will be offered again.
    }
    setOffer(null);
  };
  return { offer, resume, refuse };
}
export type ListeningOffer = ReturnType<typeof useListening>;
