import { createFileRoute } from "@tanstack/react-router";
import { Check, Folder, ListPlus, Pencil, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { NameDialog } from "@/components/NameDialog";
import { BackLink, EmptyState, ListSkeleton, Page, PageTitle } from "@/components/PageParts";
import { PlaylistRow, SmartRow } from "@/components/PlaylistRows";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { usePlaylists } from "@/hooks/use-library";
import { usePlaylistFolders, useSmartPlaylists } from "@/hooks/use-settings";
import { fillFolder, playlistsLabel } from "@/lib/playlist-folders";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/playlists/folder/$folderId")({
  head: () => ({ meta: [{ title: "Cartella di playlist — Onda" }] }),
  component: FolderPage,
});

function FolderPage() {
  const { folderId } = Route.useParams();
  const navigate = Route.useNavigate();
  const { playlists, isLoading } = usePlaylists();
  const [smart, , smartReady] = useSmartPlaylists();
  const [folders, save, ready] = usePlaylistFolders();
  const [renaming, setRenaming] = useState(false);
  const [picked, setPicked] = useState<string[] | null>(null);
  const folder = folders.find((f) => f.id === folderId);
  const all = [...playlists, ...smart];
  const inside = all.filter((p) => folder?.playlists.includes(p.id));
  const choose = () => setPicked(inside.map((p) => p.id));

  if (isLoading || !ready || !smartReady)
    return (
      <Page>
        <ListSkeleton />
      </Page>
    );
  return (
    <Page>
      <BackLink to="/playlists" label="Playlist" />
      {!folder ? (
        <EmptyState
          icon={<Folder />}
          title="Cartella non trovata"
          text="Questa cartella non esiste più su questo dispositivo."
        />
      ) : (
        <>
          <PageTitle title={folder.name} subtitle={playlistsLabel(inside.length)} />
          <div className="mb-5 flex flex-wrap gap-2">
            {all.length > 0 && inside.length > 0 && (
              <Button type="button" variant="secondary" className="rounded-full" onClick={choose}>
                <ListPlus /> Scegli le playlist
              </Button>
            )}
            <Button
              type="button"
              variant="ghost"
              size="icon-lg"
              className="rounded-full"
              aria-label="Rinomina cartella"
              onClick={() => setRenaming(true)}
            >
              <Pencil />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-lg"
              className="rounded-full"
              aria-label="Elimina cartella"
              onClick={() => {
                const before = folders;
                void save(folders.filter((f) => f.id !== folder.id)).then(() =>
                  navigate({ to: "/playlists" }),
                );
                toast(`Cartella "${folder.name}" eliminata. Le playlist restano.`, {
                  action: { label: "Annulla", onClick: () => void save(before) },
                });
              }}
            >
              <Trash2 />
            </Button>
          </div>
          {inside.length === 0 ? (
            <EmptyState
              icon={<Folder />}
              title="Questa cartella è vuota"
              text={
                all.length > 0
                  ? "Scegli quali playlist tenere qui dentro."
                  : "Crea prima una playlist, poi mettila qui."
              }
              action={
                all.length > 0 ? (
                  <Button type="button" className="rounded-full" onClick={choose}>
                    <ListPlus /> Scegli le playlist
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <ul className="grid gap-2 sm:grid-cols-2">
              {inside.map((p) => (
                <li key={p.id} className="min-w-0">
                  {"trackIds" in p ? <PlaylistRow playlist={p} /> : <SmartRow playlist={p} />}
                </li>
              ))}
            </ul>
          )}

          <NameDialog
            open={renaming}
            onOpenChange={setRenaming}
            title="Rinomina cartella"
            description="Scegli un nuovo nome per questa cartella."
            initial={folder.name}
            confirmLabel="Salva"
            onSubmit={(name) => save(folders.map((f) => (f.id === folder.id ? { ...f, name } : f)))}
          />

          <Dialog open={picked !== null} onOpenChange={(open) => !open && setPicked(null)}>
            <DialogContent className="flex max-h-[85dvh] flex-col sm:max-w-md">
              <DialogHeader>
                <DialogTitle>Scegli le playlist</DialogTitle>
                <DialogDescription>
                  Una playlist sta in una cartella sola: se è in un'altra, si sposta qui.
                </DialogDescription>
              </DialogHeader>
              <ul className="-mx-2 min-h-24 flex-1 overflow-y-auto">
                {all.map((p) => {
                  const on = picked?.includes(p.id) ?? false;
                  const elsewhere = folders.find(
                    (f) => f.id !== folder.id && f.playlists.includes(p.id),
                  );
                  return (
                    <li key={p.id}>
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={on}
                        onClick={() =>
                          setPicked((now) =>
                            on ? (now ?? []).filter((id) => id !== p.id) : [...(now ?? []), p.id],
                          )
                        }
                        className="flex min-h-12 w-full items-center gap-3 rounded-xl p-2 text-left hover:bg-accent/60 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-medium">{p.name}</span>
                          {elsewhere && (
                            <span className="block truncate text-xs text-muted-foreground">
                              In {elsewhere.name}
                            </span>
                          )}
                        </span>
                        <span
                          aria-hidden
                          className={cn(
                            "flex size-6 shrink-0 items-center justify-center rounded-full border",
                            on
                              ? "border-primary bg-primary text-primary-foreground"
                              : "border-input",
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
                <Button
                  type="button"
                  className="rounded-full"
                  onClick={() => {
                    void save(fillFolder(folders, folder.id, picked ?? []));
                    setPicked(null);
                  }}
                >
                  Salva
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </>
      )}
    </Page>
  );
}
