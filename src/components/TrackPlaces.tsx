import { Link } from "@tanstack/react-router";
import { Disc3, MicVocal } from "lucide-react";

import { albumIdOf, albumOf, artistOf, type Track } from "@/lib/music";
import { cn } from "@/lib/utils";

/** From a song to where it belongs: the page of its artist and the one of its album. */
export function TrackPlaces({
  track,
  onLeave,
  className,
}: {
  track: Track;
  /** Called just before the page changes. */
  onLeave: () => void;
  className?: string;
}) {
  return (
    <div className={cn("track-places", className)}>
      <Link
        to="/artists/$artist"
        params={{ artist: artistOf(track) }}
        onClick={onLeave}
        aria-label={`Vai all'artista ${artistOf(track)}`}
        className="track-place"
      >
        <MicVocal aria-hidden />
        <span className="truncate">{artistOf(track)}</span>
      </Link>
      {track.album.trim() && (
        <Link
          to="/albums/$album"
          params={{ album: albumIdOf(track) }}
          onClick={onLeave}
          aria-label={`Vai all'album ${albumOf(track)}`}
          className="track-place"
        >
          <Disc3 aria-hidden />
          <span className="truncate">{albumOf(track)}</span>
        </Link>
      )}
    </div>
  );
}
