import { useDeferredValue, useMemo, useState, type ComponentProps } from "react";

import { SearchField } from "@/components/SearchField";
import { TrackList } from "@/components/TrackList";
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
      <SearchField value={q} onChange={setQ} label="Cerca in questa playlist" />
      <p aria-live="polite" className="mb-2 px-1 text-sm text-muted-foreground empty:hidden">
        {wanted && (found.length > 0 ? countLabel(found.length) : "Nessun brano trovato.")}
      </p>
      {/* A song tapped here goes on with the rest of the playlist, not only with what was found. */}
      <TrackList tracks={found} {...list} {...(wanted ? { queue: tracks } : {})} />
    </>
  );
}
