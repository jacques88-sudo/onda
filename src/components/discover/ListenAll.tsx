import { KeyRound, Loader2, Pause, Play, SkipBack, SkipForward, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import type { Preview } from "@/components/discover/preview";
import { YouTubeKey } from "@/components/discover/YouTubeKey";
import { usePlayer } from "@/components/player/PlayerProvider";
import { Button } from "@/components/ui/button";
import { useSetting } from "@/hooks/use-settings";
import { previewUrl, type Suggestion } from "@/lib/discover";
import {
  ENDED,
  findVideo,
  KEY_SETTING,
  normalizeVideos,
  PAUSED,
  PLAYING,
  VIDEOS_SETTING,
  videoKey,
  YouTubeError,
  youTubeApi,
  type YouTubePlayer,
} from "@/lib/youtube";
import { cn } from "@/lib/utils";

type How = "searching" | "video" | "taste";

const TROUBLE = {
  key: "YouTube non accetta più la tua chiave: per ora ascolti gli assaggi.",
  quota: "Le ricerche di oggi su YouTube sono finite: per ora ascolti gli assaggi.",
  network: "YouTube non risponde: per ora ascolti gli assaggi.",
} as const;

/**
 * Plays a list of songs the listener does not have, one after the other: whole and with their
 * video when there is a YouTube key, or else the 30 second tastes. YouTube wants its player in
 * sight, so the video stops when the screen goes off or Onda is left.
 */
export function useListenAll(preview: Preview) {
  const player = usePlayer();
  const [rawKey, saveKey] = useSetting(KEY_SETTING);
  const [rawVideos, saveVideos, videosReady] = useSetting(VIDEOS_SETTING);
  const key = typeof rawKey === "string" ? rawKey : "";

  const [list, setList] = useState<readonly Suggestion[] | null>(null);
  const [at, setAt] = useState(0);
  const [how, setHowState] = useState<How>("searching");
  const [paused, setPaused] = useState(false);

  const place = useRef<HTMLDivElement>(null);
  const video = useRef<YouTubePlayer | null>(null);
  const sound = useRef<HTMLAudioElement | null>(null);
  /** Goes up at every change of song: answers that come late are for another one. */
  const turn = useRef(0);
  const now = useRef<{ list: readonly Suggestion[]; at: number; how: How } | null>(null);
  /** YouTube has given trouble: only tastes until the list is started again. */
  const onlyTastes = useRef(false);
  /** Paused, also while the song was still being looked for. */
  const held = useRef(false);
  /** Songs in a row that did not play in any way. */
  const silent = useRef(0);

  const latest = useRef({ key, player, rawVideos, videosReady });
  latest.current = { key, player, rawVideos, videosReady };

  const setHow = (next: How) => {
    if (now.current) now.current.how = next;
    setHowState(next);
  };
  const quietOwn = () => {
    if (latest.current.player.playing) latest.current.player.toggle();
  };

  const close = useCallback(() => {
    turn.current++;
    now.current = null;
    sound.current?.pause();
    video.current?.destroy();
    video.current = null;
    setList(null);
  }, []);
  useEffect(() => close, [close]);

  async function videoOf(song: Suggestion): Promise<string> {
    const name = videoKey(song);
    const known = normalizeVideos(latest.current.rawVideos)[name];
    if (known) return known.id;
    const id = await findVideo(song, latest.current.key);
    const videos = {
      ...normalizeVideos(latest.current.rawVideos),
      [name]: { id, at: Date.now() },
    };
    latest.current.rawVideos = videos;
    await saveVideos(videos);
    return id;
  }

  async function showVideo(id: string, mine: number) {
    const api = await youTubeApi();
    // The box of the video has to be on the page, and in sight, before it starts.
    await new Promise((done) => setTimeout(done));
    if (turn.current !== mine || !place.current) return;
    if (video.current) {
      video.current.loadVideoById(id);
      return;
    }
    const spot = document.createElement("div");
    place.current.replaceChildren(spot);
    // A page of YouTube that never opens gives no error of its own.
    const late = setTimeout(() => {
      if (video.current === made && now.current?.how === "video") go.current(now.current.at, true);
    }, 15_000);
    const made = new api.Player(spot, {
      videoId: id,
      width: "100%",
      height: "100%",
      playerVars: {
        autoplay: held.current ? 0 : 1,
        playsinline: 1,
        rel: 0,
        origin: location.origin,
      },
      events: {
        onReady: () => {
          clearTimeout(late);
          // Another song may have been asked for while this one was getting ready.
          if (now.current?.how === "video" && !held.current) made.playVideo();
        },
        onStateChange: ({ data }) => {
          if (video.current !== made || now.current?.how !== "video") return;
          if (data === PLAYING) {
            silent.current = 0;
            held.current = false;
            quietOwn();
            setPaused(false);
          } else if (data === PAUSED) setPaused(true);
          else if (data === ENDED) go.current(now.current.at + 1);
        },
        // Gone, or not allowed outside YouTube: at least a taste of it.
        onError: () => {
          if (video.current === made && now.current?.how === "video")
            go.current(now.current.at, true);
        },
      },
    });
    video.current = made;
  }

  async function taste(song: Suggestion, mine: number): Promise<boolean> {
    try {
      const url = song.id > 0 ? await previewUrl(song.id) : null;
      if (turn.current !== mine) return true;
      if (!url) return false;
      const audio = (sound.current ??= new Audio());
      audio.onended = () => now.current && go.current(now.current.at + 1);
      audio.onplay = () => setPaused(false);
      audio.onpause = () => {
        if (now.current?.how === "taste") setPaused(true);
      };
      audio.src = url;
      if (held.current) return true;
      await audio.play();
      silent.current = 0;
      return true;
    } catch {
      return turn.current !== mine;
    }
  }

  const go = useRef<(to: number, tasteOnly?: boolean) => void>(() => undefined);
  go.current = (to, tasteOnly = false) => {
    const songs = now.current?.list;
    if (!songs) return;
    const song = songs[to];
    if (!song) {
      close();
      if (to > 0) toast.success("Hai ascoltato tutta la lista.");
      return;
    }
    const mine = ++turn.current;
    now.current = { list: songs, at: to, how: "searching" };
    sound.current?.pause();
    sound.current?.removeAttribute("src");
    video.current?.pauseVideo();
    setAt(to);
    setHow("searching");
    held.current = false;
    setPaused(false);
    void (async () => {
      if (latest.current.key && !tasteOnly && !onlyTastes.current && !document.hidden) {
        try {
          const id = await videoOf(song);
          if (turn.current !== mine) return;
          if (id && !document.hidden) {
            setHow("video");
            await showVideo(id, mine);
            return;
          }
        } catch (error) {
          if (turn.current !== mine) return;
          onlyTastes.current = true;
          // Asks for a new one, from the button below the song.
          if (error instanceof YouTubeError && error.reason === "key") void saveKey("");
          toast.info(TROUBLE[error instanceof YouTubeError ? error.reason : "network"]);
        }
      }
      // Taken away and not only hidden: on some phones a hidden video leaves marks on the page.
      video.current?.destroy();
      video.current = null;
      setHow("taste");
      if (await taste(song, mine)) return;
      silent.current++;
      if (silent.current >= Math.min(5, songs.length)) {
        close();
        toast.error("Non riesco a far partire i brani. Controlla la connessione e riprova.");
      } else go.current(to + 1);
    })();
  };

  const start = (songs: readonly Suggestion[], from = 0) => {
    preview.stop();
    quietOwn();
    onlyTastes.current = false;
    silent.current = 0;
    now.current = { list: songs, at: from, how: "searching" };
    setList(songs);
    go.current(from);
  };

  const pause = useCallback(() => {
    if (!now.current) return;
    held.current = true;
    setPaused(true);
    if (now.current?.how === "video") video.current?.pauseVideo();
    else sound.current?.pause();
  }, []);
  const toggle = () => {
    if (!paused) {
      pause();
      return;
    }
    preview.stop();
    quietOwn();
    held.current = false;
    setPaused(false);
    if (how === "video") video.current?.playVideo();
    // Without a sound yet, the song starts as soon as it is found.
    else if (sound.current?.src) void sound.current.play().catch(() => undefined);
  };

  // One music at a time: the listener's own, the taste of one song, or this list.
  const other = player.playing || preview.state !== null;
  useEffect(() => {
    if (other) pause();
  }, [other, pause]);

  useEffect(() => {
    const away = () => {
      if (document.hidden && now.current?.how === "video") pause();
    };
    document.addEventListener("visibilitychange", away);
    return () => document.removeEventListener("visibilitychange", away);
  }, [pause]);

  return {
    list,
    at,
    how,
    paused,
    place,
    hasKey: key !== "",
    ready: videosReady,
    start,
    toggle,
    pause,
    close,
    go: (to: number) => go.current(to),
    saveKey: async (next: string) => {
      latest.current.key = next;
      await saveKey(next);
    },
  };
}

export type Listening = ReturnType<typeof useListenAll>;

export function ListenAllButton({
  listening,
  songs,
}: {
  listening: Listening;
  songs: readonly Suggestion[];
}) {
  return (
    <Button
      type="button"
      size="sm"
      className="h-10 rounded-full text-sm"
      disabled={!listening.ready}
      onClick={() => listening.start(songs)}
    >
      <Play className="fill-current" /> Ascolta tutti
    </Button>
  );
}

/** What is playing now, always in sight above the list. */
export function ListenAllPanel({ listening }: { listening: Listening }) {
  const [asking, setAsking] = useState(false);
  const { list, at, how, paused, place, hasKey } = listening;
  const song = list?.[at];
  return (
    <>
      {list && song && (
        <section
          aria-label="Ascolto della lista"
          className="sticky top-[calc(env(safe-area-inset-top)+0.5rem)] z-20 mb-4 overflow-hidden rounded-2xl border border-border bg-card shadow-lg"
        >
          <div
            ref={place}
            className={cn(
              "aspect-video min-h-[200px] w-full bg-black",
              how !== "video" && "hidden",
              "[&>iframe]:block [&>iframe]:size-full",
            )}
          />
          <div className="flex items-center gap-1 py-2 pr-1 pl-3">
            <div className="mr-1 min-w-0 flex-1" aria-live="polite">
              <p className="truncate font-semibold">{song.title}</p>
              <p className="truncate text-sm text-muted-foreground">{song.artist}</p>
              <p className="truncate text-xs text-muted-foreground">
                {at + 1} di {list.length}
                {how === "taste" && ", assaggio"}
              </p>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon-lg"
              className="rounded-full"
              aria-label="Brano prima"
              disabled={at === 0}
              onClick={() => listening.go(at - 1)}
            >
              <SkipBack className="fill-current" />
            </Button>
            <Button
              type="button"
              size="icon-lg"
              className="rounded-full"
              aria-label={paused ? "Riprendi" : "Pausa"}
              disabled={how === "searching"}
              onClick={listening.toggle}
            >
              {how === "searching" ? (
                <Loader2 className="animate-spin" />
              ) : paused ? (
                <Play className="fill-current" />
              ) : (
                <Pause className="fill-current" />
              )}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-lg"
              className="rounded-full"
              aria-label="Brano dopo"
              onClick={() => listening.go(at + 1)}
            >
              <SkipForward className="fill-current" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-lg"
              className="rounded-full text-muted-foreground"
              aria-label="Chiudi l'ascolto della lista"
              onClick={listening.close}
            >
              <X />
            </Button>
          </div>
          {!hasKey && (
            <button
              type="button"
              className="flex min-h-11 w-full items-center justify-center gap-2 border-t border-border px-3 text-sm font-semibold text-primary"
              onClick={() => {
                listening.pause();
                setAsking(true);
              }}
            >
              <KeyRound aria-hidden className="size-4" /> Sono assaggi: vuoi i brani interi?
            </button>
          )}
        </section>
      )}
      <YouTubeKey
        open={asking}
        onOpenChange={setAsking}
        onSave={async (key) => {
          await listening.saveKey(key);
          if (list) listening.start(list, at);
        }}
      />
    </>
  );
}
