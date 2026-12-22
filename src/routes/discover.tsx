import { createFileRoute } from "@tanstack/react-router";
import {
  Bookmark,
  BookmarkCheck,
  Compass,
  ExternalLink,
  Loader2,
  MoreVertical,
  Pause,
  Play,
  RefreshCw,
  ThumbsDown,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { EmptyState, ListSkeleton, Page, PageTitle } from "@/components/PageParts";
import { usePlayer } from "@/components/player/PlayerProvider";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useOnline, useTracks } from "@/hooks/use-library";
import { useDiscover } from "@/hooks/use-settings";
import {
  LIST_SIZE,
  makeDiscover,
  ownedKeys,
  previewUrl,
  songKey,
  weekOf,
  type DiscoverState,
  type Suggestion,
} from "@/lib/discover";

export const Route = createFileRoute("/discover")({
  head: () => ({ meta: [{ title: "Scopri — Onda" }] }),
  component: Discover,
});

/** Outlives the page: leaving it does not start the search again. */
let making = false;

const keyOf = (song: Suggestion) => songKey(song.artist, song.title);
const searchText = (song: Suggestion) => encodeURIComponent(`${song.artist} ${song.title}`);

/** Plays the 30 second taste of one song at a time, with the listener's own music paused. */
function usePreview() {
  const player = usePlayer();
  const audio = useRef<HTMLAudioElement | null>(null);
  const [state, setState] = useState<{ id: number; loading: boolean } | null>(null);
  const wanted = useRef<number | null>(null);

  const stop = useCallback(() => {
    wanted.current = null;
    audio.current?.pause();
    setState(null);
  }, []);
  useEffect(() => stop, [stop]);
  // The listener's own music has started again.
  useEffect(() => {
    if (player.playing) stop();
  }, [player.playing, stop]);

  async function toggle(id: number) {
    if (wanted.current === id) {
      stop();
      return;
    }
    audio.current?.pause();
    if (player.playing) player.toggle();
    wanted.current = id;
    setState({ id, loading: true });
    try {
      const url = await previewUrl(id);
      if (wanted.current !== id) return;
      if (!url) {
        stop();
        toast.info(
          "Per questo brano non c'è un assaggio: provalo su YouTube o Spotify dal menu ⋮.",
        );
        return;
      }
      const sound = (audio.current ??= new Audio());
      sound.onended = stop;
      sound.src = url;
      await sound.play();
      if (wanted.current === id) setState({ id, loading: false });
      else sound.pause();
    } catch {
      if (wanted.current !== id) return;
      stop();
      toast.error("Non riesco a far partire l'assaggio. Controlla la connessione e riprova.");
    }
  }

  return { state, toggle };
}

