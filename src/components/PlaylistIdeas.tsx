import { Plus, RefreshCw } from "lucide-react";
import { useState } from "react";

import { Cover } from "@/components/Cover";
import { usePlayer } from "@/components/player/PlayerProvider";
import { Button } from "@/components/ui/button";
import { useLibraryActions } from "@/hooks/use-library";
import { albumOf, artistOf, type Playlist, type Track } from "@/lib/music";
import { ideasFor } from "@/lib/radio";

const SHOWN = 5;

/** Songs of the library that would go well in this playlist. Mount it anew for another one. */
export function PlaylistIdeas({
  playlist,
  tracks,
  library,
}: {
  playlist: Playlist;
  tracks: readonly Track[];
  library: readonly Track[];
}) {
  const player = usePlayer();
  const actions = useLibraryActions();
  // They stay still while songs are being added: only the button below draws others.
  const [ideas, setIdeas] = useState(() => ideasFor(tracks, library));
  const [from, setFrom] = useState(0);
  const inside = new Set(playlist.trackIds);
  const alive = new Set(library.map((t) => t.id));
  const free = ideas.filter((t) => alive.has(t.id) && !inside.has(t.id));
  const shown = free.slice(from, from + SHOWN);
  if (free.length === 0) return null;

  return (
    <section aria-label="Consigli per questa playlist" className="mt-10">
      <h2 className="text-lg font-bold">Ci starebbero bene</h2>
      <p className="mb-3 text-sm text-muted-foreground">Dalla tua libreria, simili a questi.</p>
      <ul className="grid gap-1">
        {shown.map((track) => (
          <li
            key={track.id}
            className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-2xl hover:bg-accent/60"
          >
            <button
              type="button"
              aria-label={`Riproduci ${track.title}`}
              onClick={() => player.playTracks([track])}
              className="flex min-w-0 items-center gap-3 rounded-xl p-2 text-left focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Cover
                coverId={track.cover_id}
                seed={albumOf(track)}
                className="size-12 rounded-xl"
              />
              <span className="min-w-0">
                <span className="block truncate font-medium">{track.title}</span>
                <span className="block truncate text-sm text-muted-foreground">
                  {artistOf(track)}
                </span>
              </span>
            </button>
            <Button
              type="button"
              variant="ghost"
              size="icon-lg"
              className="rounded-full text-primary"
              aria-label={`Aggiungi ${track.title} alla playlist`}
              onClick={() => void actions.addToPlaylist(playlist, [track.id])}
            >
              <Plus />
            </Button>
          </li>
        ))}
      </ul>
      {free.length > SHOWN && (
        <Button
          type="button"
          variant="secondary"
          size="sm"
          className="mt-3 rounded-full"
          onClick={() => {
            if (from + SHOWN < Math.min(free.length, SHOWN * 8)) setFrom(from + SHOWN);
            else {
              setIdeas(ideasFor(tracks, library));
              setFrom(0);
            }
          }}
        >
          <RefreshCw /> Altri consigli
        </Button>
      )}
    </section>
  );
}
