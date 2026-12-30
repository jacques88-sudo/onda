import { createFileRoute, Link } from "@tanstack/react-router";
import { Compass, Loader2, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { FromMac } from "@/components/discover/FromMac";
import { ListenAllButton, ListenAllPanel, useListenAll } from "@/components/discover/ListenAll";
import { usePreview, type Preview } from "@/components/discover/preview";
import { Releases } from "@/components/discover/Releases";
import { SongRow } from "@/components/discover/SongRow";
import { Tastes } from "@/components/discover/Tastes";
import { ToSpotify } from "@/components/discover/ToSpotify";
import { Wanted } from "@/components/discover/Wanted";
import { EmptyState, ListSkeleton, Page, PageTitle } from "@/components/PageParts";
import { Button } from "@/components/ui/button";
import { useHistory, useOnline, useTracks } from "@/hooks/use-library";
import { useDiscover } from "@/hooks/use-settings";
import {
  LIST_SIZE,
  listensByArtist,
  makeDiscover,
  ownedKeys,
  songKey,
  weekOf,
  type DiscoverState,
  type Suggestion,
} from "@/lib/discover";
import { takesFromMac } from "@/lib/native";
import { cn } from "@/lib/utils";
import { addTies, fetchWeekly, receiveWeekly } from "@/lib/weekly";
import { knownArtists, whyHere } from "@/lib/why";

export const Route = createFileRoute("/discover")({
  validateSearch: (search: Record<string, unknown>): { tab?: "news" | "wanted" | "mac" } =>
    search["tab"] === "news" || search["tab"] === "wanted" || search["tab"] === "mac"
      ? { tab: search["tab"] }
      : {},
  head: () => ({ meta: [{ title: "Scopri — Onda" }] }),
  component: Discover,
});

/** Outlives the page: leaving it does not start the search again. */
let making = false;

const keyOf = (song: Suggestion) => songKey(song.artist, song.title);

const TABS = { songs: "Brani per te", news: "Novità", wanted: "Da avere", mac: "Dal Mac" } as const;

function Discover() {
  const { tab } = Route.useSearch();
  const preview = usePreview();
  const { stop } = preview;
  useEffect(() => stop, [tab, stop]);
  // Only the Android app can take songs from the computer.
  const tabs = (["songs", "news", "wanted", "mac"] as const).filter(
    (id) => id !== "mac" || takesFromMac || tab === "mac",
  );
  return (
    <Page>
      <PageTitle
        title="Scopri"
        subtitle={
          tab === "news"
            ? "Dischi nuovi dei tuoi artisti"
            : tab === "wanted"
              ? "I brani che vorresti nella tua libreria"
              : tab === "mac"
                ? "Quelli che scarichi vanno in Music/Onda"
                : "Brani che non hai, scelti da libreria e ascolti"
        }
      />
      <nav aria-label="Scopri" className="mb-5 flex rounded-full bg-muted p-1">
        {tabs.map((id) => (
          <Link
            key={id}
            to="/discover"
            search={id === "songs" ? {} : { tab: id }}
            replace
            aria-current={(tab ?? "songs") === id ? "page" : undefined}
            className={cn(
              "flex min-h-10 grow basis-0 items-center justify-center rounded-full px-1 text-sm font-semibold whitespace-nowrap focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
              (tab ?? "songs") === id
                ? "bg-card text-foreground shadow-sm"
                : "text-muted-foreground",
            )}
          >
            {TABS[id]}
          </Link>
        ))}
      </nav>
      {tab === "news" ? (
        <Releases preview={preview} />
      ) : tab === "wanted" ? (
        <Wanted preview={preview} />
      ) : tab === "mac" ? (
        <FromMac />
      ) : (
        <SongsForYou preview={preview} />
      )}
    </Page>
  );
}

function SongsForYou({ preview }: { preview: Preview }) {
  const { tracks, isLoading } = useTracks();
  const online = useOnline();
  const listening = useListenAll(preview);
  const [discover, save, ready] = useDiscover();
  const [found, setFound] = useState<number | null>(making ? 0 : null);
  const [failed, setFailed] = useState(false);
  const latest = useRef(discover);
  latest.current = discover;

  const week = weekOf(new Date());
  const owned = useMemo(() => ownedKeys(tracks), [tracks]);
  const known = useMemo(() => knownArtists(tracks), [tracks]);
  const history = useHistory();
  const listens = useMemo(() => listensByArtist(tracks, history), [tracks, history]);
  // Kept aside, so that a new listen does not start anything again.
  const heard = useRef(listens);
  heard.current = listens;
  const songs = discover.songs.filter((song) => !owned.has(keyOf(song)));

  /** The list that comes ready made when there is one, or else one made here. */
  const make = useCallback(
    async (own = false) => {
      if (making) return;
      making = true;
      setFailed(false);
      setFound(0);
      try {
        const list = own ? null : await fetchWeekly();
        const ready = list?.week === week ? list : null;
        const next = ready
          ? await receiveWeekly(ready, tracks, latest.current, setFound)
          : await makeDiscover(
              tracks,
              latest.current,
              week,
              setFound,
              undefined,
              undefined,
              heard.current,
            );
        // Songs kept while the list was being made stay.
        await save({ ...next, saved: latest.current.saved });
      } catch {
        setFailed(true);
      } finally {
        making = false;
        setFound(null);
      }
    },
    [tracks, week, save],
  );

  const due = ready && !isLoading && tracks.length > 0 && discover.week !== week;
  useEffect(() => {
    if (due && online && !failed) void make();
  }, [due, online, failed, make]);

  // The ready made list may come after Onda has made its own: it takes its place, once.
  const missing = ready && !isLoading && tracks.length > 0 && !due && discover.received !== week;
  useEffect(() => {
    if (!missing || !online) return;
    let live = true;
    void fetchWeekly().then((list) => {
      if (live && list?.week === week) void make();
    });
    return () => {
      live = false;
    };
  }, [missing, online, week, make]);

  // A list received before its reasons were published gets them now.
  const untold =
    ready && discover.received === week && songs.length > 0 && !songs.some((song) => song.ties);
  useEffect(() => {
    if (!untold || !online) return;
    let live = true;
    void fetchWeekly().then((list) => {
      if (!live || making || list?.week !== week) return;
      const next = addTies(latest.current.songs, list);
      if (next !== latest.current.songs) void save({ ...latest.current, songs: next });
    });
    return () => {
      live = false;
    };
  }, [untold, online, week, save]);

  const change = (patch: Partial<DiscoverState>) => void save({ ...latest.current, ...patch });
  const toggleSaved = (song: Suggestion) =>
    change({
      saved: latest.current.saved.some((s) => s.id === song.id)
        ? latest.current.saved.filter((s) => s.id !== song.id)
        : [song, ...latest.current.saved],
    });
  const dismiss = (song: Suggestion) =>
    change({ songs: latest.current.songs.filter((s) => s.id !== song.id) });

  return (
    <>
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
          <ListenAllPanel listening={listening} />
          <p className="mb-3 text-sm text-muted-foreground">
            Ogni lunedì trovi una lista nuova. Tocca la copertina per un assaggio di 30 secondi.
          </p>
          <div className="mb-3 flex flex-wrap gap-2">
            <ListenAllButton listening={listening} songs={songs} />
            <Tastes
              tracks={tracks}
              listens={listens}
              value={discover.tastes ?? []}
              disabled={found !== null || !online}
              onSave={(tastes) => {
                latest.current = { ...latest.current, tastes };
                void save(latest.current).then(() => make(true));
              }}
            />
            <ToSpotify songs={songs} />
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="rounded-full"
              disabled={found !== null || !online}
              onClick={() => void make(true)}
            >
              <RefreshCw /> Altri brani
            </Button>
          </div>
          <ul className="grid gap-1">
            {songs.map((song) => (
              <SongRow
                key={song.id}
                song={song}
                note={whyHere(song, known, listens)}
                saved={discover.saved.some((s) => s.id === song.id)}
                preview={preview}
                onToggle={() => toggleSaved(song)}
                onDismiss={() => dismiss(song)}
              />
            ))}
          </ul>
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
    </>
  );
}
