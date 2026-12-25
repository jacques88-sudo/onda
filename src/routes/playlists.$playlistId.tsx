import { createFileRoute } from "@tanstack/react-router";
import { Check, ListMusic, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { Cover } from "@/components/Cover";
import { NameDialog } from "@/components/NameDialog";
import { BackLink, CollectionHeader, EmptyState, ListSkeleton, Page } from "@/components/PageParts";
import { PhoneIcon } from "@/components/PhoneIcon";
import { PlaylistCover } from "@/components/PlaylistCover";
import { PlaylistIdeas } from "@/components/PlaylistIdeas";
import { SearchableTracks } from "@/components/SearchableTracks";
import { TempoButton } from "@/components/TempoButton";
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useLibraryActions, usePlaylists, useTracks } from "@/hooks/use-library";
import { albumOf, artistOf, type Playlist, type Track } from "@/lib/music";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/playlists/$playlistId")({
  head: () => ({
    meta: [
      { title: "Playlist — Onda" },
      {
        name: "description",
        content: "Una delle tue playlist su Onda, salvata sul tuo dispositivo.",
      },
      { property: "og:title", content: "Playlist — Onda" },
      { property: "og:description", content: "Ascolta la tua playlist su Onda." },
      { property: "og:type", content: "music.playlist" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: PlaylistPage,
});

function PlaylistPage() {
  const { playlistId } = Route.useParams();
  const navigate = Route.useNavigate();
  const { playlists, isLoading } = usePlaylists();
  const { tracks, isLoading: tracksLoading } = useTracks();
  const actions = useLibraryActions();
  const [renaming, setRenaming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [adding, setAdding] = useState(false);

  const playlist = playlists.find((p) => p.id === playlistId);
  const list = useMemo(() => {
    const byId = new Map(tracks.map((t) => [t.id, t]));
    return (playlist?.trackIds ?? []).flatMap((id) => byId.get(id) ?? []);
  }, [tracks, playlist]);

  return (
    <Page>
      <BackLink to="/playlists" label="Playlist" />
      {isLoading || tracksLoading ? (
        <ListSkeleton />
      ) : !playlist ? (
        <EmptyState
          icon={<ListMusic />}
          title="Playlist non trovata"
          text="Questa playlist non esiste più su questo dispositivo."
        />
      ) : (
        <>
          <CollectionHeader
            cover={<PlaylistCover id={playlist.id} name={playlist.name} tracks={list} />}
            eyebrow="Playlist"
            title={playlist.name}
            tracks={list}
          >
            <Button
              type="button"
              variant="secondary"
              size="lg"
              className="rounded-full px-5"
              onClick={() => setAdding(true)}
            >
              <Plus /> Aggiungi brani
            </Button>
            {list.length > 2 && (
              <TempoButton
                tracks={list}
                onOrder={(sorted) => {
                  const before = playlist.trackIds;
                  void actions
                    .orderPlaylist(
                      playlist.id,
                      sorted.map((t) => t.id),
                    )
                    .then((ok) => {
                      if (!ok) return;
                      toast.success("In ordine di ritmo, dal più lento al più veloce", {
                        action: {
                          label: "Annulla",
                          onClick: () => void actions.orderPlaylist(playlist.id, before),
                        },
                      });
                    });
                }}
              />
            )}
            <PhoneIcon kind="playlist" id={playlist.id} name={playlist.name} tracks={list} />
            <Button
              type="button"
              variant="ghost"
              size="icon-lg"
              aria-label="Rinomina playlist"
              className="rounded-full"
              onClick={() => setRenaming(true)}
            >
              <Pencil />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-lg"
              aria-label="Elimina playlist"
              className="rounded-full"
              onClick={() => setDeleting(true)}
            >
              <Trash2 />
            </Button>
          </CollectionHeader>

          {list.length === 0 ? (
            <EmptyState
              icon={<ListMusic />}
              title="Questa playlist è vuota"
              text={
                tracks.length === 0
                  ? "Aggiungi prima dei brani alla libreria, poi mettili qui."
                  : "Scegli i brani dalla tua libreria per iniziare ad ascoltare."
              }
              action={
                tracks.length > 0 ? (
                  <Button type="button" className="rounded-full" onClick={() => setAdding(true)}>
                    <Plus /> Aggiungi brani
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <>
              <SearchableTracks tracks={list} playlistId={playlist.id} />
              <PlaylistIdeas key={playlist.id} playlist={playlist} tracks={list} library={tracks} />
            </>
          )}

          <AddTracksDialog
            open={adding}
            onOpenChange={setAdding}
            playlist={playlist}
            tracks={tracks}
          />

          <NameDialog
            open={renaming}
            onOpenChange={setRenaming}
            title="Rinomina playlist"
            description="Scegli un nuovo nome per questa playlist."
            initial={playlist.name}
            confirmLabel="Salva"
            onSubmit={(name) => actions.renamePlaylist(playlist.id, name)}
          />

          <AlertDialog open={deleting} onOpenChange={setDeleting}>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Eliminare "{playlist.name}"?</AlertDialogTitle>
                <AlertDialogDescription>
                  La playlist viene eliminata. I brani restano nella tua libreria.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Annulla</AlertDialogCancel>
                <AlertDialogAction
                  className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                  onClick={async () => {
                    if (await actions.deletePlaylist(playlist.id))
                      await navigate({ to: "/playlists" });
                  }}
                >
                  Elimina
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </>
      )}
    </Page>
  );
}

function AddTracksDialog({
  open,
  onOpenChange,
  playlist,
  tracks,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  playlist: Playlist;
  tracks: Track[];
}) {
  const actions = useLibraryActions();
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState<Set<string>>(new Set());

  const available = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return tracks.filter(
      (t) =>
        !playlist.trackIds.includes(t.id) &&
        (!needle || `${t.title} ${t.artist} ${t.album}`.toLowerCase().includes(needle)),
    );
  }, [tracks, playlist.trackIds, q]);

  const close = (value: boolean) => {
    if (!value) {
      setPicked(new Set());
      setQ("");
    }
    onOpenChange(value);
  };

  const toggle = (id: string) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="flex max-h-[85dvh] flex-col sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Aggiungi brani</DialogTitle>
          <DialogDescription>Scegli i brani da mettere in "{playlist.name}".</DialogDescription>
        </DialogHeader>
        <div className="relative">
          <Search
            aria-hidden
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Cerca nella libreria"
            aria-label="Cerca nella libreria"
            className="pl-9"
          />
        </div>
        <ul className="-mx-2 min-h-24 flex-1 overflow-y-auto">
          {available.length === 0 && (
            <li className="px-2 py-8 text-center text-sm text-muted-foreground">
              {q ? "Nessun brano trovato." : "Tutti i tuoi brani sono già in questa playlist."}
            </li>
          )}
          {available.map((track) => {
            const on = picked.has(track.id);
            return (
              <li key={track.id}>
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={on}
                  onClick={() => toggle(track.id)}
                  className="flex w-full items-center gap-3 rounded-xl p-2 text-left transition-colors hover:bg-accent/60 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <Cover coverId={track.cover_id} seed={albumOf(track)} className="size-10" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{track.title}</span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {artistOf(track)}
                    </span>
                  </span>
                  <span
                    aria-hidden
                    className={cn(
                      "flex size-6 shrink-0 items-center justify-center rounded-full border",
                      on ? "border-primary bg-primary text-primary-foreground" : "border-input",
                    )}
                  >
                    {on && <Check className="size-4" />}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={() => close(false)}>
            Annulla
          </Button>
          <Button
            type="button"
            disabled={picked.size === 0}
            onClick={async () => {
              await actions.addToPlaylist(playlist, [...picked]);
              close(false);
            }}
          >
            {picked.size > 0 ? `Aggiungi ${picked.size}` : "Aggiungi"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
