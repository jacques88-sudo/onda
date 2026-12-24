/** Folders to keep the playlists in. */
export const PLAYLIST_FOLDERS = "playlist-folders";

export interface PlaylistFolder {
  id: string;
  name: string;
  /** Playlists of songs and of rules, by id. */
  playlists: string[];
}

export function normalizeFolders(value: unknown): PlaylistFolder[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  return (value as unknown[]).flatMap((v): PlaylistFolder[] => {
    if (typeof v !== "object" || v === null) return [];
    const { id, name, playlists } = v as Record<string, unknown>;
    if (typeof id !== "string" || typeof name !== "string") return [];
    // A playlist is in one folder at most.
    const inside = (Array.isArray(playlists) ? (playlists as unknown[]) : []).filter(
      (p): p is string => typeof p === "string" && !seen.has(p),
    );
    inside.forEach((p) => seen.add(p));
    return [{ id, name, playlists: inside }];
  });
}

/** Puts these playlists in a folder, and takes them out of the others. */
export const fillFolder = (
  folders: readonly PlaylistFolder[],
  id: string,
  playlists: readonly string[],
): PlaylistFolder[] =>
  folders.map((folder) =>
    folder.id === id
      ? { ...folder, playlists: [...playlists] }
      : { ...folder, playlists: folder.playlists.filter((p) => !playlists.includes(p)) },
  );

export const playlistsLabel = (count: number) =>
  count === 0 ? "Vuota" : count === 1 ? "1 playlist" : `${count} playlist`;
