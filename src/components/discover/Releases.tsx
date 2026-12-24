import { useQueryClient } from "@tanstack/react-query";
import { CalendarHeart, ExternalLink, Heart, Loader2, MoreVertical, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { LovedArtists } from "@/components/discover/LovedArtists";
import { PreviewCover, type Preview } from "@/components/discover/preview";
import { EmptyState, ListSkeleton } from "@/components/PageParts";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useOnline, useTracks } from "@/hooks/use-library";
import { useLovedArtists, useReleases } from "@/hooks/use-settings";
import { setSetting } from "@/lib/db";
import { isLoved, LOVED_ARTISTS, normalizeLoved } from "@/lib/loved-artists";
import {
  dueArtists,
  findReleases,
  releasePreview,
  shownReleases,
  type Release,
  type ReleasesState,
} from "@/lib/releases";
import { cn } from "@/lib/utils";

const KINDS = { album: "Album", ep: "EP", single: "Singolo" } as const;
const DAY = 86_400_000;
const GROUPS = [
  { title: "Questa settimana", days: 7 },
  { title: "Nell’ultimo mese", days: 31 },
  { title: "Negli ultimi mesi", days: Infinity },
] as const;
const day = new Intl.DateTimeFormat("it", { day: "numeric", month: "long", timeZone: "UTC" });

/** The search outlives the page: going elsewhere in the app does not stop it. */
let running: { done: number; total: number } | null = null;
const watchers = new Set<() => void>();
const tell = (next: typeof running) => {
  running = next;
  watchers.forEach((watch) => watch());
};

