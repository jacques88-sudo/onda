import { Link } from "@tanstack/react-router";
import { ListFilter } from "lucide-react";
import { useMemo } from "react";

import { Cover } from "@/components/Cover";
import { usePlays, useTracks } from "@/hooks/use-library";
import { usePlaylistCovers } from "@/hooks/use-settings";
import { countLabel, type Playlist } from "@/lib/music";
import { describeSmart, smartTracks, type SmartPlaylist } from "@/lib/smart";

export const ROW =
  "flex items-center gap-4 rounded-2xl py-1.5 transition-colors hover:bg-accent focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring";

/** A playlist of songs, in a list of playlists. */
export function PlaylistRow({ playlist }: { playlist: Playlist }) {
  const { tracks } = useTracks();
  const covers = usePlaylistCovers();
  const songs = useMemo(() => {
    const byId = new Map(tracks.map((t) => [t.id, t]));
    return playlist.trackIds.flatMap((id) => byId.get(id) ?? []);
  }, [tracks, playlist.trackIds]);
  return (
    <Link to="/playlists/$playlistId" params={{ playlistId: playlist.id }} className={ROW}>
      <Cover
        coverId={covers[playlist.id] ?? songs.find((t) => t.cover_id)?.cover_id}
        seed={playlist.name}
        className="size-15 rounded-xl"
      />
      <span className="min-w-0">
        <span className="block truncate font-semibold">{playlist.name}</span>
        <span className="block text-sm text-muted-foreground">{countLabel(songs.length)}</span>
      </span>
    </Link>
  );
}

/** A playlist made of rules, in a list of playlists. */
export function SmartRow({ playlist }: { playlist: SmartPlaylist }) {
  const { tracks } = useTracks();
  const plays = usePlays();
  const covers = usePlaylistCovers();
  const count = useMemo(
    () => smartTracks(playlist, tracks, plays).length,
    [playlist, tracks, plays],
  );
  const rules = describeSmart(playlist);
  return (
    <Link to="/playlists/smart/$smartId" params={{ smartId: playlist.id }} className={ROW}>
      {covers[playlist.id] ? (
        <Cover coverId={covers[playlist.id]} seed={playlist.name} className="size-15 rounded-xl" />
      ) : (
        <span className="hue-tile flex size-15 shrink-0 items-center justify-center rounded-xl">
          <ListFilter className="size-6" />
        </span>
      )}
      <span className="min-w-0">
        <span className="block truncate font-semibold">{playlist.name}</span>
        <span className="block truncate text-sm text-muted-foreground">
          {countLabel(count)}
          {playlist.name === rules ? "" : ` · ${rules}`}
        </span>
      </span>
    </Link>
  );
}
