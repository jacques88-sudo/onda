import { createFileRoute } from "@tanstack/react-router";
import { ListMusic, SlidersHorizontal, Trash2 } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { BackLink, CollectionHeader, EmptyState, ListSkeleton, Page } from "@/components/PageParts";
import { SmartEditor } from "@/components/SmartEditor";
import { PhoneIcon } from "@/components/PhoneIcon";
import { PlaylistCover } from "@/components/PlaylistCover";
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
import { useLibraryActions, usePlays, useTracks } from "@/hooks/use-library";
import { useSmartPlaylists } from "@/hooks/use-settings";
import type { Track } from "@/lib/music";
import { songKey } from "@/lib/discover";
import { describeSmart, smartTracks, type Order } from "@/lib/smart";

export const Route = createFileRoute("/playlists/smart/$smartId")({
  head: () => ({ meta: [{ title: "Playlist intelligente — Onda" }] }),
  component: SmartPage,
});

const NONE: Track[] = [];

function SmartPage() {
  const { smartId } = Route.useParams();
  const navigate = Route.useNavigate();
  const { tracks, isLoading } = useTracks();
  const plays = usePlays();
  const actions = useLibraryActions();
  const [playlists, save, ready] = useSmartPlaylists();
  const latest = useRef(playlists);
  latest.current = playlists;
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const playlist = playlists.find((p) => p.id === smartId);

  // The list stays still while it is being heard; it is made again when the page opens.
  const [opened] = useState(() => Date.now());
  const [heardSoFar, setHeardSoFar] = useState(plays);
  if (heardSoFar.length === 0 && plays.length > 0) setHeardSoFar(plays);
  const list = useMemo(
    () => (playlist ? smartTracks(playlist, tracks, heardSoFar, opened) : NONE),
    [playlist, tracks, heardSoFar, opened],
  );

  return (
    <Page>
      <BackLink to="/playlists" label="Playlist" />
      {isLoading || !ready ? (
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
            eyebrow="Playlist intelligente"
            title={playlist.name}
            {...(playlist.name === describeSmart(playlist)
              ? {}
              : { subtitle: describeSmart(playlist) })}
            tracks={list}
          >
            <Button
              type="button"
              variant="secondary"
              size="lg"
              className="rounded-full px-5"
              onClick={() => setEditing(true)}
            >
              <SlidersHorizontal /> Regole
            </Button>
            {playlist.order === "tempo" ? (
              <TempoButton key="listening" tracks={list} auto />
            ) : (
              list.length > 2 && (
                <TempoButton
                  key="order"
                  tracks={list}
                  onOrder={() => {
                    const order = (next: Order) =>
                      save(
                        latest.current.map((p) =>
                          p.id === playlist.id ? { ...p, order: next } : p,
                        ),
                      );
                    void order("tempo");
                    toast.success("In ordine di ritmo, dal più lento al più veloce", {
                      action: {
                        label: "Annulla",
                        onClick: () => void order(playlist.order),
                      },
                    });
                  }}
                />
              )
            )}
            <PhoneIcon kind="smart" id={playlist.id} name={playlist.name} tracks={list} />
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
              title="Adesso nessun brano"
              text="Nessun brano segue tutte le regole in questo momento. Cambiale, oppure torna più avanti."
            />
          ) : (
            <SearchableTracks
              tracks={list}
              onExclude={(track) => {
                const excluded = [...playlist.excluded, songKey(track.artist, track.title)];
                const without = (keys: string[]) =>
                  save(
                    latest.current.map((p) =>
                      p.id === playlist.id ? { ...p, excluded: keys } : p,
                    ),
                  );
                void without(excluded);
                toast.success(`“${track.title}” non è più in ${playlist.name}`, {
                  action: { label: "Annulla", onClick: () => void without(playlist.excluded) },
                });
              }}
            />
          )}
          {editing && (
            <SmartEditor
              initial={playlist}
              onClose={() => setEditing(false)}
              onSave={(next) => {
                setEditing(false);
                void save(playlists.map((p) => (p.id === next.id ? next : p)));
              }}
            />
          )}
          <AlertDialog open={deleting} onOpenChange={setDeleting}>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Eliminare "{playlist.name}"?</AlertDialogTitle>
                <AlertDialogDescription>
                  Vengono eliminate solo le regole. I brani restano nella tua libreria.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Annulla</AlertDialogCancel>
                <AlertDialogAction
                  className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                  onClick={async () => {
                    await save(playlists.filter((p) => p.id !== playlist.id));
                    await actions.forgetPlaylistCover(playlist.id);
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
