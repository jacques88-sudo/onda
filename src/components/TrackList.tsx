import {
  CheckCheck,
  Heart,
  ImageDown,
  ListEnd,
  ListMusic,
  ListPlus,
  ListStart,
  ListX,
  MoreVertical,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";

import { Cover, Equalizer } from "@/components/Cover";
import { NameDialog } from "@/components/NameDialog";
import { usePlayer } from "@/components/player/PlayerProvider";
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
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useLibraryActions, usePlaylists, useTracks } from "@/hooks/use-library";
import { albumOf, artistOf, parseGenreInput, type Track } from "@/lib/music";
import { formatDuration } from "@/lib/queue";
import { cn } from "@/lib/utils";

const PAGE = 80;

/** A year typed by the listener: empty means none, anything implausible is refused. */
function readYear(value: string): number | null | undefined {
  if (!value.trim()) return null;
  const year = Number(value);
  return Number.isInteger(year) && year >= 1000 && year <= 2100 ? year : undefined;
}

interface TrackListProps {
  tracks: Track[];
  /** Show the position in the list instead of the cover (album pages). */
  numbered?: boolean;
  /** When set, the menu offers to take the track out of this playlist. */
  playlistId?: string;
  /** Draw each track as a card with a larger cover (artist and album pages). */
  cards?: boolean;
  /** What starts playing when this list shows only a part of a longer one. */
  queue?: Track[];
}

