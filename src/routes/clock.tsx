import { createFileRoute, Link } from "@tanstack/react-router";
import { ChevronLeft, Maximize, Pause, Play, SkipBack, SkipForward, Square } from "lucide-react";
import { useEffect, useMemo, useState, useSyncExternalStore, type CSSProperties } from "react";

import { toast } from "sonner";

import { ClockFace } from "@/components/ClockFace";
import { usePlayer } from "@/components/player/PlayerProvider";
import { Button } from "@/components/ui/button";
import {
  canFloat,
  clockWindow,
  closeClockWindow,
  onClockWindow,
  openClockWindow,
} from "@/lib/clock-window";
import { useAwake, useClock } from "@/hooks/use-clock";
import { useCoverColor } from "@/hooks/use-cover-color";
import { useTracks } from "@/hooks/use-library";
import { useSetting } from "@/hooks/use-settings";
import { CLOCK_KEY, clockSongs, nextSong, normalizeClock, timeLabel, waitLabel } from "@/lib/clock";
import { canHaveDeskClock, joinDeskClock } from "@/lib/desk-clock";
import { getTrackFile } from "@/lib/folder";
import { artistOf } from "@/lib/music";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/clock")({
  head: () => ({ meta: [{ title: "Orologio — Onda" }] }),
  component: ClockPage,
});

/** The minute it is, drawn again only when it changes. */
function useMinute(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => {
      const fresh = new Date();
      setNow((old) => (old.getMinutes() === fresh.getMinutes() ? old : fresh));
    }, 250);
    return () => clearInterval(timer);
  }, []);
  return now;
}

function skyAt(hour: number): string {
  if (hour < 5 || hour >= 22) return "var(--violet)";
  if (hour < 7 || (hour >= 17 && hour < 20)) return "var(--orange)";
  if (hour >= 20) return "var(--magenta)";
  return "var(--ck-day)";
}