export function Releases({ preview }: { preview: Preview }) {
  const { tracks, isLoading } = useTracks();
  const online = useOnline();
  const queryClient = useQueryClient();
  const [state, , stateReady] = useReleases();
  const [loved, toggle, lovedReady] = useLovedArtists();
  const ready = stateReady && lovedReady;
  const [choosing, setChoosing] = useState(false);
  const latest = useRef(state);
  latest.current = state;
  const [progress, setProgress] = useState(running);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const watch = () => setProgress(running);
    watchers.add(watch);
    watch();
    return () => void watchers.delete(watch);
  }, []);

  const due = useMemo(() => dueArtists(tracks, state, loved), [tracks, state, loved]);
  const look = useCallback(async () => {
    if (running) return;
    const lovedNow = () => normalizeLoved(queryClient.getQueryData(["settings", LOVED_ARTISTS]));
    const artists = dueArtists(tracks, latest.current, lovedNow());
    if (artists.length === 0) return;
    setFailed(false);
    tell({ done: 0, total: artists.length });
    const keep = async (next: ReleasesState, done: number) => {
      queryClient.setQueryData(["settings", "releases"], next);
      await setSetting("releases", next);
      tell({ done, total: artists.length });
    };
    try {
      await findReleases(
        artists,
        latest.current,
        keep,
        undefined,
        undefined,
        (name) => tracks.filter((t) => t.artist.trim() === name).map((t) => t.album),
        (name) => {
          const hearts = lovedNow();
          return hearts.length === 0 || isLoved(hearts, name);
        },
      );
    } catch {
      setFailed(true);
    } finally {
      tell(null);
    }
  }, [tracks, queryClient]);

  const start = ready && !isLoading && due.length > 0 && online && !failed && !progress;
  useEffect(() => {
    if (start) void look();
  }, [start, look]);

  const items = useMemo(
    () => shownReleases(state.items, tracks, loved),
    [state.items, tracks, loved],
  );
  const groups = useMemo(() => {
    const now = Date.now();
    const left = [...items];
    return GROUPS.map(({ title, days }) => {
      const end = left.findIndex((item) => now - Date.parse(item.date) > days * DAY);
      return { title, items: left.splice(0, end < 0 ? left.length : end) };
    }).filter((group) => group.items.length > 0);
  }, [items]);

  const row = (item: Release) => {
    const text = encodeURIComponent(`${item.artist} ${item.title}`);
    return (
      <li
        key={item.id}
        className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 rounded-2xl p-2 hover:bg-accent/60"
      >
        <PreviewCover
          preview={preview}
          id={`record-${item.id}`}
          find={() => releasePreview(item.id)}
          cover={item.cover}
          title={item.title}
        />
        <div className="min-w-0">
          <p className="truncate font-medium">{item.title}</p>
          <p className="truncate text-sm text-muted-foreground">{item.artist}</p>
          <p className="truncate text-xs text-primary">
            {KINDS[item.kind]} · {day.format(new Date(item.date))}
          </p>
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-lg"
              aria-label={`Apri ${item.title} altrove`}
              className="rounded-full text-muted-foreground"
            >
              <MoreVertical />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-60">
            <DropdownMenuItem className="min-h-11" onClick={() => toggle(item.artist)}>
              <Heart className={cn(isLoved(loved, item.artist) && "fill-current")} />
              <span className="truncate">
                {isLoved(loved, item.artist) ? "Non seguire più" : "Mi piace"} {item.artist}
              </span>
            </DropdownMenuItem>
            {(
              [
                ["YouTube", `https://www.youtube.com/results?search_query=${text}`],
                ["Spotify", `https://open.spotify.com/search/${text}`],
                ["Deezer", `https://www.deezer.com/album/${item.id}`],
              ] as const
            ).map(([name, href]) => (
              <DropdownMenuItem key={name} asChild className="min-h-11">
                <a href={href} target="_blank" rel="noopener noreferrer">
                  <ExternalLink /> Apri su {name}
                </a>
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </li>
    );
  };

  if (isLoading || !ready) return <ListSkeleton />;
  if (tracks.length === 0)
    return (
      <EmptyState
        icon={<CalendarHeart />}
        title="Prima serve la tua musica"
        text="Aggiungi la cartella della musica: qui troverai i dischi nuovi dei tuoi artisti."
      />
    );
  return (
    <>
      {progress && (
        <p
          role="status"
          className="mb-4 flex items-center gap-3 rounded-2xl bg-accent px-4 py-3 text-sm"
        >
          <Loader2 aria-hidden className="size-5 shrink-0 animate-spin text-primary" />
          <span>
            Controllo i tuoi artisti: {progress.done} di {progress.total}. Le novità compaiono qui
            man mano, puoi usare Onda nel frattempo.
          </span>
        </p>
      )}
      <div className="mb-5 rounded-2xl bg-card p-4">
        <p className="text-sm text-pretty text-muted-foreground">
          {loved.length === 0
            ? "Adesso vedi i dischi di tutti i tuoi artisti. Metti il cuore a quelli che ti piacciono e qui restano solo loro."
            : `I dischi degli ultimi quattro mesi ${loved.length === 1 ? "dell’artista" : `dei ${loved.length} artisti`} con il cuore.`}{" "}
          Li controllo una volta a settimana, il venerdì.
        </p>
        <Button
          type="button"
          variant="secondary"
          className="mt-3 min-h-11 rounded-full px-5"
          onClick={() => setChoosing(true)}
        >
          <Heart className={cn(loved.length > 0 && "fill-current text-primary")} />
          {loved.length === 0 ? "Scegli gli artisti" : "Artisti che ti piacciono"}
        </Button>
      </div>
      {choosing && <LovedArtists onClose={() => setChoosing(false)} />}
      {groups.map((group) => (
        <section key={group.title} aria-label={group.title} className="mb-6">
          <h2 className="mb-2 text-xl font-bold">{group.title}</h2>
          <ul className="grid gap-1">{group.items.map(row)}</ul>
        </section>
      ))}
      {items.length === 0 && !progress && (
        <EmptyState
          icon={<CalendarHeart />}
          title={
            due.length === 0
              ? "Nessun disco nuovo"
              : online
                ? "Non sono riuscito a controllare"
                : "Serve una connessione"
          }
          text={
            due.length === 0
              ? loved.length > 0
                ? "Gli artisti con il cuore non hanno pubblicato niente negli ultimi quattro mesi."
                : "I tuoi artisti non hanno pubblicato niente negli ultimi quattro mesi."
              : "Il catalogo non risponde in questo momento. Quello che trovo resta qui anche senza rete."
          }
        />
      )}
      {failed && !progress && (
        <div className="mt-4 flex justify-center">
          <Button
            type="button"
            variant="secondary"
            className="rounded-full"
            disabled={!online}
            onClick={() => void look()}
          >
            <RefreshCw /> Continua il controllo
          </Button>
        </div>
      )}
    </>
  );
}
