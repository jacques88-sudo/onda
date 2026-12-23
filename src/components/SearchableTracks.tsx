import { Search, X } from "lucide-react";
import { useDeferredValue, useMemo, useState, type ComponentProps } from "react";

import { TrackList } from "@/components/TrackList";
import { Input } from "@/components/ui/input";
import { countLabel } from "@/lib/music";
import { searchLibrary } from "@/lib/search";

/** With fewer songs than these they are all in sight already. */
const FEW = 8;

/** The songs of a playlist, with a field to find one among them. */
export function SearchableTracks({ tracks, ...list }: ComponentProps<typeof TrackList>) {
  const [q, setQ] = useState("");
  const wanted = useDeferredValue(q.trim());
  const found = useMemo(
    () => (wanted ? searchLibrary(tracks, { q: wanted }).tracks : tracks),
    [tracks, wanted],
  );
  if (tracks.length < FEW && !q) return <TrackList tracks={tracks} {...list} />;
  return (
    <>
      <div className="relative mb-3">
        <Search
          aria-hidden
          className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-muted-foreground"
        />
        <Input
          type="text"
          inputMode="search"
          enterKeyHint="search"
          value={q}
          onChange={(event) => setQ(event.target.value)}
          onKeyDown={(event) => event.key === "Enter" && event.currentTarget.blur()}
          placeholder="Cerca in questa playlist"
          aria-label="Cerca in questa playlist"
          className="h-12 rounded-full pr-12 pl-11"
        />
        {q && (
          <button
            type="button"
            aria-label="Cancella la ricerca"
            onClick={() => setQ("")}
            className="absolute top-0 right-0 flex size-12 items-center justify-center rounded-full text-muted-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X className="size-5" />
          </button>
        )}
      </div>
      <p aria-live="polite" className="mb-2 px-1 text-sm text-muted-foreground empty:hidden">
        {wanted && (found.length > 0 ? countLabel(found.length) : "Nessun brano trovato.")}
      </p>
      {/* A song tapped here goes on with the rest of the playlist, not only with what was found. */}
      <TrackList tracks={found} {...list} {...(wanted ? { queue: tracks } : {})} />
    </>
  );
}
