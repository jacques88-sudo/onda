import { Heart } from "lucide-react";
import { useMemo, useState } from "react";

import { Cover } from "@/components/Cover";
import { SearchField } from "@/components/SearchField";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useArtistImages, useTracks } from "@/hooks/use-library";
import { useLovedArtists } from "@/hooks/use-settings";
import { artistKey } from "@/lib/db";
import { norm } from "@/lib/lookup";
import { lovedKey } from "@/lib/loved-artists";
import { countLabel, groupArtists } from "@/lib/music";
import { cn } from "@/lib/utils";

/** All the artists of the library, to put a heart on the ones to follow. */
export function LovedArtists({ onClose }: { onClose: () => void }) {
  const { tracks } = useTracks();
  const [loved, toggle] = useLovedArtists();
  const images = useArtistImages();
  const [term, setTerm] = useState("");
  // The order is the one found on opening: a row does not run away when it is touched.
  const [first] = useState(loved);
  const artists = useMemo(() => {
    const before = new Set(first.map(lovedKey));
    return groupArtists(tracks)
      .map((artist) => ({ ...artist, key: lovedKey(artist.name) }))
      .sort(
        (a, b) =>
          Number(before.has(b.key)) - Number(before.has(a.key)) ||
          b.tracks.length - a.tracks.length,
      );
  }, [tracks, first]);
  const hearts = new Set(loved.map(lovedKey));
  const wanted = norm(term);
  const shown = wanted ? artists.filter((a) => norm(a.name).includes(wanted)) : artists;

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="flex h-[85dvh] flex-col gap-4">
        <DialogHeader>
          <DialogTitle>Artisti che ti piacciono</DialogTitle>
          <DialogDescription>
            Tocca il cuore: in Novità vedrai solo i dischi di questi artisti.
          </DialogDescription>
        </DialogHeader>
        <div className="-mb-3">
          <SearchField value={term} onChange={setTerm} label="Cerca un artista" />
        </div>
        <ul className="-mx-2 min-h-0 flex-1 overflow-y-auto overscroll-contain">
          {shown.map((artist) => {
            const on = hearts.has(artist.key);
            return (
              <li
                key={artist.name}
                className="[contain-intrinsic-size:auto_64px] [content-visibility:auto]"
              >
                <button
                  type="button"
                  aria-pressed={on}
                  aria-label={`Mi piace ${artist.name}`}
                  onClick={() => toggle(artist.name)}
                  className="flex min-h-16 w-full items-center gap-3 rounded-2xl px-2 text-left focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                >
                  <Cover
                    coverId={images[artistKey(artist.name)] ?? artist.coverId}
                    seed={artist.name}
                    round
                    className="size-12 shrink-0"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{artist.name}</span>
                    <span className="block text-sm text-muted-foreground">
                      {countLabel(artist.tracks.length)}
                    </span>
                  </span>
                  <Heart
                    aria-hidden
                    className={cn(
                      "mr-2 size-6 shrink-0",
                      on ? "fill-current text-primary" : "text-muted-foreground",
                    )}
                  />
                </button>
              </li>
            );
          })}
        </ul>
        {shown.length === 0 && (
          <p className="text-center text-sm text-muted-foreground">
            Nessun artista della tua libreria si chiama così.
          </p>
        )}
        <Button type="button" className="min-h-11 rounded-full" onClick={onClose}>
          Fatto
        </Button>
      </DialogContent>
    </Dialog>
  );
}
