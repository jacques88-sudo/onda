import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Check, Download, Loader2, MonitorDown, RefreshCw, RotateCw, X } from "lucide-react";
import { memo, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";

import { MAC_TROUBLES } from "@/components/MacCard";
import { EmptyState, ListSkeleton } from "@/components/PageParts";
import { SearchField } from "@/components/SearchField";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { useTracks } from "@/hooks/use-library";
import { norm } from "@/lib/lookup";
import {
  likelyOnPhone,
  listMacSongs,
  MacError,
  onPhone,
  stopSongs,
  takeSongs,
  useComing,
  useMac,
  type Coming,
  type MacSong,
} from "@/lib/mac";
import { countLabel, sizeLabel } from "@/lib/music";
import { macUrl } from "@/lib/native";
import { cn } from "@/lib/utils";

/** Songs drawn at first; the others come while scrolling. */
const PAGE = 60;
/** More than these at once are asked about first. */
const MANY = 30;

const Row = memo(function Row({
  song,
  here,
  twin,
  coming,
}: {
  song: MacSong;
  here: boolean;
  /** Title of a song of the phone that looks like this one, written differently. */
  twin: string;
  coming: Coming | undefined;
}) {
  const state = here ? "done" : coming?.state;
  const part = Math.round((coming?.part ?? 0) * 100);
  return (
    <li className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 rounded-2xl p-2 [contain-intrinsic-size:auto_4.5rem] [content-visibility:auto]">
      <span className="relative flex size-14 items-center justify-center overflow-hidden rounded-lg bg-muted">
        <MonitorDown aria-hidden className="size-5 text-muted-foreground" />
        {song.cover && (
          <img
            src={macUrl(`cover/${encodeURIComponent(song.cover)}`)}
            alt=""
            loading="lazy"
            decoding="async"
            className="absolute inset-0 size-full object-cover"
            onError={(event) => (event.currentTarget.hidden = true)}
          />
        )}
      </span>
      <div className="min-w-0">
        <p className="truncate font-medium">{song.title}</p>
        <p className="truncate text-sm text-muted-foreground">
          {[song.artist, song.album].filter(Boolean).join(" · ")}
        </p>
        {twin && state === undefined && (
          <p className="text-xs text-pretty text-muted-foreground">Forse ce l'hai già: {twin}</p>
        )}
        {state === "failed" && <p className="text-xs text-destructive">Non è arrivato, riprova</p>}
        {state === "taken" && (
          <p className="text-xs text-muted-foreground">
            In Music/Onda c'è già un altro file con questo nome
          </p>
        )}
      </div>
      {state === "done" ? (
        <span className="flex size-11 items-center justify-center text-primary">
          <Check aria-hidden className="size-5" />
          <span className="sr-only">Sul telefono</span>
        </span>
      ) : state === "waiting" || state === "busy" ? (
        <span className="flex size-11 items-center justify-center text-xs font-semibold tabular-nums">
          {part > 0 ? (
            `${part}%`
          ) : (
            <Loader2 aria-label="In attesa" className="size-5 animate-spin text-muted-foreground" />
          )}
        </span>
      ) : (
        <Button
          type="button"
          variant="ghost"
          size="icon-lg"
          className="rounded-full text-primary"
          aria-label={`Scarica ${song.title}`}
          onClick={() => takeSongs([song])}
        >
          {state === "failed" ? <RotateCw /> : <Download />}
        </Button>
      )}
    </li>
  );
});

/** What is on the listener's computer and can be brought here. */
export function FromMac() {
  const mac = useMac();
  return mac ? (
    <Songs key={mac.address + mac.user} of={`${mac.user} ${mac.address}`} />
  ) : (
    <EmptyState
      icon={<MonitorDown />}
      title="Prima collega il Mac"
      text="Servono l'app Android di Onda e, sul computer, Navidrome acceso."
      action={
        <Button asChild className="rounded-full">
          <Link to="/settings">Apri le impostazioni</Link>
        </Button>
      }
    />
  );
}

function Songs({ of }: { of: string }) {
  const { tracks, isLoading } = useTracks();
  const coming = useComing();
  const { data, error, isFetching, refetch } = useQuery({
    queryKey: ["mac-songs", of],
    queryFn: listMacSongs,
    staleTime: 60_000,
    retry: false,
    networkMode: "always",
  });
  const [all, setAll] = useState(false);
  const [asking, setAsking] = useState(false);
  const [q, setQ] = useState("");
  const [limit, setLimit] = useState(PAGE);
  const words = useDeferredValue(norm(q));

  const has = useMemo(() => onPhone(tracks), [tracks]);
  const twinOf = useMemo(() => likelyOnPhone(tracks), [tracks]);
  const songs = useMemo(
    () =>
      (data ?? []).map((song) => {
        const here = has(song);
        return { song, here, twin: here ? "" : twinOf(song) };
      }),
    [data, has, twinOf],
  );
  const missing = useMemo(() => songs.filter(({ here }) => !here), [songs]);
  // Songs just taken stay in sight until the page is left.
  const kept = useRef(new Set<string>());
  for (const id of coming.keys()) kept.current.add(id);
  const shown = useMemo(() => {
    const parts = words.split(" ").filter(Boolean);
    return songs.filter(({ song, here }) => {
      if (!all && here && !kept.current.has(song.id)) return false;
      const text = norm(`${song.artist} ${song.title} ${song.album}`);
      return parts.every((part) => text.includes(part));
    });
  }, [songs, all, words]);

  const more = useRef<HTMLDivElement>(null);
  const total = shown.length;
  useEffect(() => {
    const node = more.current;
    if (!node || limit >= total) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) setLimit((n) => n + PAGE);
      },
      { rootMargin: "800px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [limit, total]);

  if (isLoading || (!data && isFetching)) return <ListSkeleton />;
  if (!data) {
    return (
      <EmptyState
        icon={<MonitorDown />}
        title="Il Mac non risponde"
        text={MAC_TROUBLES[error instanceof MacError ? error.why : "away"]}
        action={
          <Button type="button" className="rounded-full" onClick={() => void refetch()}>
            <RefreshCw /> Riprova
          </Button>
        }
      />
    );
  }

  const onTheWay = [...coming.values()].filter(
    ({ state }) => state === "waiting" || state === "busy",
  ).length;
  const takeable = shown.filter(({ song, here, twin }) => {
    const state = coming.get(song.id)?.state;
    return !here && !twin && (state === undefined || state === "failed");
  });
  const twins = shown.filter(({ song, twin }) => twin && !coming.has(song.id)).length;
  const size = sizeLabel(takeable.reduce((sum, { song }) => sum + song.size_bytes, 0));
  const takeAll = () => takeSongs(takeable.map(({ song }) => song));

  return (
    <>
      <div
        role="group"
        aria-label="Quali brani"
        className="mb-4 grid grid-cols-2 rounded-full bg-muted p-1"
      >
        {(
          [
            [false, `Da scaricare (${missing.length})`],
            [true, `Tutti (${songs.length})`],
          ] as const
        ).map(([value, label]) => (
          <button
            key={label}
            type="button"
            aria-pressed={all === value}
            onClick={() => {
              setAll(value);
              setLimit(PAGE);
            }}
            className={cn(
              "flex min-h-10 items-center justify-center rounded-full text-sm font-semibold focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
              all === value ? "bg-card text-foreground shadow-sm" : "text-muted-foreground",
            )}
          >
            {label}
          </button>
        ))}
      </div>
      <SearchField value={q} onChange={setQ} label="Cerca sul Mac" />
      {error && (
        <p role="status" className="mb-3 text-sm text-pretty text-muted-foreground">
          {MAC_TROUBLES[error instanceof MacError ? error.why : "away"]} Questo è l'elenco di prima.
        </p>
      )}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {onTheWay > 0 ? (
          <Button type="button" variant="secondary" className="rounded-full" onClick={stopSongs}>
            <X /> Ferma ({onTheWay})
          </Button>
        ) : (
          takeable.length > 1 && (
            <Button
              type="button"
              className="rounded-full"
              onClick={() => (takeable.length > MANY ? setAsking(true) : takeAll())}
            >
              <Download /> Scarica {countLabel(takeable.length)}
            </Button>
          )
        )}
        <Button
          type="button"
          variant="secondary"
          className="rounded-full"
          disabled={isFetching}
          onClick={() => void refetch()}
        >
          <RefreshCw className={isFetching ? "animate-spin" : undefined} /> Aggiorna
        </Button>
      </div>
      {onTheWay > 0 && (
        <p role="status" className="mb-3 text-sm text-muted-foreground">
          Tieni Onda aperta finché i brani non sono arrivati.
        </p>
      )}
      {twins > 0 && takeable.length > 1 && (
        <p className="mb-3 text-sm text-pretty text-muted-foreground">
          {twins === 1
            ? "1 brano forse è già sul telefono: scaricalo solo se vuoi."
            : `${twins} brani forse sono già sul telefono: non li scarico con gli altri.`}
        </p>
      )}
      {total === 0 ? (
        <EmptyState
          icon={<Check />}
          title={words ? "Nessun brano trovato" : "Hai già tutto"}
          text={
            words
              ? "Prova con altre parole, o guarda in Tutti."
              : "I brani del Mac sono già su questo telefono."
          }
        />
      ) : (
        <ul className="grid gap-1">
          {shown.slice(0, limit).map(({ song, here, twin }) => (
            <Row key={song.id} song={song} here={here} twin={twin} coming={coming.get(song.id)} />
          ))}
        </ul>
      )}
      {total > limit && <div ref={more} aria-hidden className="h-1" />}
      <AlertDialog open={asking} onOpenChange={setAsking}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Scarico {countLabel(takeable.length)}?</AlertDialogTitle>
            <AlertDialogDescription>
              Occupano {size} sul telefono. Fuori casa usano i dati della SIM.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annulla</AlertDialogCancel>
            <AlertDialogAction onClick={takeAll}>Scarica</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
