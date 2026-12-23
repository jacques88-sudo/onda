/** Pictures chosen by the listener for playlists: key of the playlist, key of the picture. */
export type PlaylistCovers = Record<string, string>;

/** Where they are kept among the settings; the pictures themselves are with all the others. */
export const PLAYLIST_COVERS = "playlist-covers";

export function normalizePlaylistCovers(value: unknown): PlaylistCovers {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return {};
  return Object.fromEntries(
    Object.entries(value).filter((pair): pair is [string, string] => typeof pair[1] === "string"),
  );
}