export function TrackList({ tracks, numbered = false, playlistId, cards = false, queue }: TrackListProps) {
  const player = usePlayer();
  const actions = useLibraryActions();
  const { playlists } = usePlaylists();
  const { tracks: library } = useTracks();
  const [editing, setEditing] = useState<Track | null>(null);
  const [deleting, setDeleting] = useState<Track | null>(null);
  const [newPlaylistFor, setNewPlaylistFor] = useState<Track | null>(null);
  /** Ids ticked for a change to several tracks at once; null outside that mode. */
  const [selected, setSelected] = useState<Set<string> | null>(null);
  const [bulkEditing, setBulkEditing] = useState(false);
  // Long libraries are drawn a screenful at a time, so thousands of tracks open at once.
  const [limit, setLimit] = useState(PAGE);
  const more = useRef<HTMLDivElement>(null);
  const total = tracks.length;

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

  const toggleSelected = (id: string) =>
    setSelected((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  return (
    <>
      {selected && (
        <div
          role="region"
          aria-label="Selezione di più brani"
          className="sticky top-2 z-20 mb-2 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-2xl border border-border bg-popover p-2 pl-4 shadow-lg"
        >
          <p className="truncate text-sm font-semibold">
            {selected.size === 1 ? "1 selezionato" : `${selected.size} selezionati`}
          </p>
          <div className="flex items-center gap-1">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="rounded-full"
              onClick={() => setSelected(new Set(tracks.map((t) => t.id)))}
            >
              Tutti
            </Button>
            <Button
              type="button"
              size="sm"
              className="rounded-full"
              disabled={selected.size === 0}
              onClick={() => setBulkEditing(true)}
            >
              <Pencil /> Modifica
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="rounded-full"
              onClick={() => setSelected(null)}
            >
              Fine
            </Button>
          </div>
        </div>
      )}
      <ul className={cards ? "track-cards" : "track-library -mx-2"}>
        {tracks.slice(0, limit).map((track, i) => {
          const isCurrent = player.current?.id === track.id;
          if (selected) {
            const ticked = selected.has(track.id);
            return (
              <li key={track.id} className="row-lazy rounded-lg hover:bg-accent/60">
                <label className="grid cursor-pointer grid-cols-[auto_minmax(0,1fr)] items-center gap-3 p-2 pl-3">
                  <Checkbox
                    checked={ticked}
                    onCheckedChange={() => toggleSelected(track.id)}
                    aria-label={`Seleziona ${track.title}`}
                    className="size-5"
                  />
                  <span className="flex min-w-0 items-center gap-3">
                    <Cover coverId={track.cover_id} seed={albumOf(track)} className="size-11" />
                    <span className="min-w-0">
                      <span className="block truncate text-[15px] font-medium">{track.title}</span>
                      <span className="block truncate text-sm text-muted-foreground">
                        {artistOf(track)}
                        {track.album.trim() ? ` · ${track.album}` : ""}
                      </span>
                    </span>
                  </span>
                </label>
              </li>
            );
          }
          return (
            <li
              key={track.id}
              className={cn(
                "row-lazy group grid grid-cols-[minmax(0,1fr)_auto] items-center rounded-lg transition-colors hover:bg-accent/60",
                isCurrent && "bg-accent/50",
              )}
            >
              <button
                type="button"
                onClick={() =>
                  isCurrent
                    ? player.toggle()
                    : queue
                      ? player.playTracks(queue, Math.max(0, queue.findIndex((t) => t.id === track.id)))
                      : player.playTracks(tracks, i)
                }
                className="flex min-w-0 items-center gap-3 rounded-xl p-2 text-left focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
              >
                {numbered ? (
                  <span className="flex w-8 shrink-0 justify-center text-sm tabular-nums text-muted-foreground">
                    {isCurrent ? <Equalizer active={player.playing} /> : (track.track_no ?? i + 1)}
                  </span>
                ) : (
                  <span className="relative shrink-0">
                    <Cover coverId={track.cover_id} seed={albumOf(track)} className={cards ? "size-14 rounded-xl" : "size-11"} />
                    {isCurrent && (
                      <span className="absolute inset-0 flex items-center justify-center rounded-lg bg-background/70">
                        <Equalizer active={player.playing} />
                      </span>
                    )}
                  </span>
                )}
                <span className="min-w-0 flex-1">
                  <span
                    className={cn(
                      "block truncate text-[15px] font-medium",
                      isCurrent && "text-primary",
                    )}
                  >
                    {track.title}
                  </span>
                  <span className="block truncate text-sm text-muted-foreground">
                    {artistOf(track)}
                    {!numbered && track.album.trim() ? ` · ${track.album}` : ""}
                  </span>
                </span>
                <span className={cn("shrink-0 pr-1 text-sm tabular-nums text-muted-foreground", !cards && "hidden sm:block")}>
                  {formatDuration(track.duration_seconds)}
                </span>
              </button>

              <div className="flex shrink-0 items-center pr-1">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={track.liked ? "Togli dai preferiti" : "Aggiungi ai preferiti"}
                  aria-pressed={track.liked}
                  onClick={() => void actions.toggleLike(track)}
                  className={cn(
                    "hidden rounded-full sm:inline-flex",
                    track.liked ? "text-primary" : "text-muted-foreground",
                  )}
                >
                  <Heart className={cn(track.liked && "fill-current")} />
                </Button>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-lg"
                      aria-label={`Altre azioni per ${track.title}`}
                      className="rounded-full text-muted-foreground"
                    >
                      <MoreVertical />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-60">
                    <DropdownMenuItem onSelect={() => player.playNext(track)}>
                      <ListStart /> Riproduci dopo
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => player.addToQueue(track)}>
                      <ListEnd /> Aggiungi alla coda
                    </DropdownMenuItem>
                    <DropdownMenuSub>
                      <DropdownMenuSubTrigger className="gap-2 [&_svg]:size-4">
                        <ListPlus /> Aggiungi a playlist
                      </DropdownMenuSubTrigger>
                      <DropdownMenuSubContent className="max-h-72 w-52 overflow-y-auto">
                        <DropdownMenuItem onSelect={() => setNewPlaylistFor(track)}>
                          <Plus /> Nuova playlist
                        </DropdownMenuItem>
                        {playlists.length > 0 && <DropdownMenuSeparator />}
                        {playlists.map((p) => (
                          <DropdownMenuItem
                            key={p.id}
                            onSelect={() => void actions.addToPlaylist(p, [track.id])}
                          >
                            <ListMusic /> <span className="truncate">{p.name}</span>
                          </DropdownMenuItem>
                        ))}
                      </DropdownMenuSubContent>
                    </DropdownMenuSub>
                    <DropdownMenuItem onSelect={() => void actions.toggleLike(track)}>
                      <Heart className={cn(track.liked && "fill-current")} />
                      {track.liked ? "Togli dai preferiti" : "Aggiungi ai preferiti"}
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onSelect={() => setEditing(track)}>
                      <Pencil /> Modifica informazioni
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => setSelected(new Set([track.id]))}>
                      <CheckCheck /> Seleziona più brani
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => void actions.searchCover(track, library)}>
                      <ImageDown /> Cerca copertina online
                    </DropdownMenuItem>
                    {playlistId && (
                      <DropdownMenuItem
                        onSelect={() => void actions.removeFromPlaylist(playlistId, track.id)}
                      >
                        <ListX /> Togli dalla playlist
                      </DropdownMenuItem>
                    )}
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      onSelect={() => setDeleting(track)}
                      className="text-destructive focus:text-destructive"
                    >
                      <Trash2 /> Togli dalla libreria
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </li>
          );
        })}
      </ul>
      {limit < total && <div ref={more} aria-hidden className="h-10" />}

      <EditTrackDialog track={editing} onClose={() => setEditing(null)} />
      <BulkEditDialog
        ids={bulkEditing && selected ? [...selected] : null}
        onClose={(saved) => {
          setBulkEditing(false);
          if (saved) setSelected(null);
        }}
      />

      <NameDialog
        open={newPlaylistFor !== null}
        onOpenChange={(open) => !open && setNewPlaylistFor(null)}
        title="Nuova playlist"
        description={
          newPlaylistFor ? `"${newPlaylistFor.title}" verrà aggiunto subito.` : "Dai un nome alla playlist."
        }
        confirmLabel="Crea"
        onSubmit={(name) =>
          actions.createPlaylist(name, newPlaylistFor ? [newPlaylistFor.id] : [])
        }
      />

      <AlertDialog open={deleting !== null} onOpenChange={(open) => !open && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Togliere questo brano?</AlertDialogTitle>
            <AlertDialogDescription>
              "{deleting?.title}" verrà tolto da Onda e da tutte le playlist. Il file originale non
              viene toccato.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annulla</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => deleting && void actions.deleteTrack(deleting)}
            >
              Togli
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

function EditTrackDialog({ track, onClose }: { track: Track | null; onClose: () => void }) {
  const actions = useLibraryActions();
  const [title, setTitle] = useState("");
  const [artist, setArtist] = useState("");
  const [album, setAlbum] = useState("");
  const [genres, setGenres] = useState("");
  const [year, setYear] = useState("");
  const [busy, setBusy] = useState(false);
  const parsedYear = readYear(year);

  useEffect(() => {
    if (!track) return;
    setYear(track.year ? String(track.year) : "");
    setTitle(track.title);
    setArtist(track.artist);
    setAlbum(track.album);
    setGenres((track.genres ?? []).join("; "));
  }, [track]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!track || !title.trim() || parsedYear === undefined) return;
    setBusy(true);
    const saved = await actions.updateTrack(track.id, {
      title: title.trim().slice(0, 300),
      artist: artist.trim().slice(0, 300),
      album: album.trim().slice(0, 300),
      genres: parseGenreInput(genres),
      year: parsedYear,
    });
    setBusy(false);
    if (saved) onClose();
  }

  return (
    <Dialog open={track !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submit} className="grid gap-5">
          <DialogHeader>
            <DialogTitle>Modifica informazioni</DialogTitle>
            <DialogDescription>
              Correggi titolo, artista, album, anno e genere. Le modifiche restano sul dispositivo,
              senza cambiare il file originale.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4">
            <div className="grid gap-2">
              <Label htmlFor="track-title">Titolo</Label>
              <Input
                id="track-title"
                value={title}
                maxLength={300}
                required
                onChange={(e) => setTitle(e.target.value)}
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="track-artist">Artista</Label>
              <Input
                id="track-artist"
                value={artist}
                maxLength={300}
                onChange={(e) => setArtist(e.target.value)}
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="track-album">Album</Label>
              <Input
                id="track-album"
                value={album}
                maxLength={300}
                onChange={(e) => setAlbum(e.target.value)}
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="track-year">Anno</Label>
              <Input
                id="track-year"
                value={year}
                inputMode="numeric"
                maxLength={4}
                placeholder="Es. 1984"
                aria-invalid={parsedYear === undefined}
                onChange={(e) => setYear(e.target.value)}
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="track-genres">Genere musicale</Label>
              <Input
                id="track-genres"
                value={genres}
                maxLength={1200}
                placeholder="Es. Rock; Pop"
                aria-describedby="track-genres-help"
                onChange={(e) => setGenres(e.target.value)}
              />
              <p id="track-genres-help" className="text-sm text-muted-foreground">
                Separa più generi con un punto e virgola. Lascia vuoto per togliere il genere.
              </p>
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>
              Annulla
            </Button>
            <Button type="submit" disabled={busy || !title.trim() || parsedYear === undefined}>
              Salva
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Changes artist, album, year or genre on every ticked track; empty fields are left as they are. */
function BulkEditDialog({ ids, onClose }: { ids: string[] | null; onClose: (saved: boolean) => void }) {
  const actions = useLibraryActions();
  const [artist, setArtist] = useState("");
  const [album, setAlbum] = useState("");
  const [genres, setGenres] = useState("");
  const [year, setYear] = useState("");
  const [busy, setBusy] = useState(false);
  const open = ids !== null;
  const parsedYear = readYear(year);

  useEffect(() => {
    if (!open) return;
    setYear("");
    setArtist("");
    setAlbum("");
    setGenres("");
  }, [open]);

  const parsedGenres = parseGenreInput(genres);
  const nothing =
    parsedYear === undefined ||
    (!artist.trim() && !album.trim() && parsedGenres.length === 0 && parsedYear === null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!ids || nothing) return;
    setBusy(true);
    const saved = await actions.updateTracks(ids, {
      ...(artist.trim() ? { artist: artist.trim().slice(0, 300) } : {}),
      ...(album.trim() ? { album: album.trim().slice(0, 300) } : {}),
      ...(parsedGenres.length > 0 ? { genres: parsedGenres } : {}),
      ...(typeof parsedYear === "number" ? { year: parsedYear } : {}),
    });
    setBusy(false);
    if (saved) onClose(true);
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose(false)}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submit} className="grid gap-5">
          <DialogHeader>
            <DialogTitle>
              {ids?.length === 1 ? "Modifica 1 brano" : `Modifica ${ids?.length ?? 0} brani`}
            </DialogTitle>
            <DialogDescription>
              Scrivi solo quello che vuoi cambiare: i campi lasciati vuoti restano come sono.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4">
            <div className="grid gap-2">
              <Label htmlFor="bulk-artist">Artista</Label>
              <Input id="bulk-artist" value={artist} maxLength={300} onChange={(e) => setArtist(e.target.value)} />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="bulk-album">Album</Label>
              <Input id="bulk-album" value={album} maxLength={300} onChange={(e) => setAlbum(e.target.value)} />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="bulk-year">Anno</Label>
              <Input
                id="bulk-year"
                value={year}
                inputMode="numeric"
                maxLength={4}
                placeholder="Es. 1984"
                aria-invalid={parsedYear === undefined}
                onChange={(e) => setYear(e.target.value)}
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="bulk-genres">Genere musicale</Label>
              <Input
                id="bulk-genres"
                value={genres}
                maxLength={1200}
                placeholder="Es. Rock; Pop"
                onChange={(e) => setGenres(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onClose(false)}>
              Annulla
            </Button>
            <Button type="submit" disabled={busy || nothing}>
              Salva
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