function ClockPage() {
  const { tracks, isLoading } = useTracks();
  const songs = useMemo(() => clockSongs(tracks), [tracks]);
  const [raw, save] = useSetting(CLOCK_KEY);
  const settings = useMemo(() => normalizeClock(raw), [raw]);
  const { on, quiet } = settings;
  const { current, playing, toggle, stop: stopMusic, next: skip, prev } = usePlayer();
  const { clip, start, stop } = useClock(songs, settings);
  const now = useMinute();
  useAwake(on);
  const floating = useSyncExternalStore(onClockWindow, clockWindow) !== null;
  const color = useCoverColor(clip?.song.track.cover_id);

  const next = nextSong(songs, now, quiet);
  const minute = now.getHours() * 60 + now.getMinutes();
  // The next ones first.
  const list = useMemo(() => {
    const wait = (at: number) => (at - minute + 1439) % 1440;
    return [...songs].sort((a, b) => wait(a.minute) - wait(b.minute));
  }, [songs, minute]);
  const minutes = useMemo(() => [...new Set(songs.map((song) => song.minute % 720))], [songs]);
  const titles = new Set(songs.map((song) => song.track.id)).size;
  const times = new Set(songs.map((song) => song.minute)).size;

  const turnOn = () => {
    void save({ ...settings, on: !on });
    // This tap is what lets the browser ask for the folder, before the first song is due.
    if (!on && next) void getTrackFile(next.song.track, true).catch(() => undefined);
  };
  useEffect(
    () => () => {
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    },
    [],
  );

  return (
    <div
      className="ck-page"
      style={
        { "--ck-c": clip ? (color?.accent ?? skyAt(0)) : skyAt(now.getHours()) } as CSSProperties
      }
    >
      <div className="ck-corner">
        <Link
          to="/"
          aria-label="Chiudi l'orologio"
          className="flex size-11 items-center justify-center rounded-full hover:bg-accent"
        >
          <ChevronLeft className="size-6" />
        </Link>
        {document.fullscreenEnabled && (
          <Button
            variant="ghost"
            size="icon"
            className="size-11 rounded-full"
            aria-label="Schermo intero"
            onClick={() =>
              void (
                document.fullscreenElement
                  ? document.exitFullscreen()
                  : document.documentElement.requestFullscreen()
              ).catch(() => undefined)
            }
          >
            <Maximize className="size-5" />
          </Button>
        )}
      </div>
      <ClockFace clip={clip} minutes={minutes} />
      <section className="ck-side" aria-label="Le canzoni dell'orologio">
        <div className="ck-now">
          <h1>{clip ? `“${clip.song.words}”` : timeLabel(minute)}</h1>
          <p>
            {clip ? (
              <>
                <b>{clip.song.track.title}</b> di {artistOf(clip.song.track)}
                {clip.song.track.year ? `, ${clip.song.track.year}` : ""}
              </>
            ) : next ? (
              <>
                Prossima canzone {waitLabel(next.left)}: <b>{next.song.track.title}</b> di{" "}
                {artistOf(next.song.track)}
              </>
            ) : isLoading ? null : (
              "Nella tua libreria non trovo canzoni che dicono l'ora."
            )}
          </p>
        </div>
        {current && (
          <div className="ck-keys" role="group" aria-label="La musica di Onda">
            <p>
              <b>{current.title}</b>
              <span>{artistOf(current)}</span>
            </p>
            <Button variant="ghost" size="icon" aria-label="Precedente" onClick={() => prev()}>
              <SkipBack className="fill-current" />
            </Button>
            <Button size="icon" aria-label={playing ? "Pausa" : "Riproduci"} onClick={toggle}>
              {playing ? <Pause className="fill-current" /> : <Play className="fill-current" />}
            </Button>
            <Button variant="ghost" size="icon" aria-label="Stop" onClick={stopMusic}>
              <Square className="fill-current" />
            </Button>
            <Button variant="ghost" size="icon" aria-label="Successivo" onClick={skip}>
              <SkipForward className="fill-current" />
            </Button>
          </div>
        )}
        {songs.length > 0 && (
          <>
            <div className="flex flex-wrap gap-2.5 pb-4">
              {clip && (
                <Button className="h-11 rounded-full px-5" onClick={stop}>
                  {clip.tried ? "Torna all'ora vera" : "Ferma"}
                </Button>
              )}
              <Button
                variant={on ? "secondary" : "default"}
                className="h-11 rounded-full px-5"
                onClick={turnOn}
              >
                {on ? "Spegni" : "Accendi"}
              </Button>
              <Button
                variant="secondary"
                aria-pressed={quiet}
                className={cn(
                  "h-11 rounded-full px-5",
                  quiet && "bg-foreground text-background hover:bg-foreground/90",
                )}
                onClick={() => void save({ ...settings, quiet: !quiet })}
              >
                Silenzio dalle 23 alle 8
              </Button>
              {canFloat() && (
                <Button
                  variant="secondary"
                  className="h-11 rounded-full px-5"
                  onClick={() =>
                    floating
                      ? closeClockWindow()
                      : void openClockWindow().catch(() =>
                          toast.error("Il browser non ha aperto la finestrella."),
                        )
                  }
                >
                  {floating ? "Chiudi la finestrella" : "Finestrella"}
                </Button>
              )}
              {canHaveDeskClock() && (
                <Button
                  variant="secondary"
                  className="h-11 rounded-full px-5"
                  onClick={() =>
                    void joinDeskClock().then(
                      () => toast.success("L'orologio sulla scrivania è collegato a Onda."),
                      () =>
                        toast.error("Non trovo l'orologio sulla scrivania.", {
                          description:
                            "Apri l'app Orologio di Onda e, se il browser chiede il permesso, premi Consenti.",
                        }),
                    )
                  }
                >
                  Sulla scrivania
                </Button>
              )}
            </div>
            <p className="pb-4 text-sm text-foreground/80" role="status">
              {!on
                ? "Spento. Accendilo e le canzoni partono alla loro ora."
                : playing
                  ? "Stai ascoltando musica: l'orologio non la interrompe."
                  : "Acceso. Suona finché questa pagina resta aperta davanti a te."}
            </p>
            <h2>
              {titles === 1 ? "1 canzone" : `${titles} canzoni`},{" "}
              {times === 1 ? "1 orario" : `${times} orari`}
            </h2>
            <ol className="ck-list" tabIndex={0} aria-label="Canzoni e orari">
              {list.map((song) => {
                const now = clip?.song === song;
                const upcoming = !clip && next?.song === song;
                return (
                  <li key={`${song.minute} ${song.track.id}`}>
                    <button
                      type="button"
                      aria-current={now || undefined}
                      onClick={() => {
                        start(song, true);
                        // On a phone the list is below the record.
                        scrollTo({ top: 0, behavior: "smooth" });
                      }}
                    >
                      <time>{timeLabel(song.minute)}</time>
                      <span>
                        <b>{song.track.title}</b>
                        <small>
                          {artistOf(song.track)} · {song.words}
                        </small>
                      </span>
                      <i data-marked={now || upcoming}>
                        {now ? "Adesso" : upcoming ? "Prossima" : "Prova"}
                      </i>
                    </button>
                  </li>
                );
              })}
            </ol>
          </>
        )}
      </section>
    </div>
  );
}