function Discover() {
  const { tracks, isLoading } = useTracks();
  const online = useOnline();
  const [discover, save, ready] = useDiscover();
  const preview = usePreview();
  const [found, setFound] = useState<number | null>(making ? 0 : null);
  const [failed, setFailed] = useState(false);
  const latest = useRef(discover);
  latest.current = discover;

  const week = weekOf(new Date());
  const owned = useMemo(() => ownedKeys(tracks), [tracks]);
  const songs = discover.songs.filter((song) => !owned.has(keyOf(song)));
  const saved = discover.saved.filter((song) => !owned.has(keyOf(song)));

  const make = useCallback(async () => {
    if (making) return;
    making = true;
    setFailed(false);
    setFound(0);
    try {
      const next = await makeDiscover(tracks, latest.current, week, setFound);
      // Songs kept while the list was being made stay.
      await save({ ...next, saved: latest.current.saved });
    } catch {
      setFailed(true);
    } finally {
      making = false;
      setFound(null);
    }
  }, [tracks, week, save]);

  const due = ready && !isLoading && tracks.length > 0 && discover.week !== week;
  useEffect(() => {
    if (due && online && !failed) void make();
  }, [due, online, failed, make]);

  const change = (patch: Partial<DiscoverState>) => void save({ ...latest.current, ...patch });
  const toggleSaved = (song: Suggestion) =>
    change({
      saved: latest.current.saved.some((s) => s.id === song.id)
        ? latest.current.saved.filter((s) => s.id !== song.id)
        : [song, ...latest.current.saved],
    });
  const dismiss = (song: Suggestion) =>
    change({ songs: latest.current.songs.filter((s) => s.id !== song.id) });

  const row = (song: Suggestion, kept: boolean) => {
    const active = preview.state?.id === song.id;
    const isSaved = discover.saved.some((s) => s.id === song.id);
    return (
      <li
        key={song.id}
        className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 rounded-2xl p-2 hover:bg-accent/60"
      >
        <button
          type="button"
          onClick={() => void preview.toggle(song.id)}
          aria-label={`${active ? "Ferma" : "Ascolta un assaggio di"} ${song.title}`}
          className="relative size-14 overflow-hidden rounded-xl bg-muted"
        >
          {song.cover && (
            <img
              src={song.cover}
              alt=""
              loading="lazy"
              width={56}
              height={56}
              className="size-full object-cover"
            />
          )}
          <span className="absolute inset-0 m-auto flex size-8 items-center justify-center rounded-full bg-black/60 text-white [&_svg]:size-4">
            {active && preview.state?.loading ? (
              <Loader2 className="animate-spin" />
            ) : active ? (
              <Pause className="fill-current" />
            ) : (
              <Play className="fill-current" />
            )}
          </span>
        </button>
        <div className="min-w-0">
          <p className="truncate font-medium">{song.title}</p>
          <p className="truncate text-sm text-muted-foreground">{song.artist}</p>
          <p className="truncate text-xs text-primary">
            {song.fresh ? `Perché hai ${song.because}` : "Di un artista che hai già"}
          </p>
        </div>
        <div className="flex">
          <Button
            type="button"
            variant="ghost"
            size="icon-lg"
            aria-pressed={isSaved}
            aria-label={
              isSaved
                ? `Togli ${song.title} dai brani da procurare`
                : `Segna ${song.title} da procurare`
            }
            onClick={() => toggleSaved(song)}
            className={isSaved ? "rounded-full text-primary" : "rounded-full text-muted-foreground"}
          >
            {isSaved ? <BookmarkCheck /> : <Bookmark />}
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-lg"
                aria-label={`Altre azioni per ${song.title}`}
                className="rounded-full text-muted-foreground"
              >
                <MoreVertical />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-60">
              {(
                [
                  ["YouTube", `https://www.youtube.com/results?search_query=${searchText(song)}`],
                  ["Spotify", `https://open.spotify.com/search/${searchText(song)}`],
                  ["Deezer", `https://www.deezer.com/track/${song.id}`],
                ] as const
              ).map(([name, href]) => (
                <DropdownMenuItem key={name} asChild className="min-h-11">
                  <a href={href} target="_blank" rel="noopener noreferrer">
                    <ExternalLink /> Apri su {name}
                  </a>
                </DropdownMenuItem>
              ))}
              {!kept && (
                <DropdownMenuItem className="min-h-11" onSelect={() => dismiss(song)}>
                  <ThumbsDown /> Non mi interessa
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </li>
    );
  };

  return (
    <Page>
      <PageTitle
        title="Scopri"
        subtitle="Brani che non hai, scelti dalla tua libreria"
        {...(songs.length > 0
          ? {
              action: (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  className="rounded-full"
                  disabled={found !== null || !online}
                  onClick={() => void make()}
                >
                  <RefreshCw /> Altri brani
                </Button>
              ),
            }
          : {})}
      />
      {found !== null && (
        <p
          role="status"
          className="mb-4 flex items-center gap-3 rounded-2xl bg-accent px-4 py-3 text-sm"
        >
          <Loader2 aria-hidden className="size-5 animate-spin text-primary" />
          Preparo la tua lista: {found} di {LIST_SIZE} brani. Ci vuole circa un minuto.
        </p>
      )}
      {isLoading || !ready ? (
        <ListSkeleton />
      ) : tracks.length === 0 ? (
        <EmptyState
          icon={<Compass />}
          title="Prima serve la tua musica"
          text="Aggiungi la cartella della musica: da lì scelgo ogni settimana brani nuovi vicini ai tuoi gusti."
        />
      ) : songs.length > 0 ? (
        <>
          <p className="mb-3 text-sm text-muted-foreground">
            Ogni lunedì trovi una lista nuova. Tocca la copertina per un assaggio di 30 secondi.
          </p>
          <ul className="grid gap-1">{songs.map((song) => row(song, false))}</ul>
        </>
      ) : found !== null ? (
        <ListSkeleton />
      ) : (
        <EmptyState
          icon={<Compass />}
          title={online ? "La lista non è pronta" : "Serve una connessione"}
          text={
            online
              ? "Non sono riuscito a trovare brani nuovi in questo momento."
              : "Collegati a internet: preparo la lista e poi la ritrovi qui anche senza rete."
          }
          action={
            <Button
              type="button"
              className="rounded-full"
              disabled={!online}
              onClick={() => void make()}
            >
              <RefreshCw /> Riprova
            </Button>
          }
        />
      )}
      {failed && songs.length > 0 && (
        <p role="status" className="mt-4 text-sm text-muted-foreground">
          La lista nuova non è riuscita: qui trovi ancora quella di prima.
        </p>
      )}
      {saved.length > 0 && (
        <section aria-label="Da procurare" className="mt-10">
          <h2 className="text-xl font-bold">Da procurare</h2>
          <p className="mt-1 mb-3 text-sm text-muted-foreground">
            I brani che hai segnato. Spariscono da qui quando li aggiungi alla libreria.
          </p>
          <ul className="grid gap-1">{saved.map((song) => row(song, true))}</ul>
        </section>
      )}
    </Page>
  );
}
