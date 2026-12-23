import { Check, ImagePlus, Images, Pencil, RotateCcw } from "lucide-react";
import { useMemo, useRef, useState } from "react";

import { Cover } from "@/components/Cover";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useLibraryActions } from "@/hooks/use-library";
import { usePlaylistCovers } from "@/hooks/use-settings";
import { albumIdOf, albumOf, type Track } from "@/lib/music";
import { cn } from "@/lib/utils";

/** The big picture of a playlist, with the button to change it. */
export function PlaylistCover({ id, name, tracks }: { id: string; name: string; tracks: Track[] }) {
  const actions = useLibraryActions();
  const chosen = usePlaylistCovers()[id];
  const picture = useRef<HTMLInputElement>(null);
  const [choosing, setChoosing] = useState(false);
  const own = tracks.find((t) => t.cover_id)?.cover_id;
  const covers = useMemo(() => {
    const seen = new Map<string, Track>();
    for (const t of tracks) if (t.cover_id && !seen.has(t.cover_id)) seen.set(t.cover_id, t);
    // The same record may carry slightly different pictures: one is enough.
    const albums = new Map([...seen.values()].map((t) => [albumIdOf(t), t]));
    return [...albums.values()];
  }, [tracks]);

  return (
    <div className="relative">
      <Cover
        coverId={chosen ?? own}
        seed={name}
        priority
        className="w-44 rounded-3xl shadow-2xl sm:w-52"
      />
      <input
        ref={picture}
        type="file"
        accept="image/*"
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        data-testid="playlist-cover-file"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void actions.setPlaylistCover(id, file);
        }}
      />
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="secondary"
            size="icon-lg"
            aria-label="Cambia copertina della playlist"
            className="absolute -right-3 -bottom-3 rounded-full border border-border shadow-lg"
          >
            <Pencil />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-60">
          <DropdownMenuItem className="min-h-11" onSelect={() => picture.current?.click()}>
            <ImagePlus /> Scegli una foto
          </DropdownMenuItem>
          {covers.length > 0 && (
            <DropdownMenuItem className="min-h-11" onSelect={() => setChoosing(true)}>
              <Images /> Usa quella di un brano
            </DropdownMenuItem>
          )}
          {chosen && (
            <DropdownMenuItem
              className="min-h-11"
              onSelect={() => void actions.setPlaylistCover(id, null)}
            >
              <RotateCcw /> Torna a quella di prima
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={choosing} onOpenChange={setChoosing}>
        <DialogContent className="flex max-h-[85dvh] flex-col sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Scegli la copertina</DialogTitle>
            <DialogDescription>Sono quelle dei brani di "{name}".</DialogDescription>
          </DialogHeader>
          <ul className="-mx-2 grid min-h-24 flex-1 grid-cols-3 gap-3 overflow-y-auto px-2 pb-2">
            {covers.map((track) => {
              const on = track.cover_id === (chosen ?? own);
              return (
                <li key={track.cover_id}>
                  <button
                    type="button"
                    aria-label={`Copertina di ${albumOf(track)}`}
                    aria-pressed={on}
                    className={cn(
                      "relative block w-full rounded-xl focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
                      on && "ring-3 ring-primary",
                    )}
                    onClick={() => {
                      setChoosing(false);
                      void actions.setPlaylistCover(id, track.cover_id);
                    }}
                  >
                    <Cover
                      coverId={track.cover_id}
                      seed={albumOf(track)}
                      className="w-full rounded-xl"
                    />
                    {on && (
                      <span className="absolute right-1 bottom-1 flex size-6 items-center justify-center rounded-full bg-primary text-primary-foreground">
                        <Check className="size-4" />
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        </DialogContent>
      </Dialog>
    </div>
  );
}
