import { useQuery } from "@tanstack/react-query";
import { Loader2, MicVocal } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { usePlayer } from "@/components/player/PlayerProvider";
import { Button } from "@/components/ui/button";
import { useOnlineLyrics } from "@/hooks/use-settings";
import { getLyrics, lineAt, LyricsOfflineError, type Lyrics } from "@/lib/lyrics";
import { cn } from "@/lib/utils";

/** How long the words stay where the listener scrolled them. */
const HANDS_OFF = 3500;

function Message({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="grid flex-1 content-center justify-items-center gap-4 px-4 text-center">
      <MicVocal aria-hidden className="size-8 text-muted-foreground" />
      <p className="max-w-64 text-pretty text-muted-foreground">{children}</p>
      {action}
    </div>
  );
}

function TimedLyrics({ lyrics }: { lyrics: Lyrics }) {
  const { decks, seek, playing } = usePlayer();
  const [now, setNow] = useState(-1);
  const box = useRef<HTMLDivElement>(null);
  const touched = useRef(0);
  const { lines } = lyrics;

  useEffect(() => {
    if (!decks) return;
    // A touch early, so the line is already lit when the voice comes in.
    const read = () => setNow(lineAt(lines, decks.audio.currentTime + 0.15));
    read();
    const timer = setInterval(read, 100);
    return () => clearInterval(timer);
  }, [decks, lines]);

  /* Whoever is reading does not touch the screen: it stays on until the words are closed. */
  useEffect(() => {
    if (!playing || !("wakeLock" in navigator)) return;
    let live = true;
    let lock: WakeLockSentinel | undefined;
    const hold = () => {
      if (document.visibilityState !== "visible") return;
      navigator.wakeLock.request("screen").then(
        (taken) => {
          if (live) lock = taken;
          else void taken.release();
        },
        () => undefined,
      );
    };
    hold();
    document.addEventListener("visibilitychange", hold);
    return () => {
      live = false;
      document.removeEventListener("visibilitychange", hold);
      void lock?.release();
    };
  }, [playing]);

  const first = useRef(true);
  useEffect(() => {
    const view = box.current;
    if (!view || Date.now() - touched.current < HANDS_OFF) return;
    const line = view.querySelector<HTMLElement>(`[data-line="${Math.max(0, now)}"]`);
    if (!line) return;
    const calm = first.current || matchMedia("(prefers-reduced-motion: reduce)").matches;
    first.current = false;
    view.scrollTo({
      top: line.offsetTop - view.clientHeight * 0.38,
      behavior: calm ? "instant" : "smooth",
    });
  }, [now]);

  const hold = () => {
    touched.current = Date.now();
  };
  return (
    <div
      ref={box}
      onTouchMove={hold}
      onWheel={hold}
      className="lyrics-view relative min-h-0 flex-1 overflow-y-auto overscroll-contain"
    >
      <ol className="grid gap-1 pt-6 pb-[45%]">
        {lines.map((line, i) => (
          <li key={i} data-line={i}>
            <button
              type="button"
              aria-current={i === now ? "true" : undefined}
              onClick={() => {
                touched.current = 0;
                seek(line.at);
              }}
              className={cn(
                "lyrics-line block w-full rounded-lg py-1.5 text-left text-2xl leading-snug font-bold text-balance focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
                i === now ? "opacity-100" : i < now ? "opacity-35" : "opacity-50",
              )}
            >
              {line.text || "♪"}
            </button>
          </li>
        ))}
      </ol>
    </div>
  );
}

/** The words of the song being heard, in place of the record. */
export function LyricsPanel() {
  const { current } = usePlayer();
  const [online, setOnline] = useOnlineLyrics();
  const { data, error, isLoading, refetch } = useQuery({
    queryKey: ["lyrics", current?.id, current?.title, current?.artist, online],
    queryFn: () => (current ? getLyrics(current, online) : null),
    enabled: current !== null,
    staleTime: Infinity,
    networkMode: "always",
    retry: false,
  });

  let body: ReactNode;
  if (isLoading)
    body = (
      <div role="status" className="grid flex-1 place-content-center">
        <Loader2 aria-label="Cerco il testo" className="size-7 animate-spin text-primary" />
      </div>
    );
  else if (error)
    body = (
      <Message
        action={
          <Button
            type="button"
            variant="secondary"
            className="rounded-full"
            onClick={() => void refetch()}
          >
            Riprova
          </Button>
        }
      >
        {error instanceof LyricsOfflineError
          ? "Non riesco a raggiungere l’archivio dei testi. Controlla la connessione."
          : "Non riesco a leggere il testo di questo brano."}
      </Message>
    );
  else if (data && data.lines.length > 0) body = <TimedLyrics key={current?.id} lyrics={data} />;
  else if (data?.plain)
    body = (
      <div
        key={current?.id}
        className="lyrics-view min-h-0 flex-1 overflow-y-auto overscroll-contain"
      >
        <p className="pt-6 text-sm text-muted-foreground">
          Per questo brano c’è solo il testo, senza i tempi.
        </p>
        <p className="pt-3 pb-10 text-lg leading-relaxed whitespace-pre-line">{data.plain}</p>
      </div>
    );
  else if (data?.instrumental) body = <Message>Questo brano è solo musica, senza parole.</Message>;
  else if (!online)
    body = (
      <Message
        action={
          <Button type="button" className="rounded-full" onClick={() => void setOnline(true)}>
            Cerca i testi online
          </Button>
        }
      >
        Nel file non c’è il testo e la ricerca online è spenta.
      </Message>
    );
  else body = <Message>Nessuno ha ancora scritto il testo di questo brano.</Message>;

  return (
    <section aria-label="Testo del brano" className="flex min-h-0 flex-1 flex-col">
      {body}
      {data?.from === "lrclib" && !data.instrumental && (
        <p className="pt-2 text-center text-xs text-muted-foreground">Testo da LRCLIB</p>
      )}
    </section>
  );
}
