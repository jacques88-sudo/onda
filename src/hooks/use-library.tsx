import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { toast } from "sonner";

import * as db from "@/lib/db";
import { applyCover, storeOnlineImage } from "@/lib/enrich";
import { hidePath } from "@/lib/folder";
import { toCoverJpeg } from "@/lib/import";
import { getImage, lookupArtist, lookupCover, type CatalogueArtist } from "@/lib/lookup";
import {
  albumIdOf,
  artistInfoQueryOptions,
  coversQueryOptions,
  historyQueryOptions,
  playlistsQueryOptions,
  playsQueryOptions,
  tracksQueryOptions,
  UNKNOWN_ARTIST,
  type Playlist,
  type PlayStat,
  type Track,
} from "@/lib/music";
import { correctArtist, normalizeReleases } from "@/lib/releases";

/** Side of the pictures the listener chooses: larger than those that come by themselves. */
const CHOSEN_SIZE = 1000;

/** A picture of the listener, or one found online by its address, ready to be saved. */
async function readPicture(picture: Blob | string): Promise<Blob | null> {
  const blob = typeof picture === "string" ? await getImage(picture).catch(() => null) : picture;
  return blob && toCoverJpeg(blob, CHOSEN_SIZE);
}

const unreadable = (picture: Blob | string) =>
  typeof picture === "string"
    ? "Non riesco a scaricare questa immagine. Prova con un'altra."
    : "Non riesco a leggere questa immagine. Prova con una foto JPG o PNG.";

const NO_TRACKS: Track[] = [];
const NO_PLAYLISTS: Playlist[] = [];
const NO_COVERS: Record<string, string> = {};
const NO_PLAYS: PlayStat[] = [];

/** How often and how recently each track was listened to on this device. */
export function usePlays(): PlayStat[] {
  const { data } = useQuery(playsQueryOptions);
  return data ?? NO_PLAYS;
}

/** Whether the listens were read, even if there are none. */
export const usePlaysLoaded = () => useQuery(playsQueryOptions).isFetched;

const NO_HISTORY: db.PlayEvent[] = [];

/** The latest listens on this device, newest first. */
export function useHistory(): db.PlayEvent[] {
  const { data } = useQuery(historyQueryOptions);
  return data ?? NO_HISTORY;
}

export function useTracks() {
  const query = useQuery(tracksQueryOptions);
  return { tracks: query.data ?? NO_TRACKS, isLoading: query.isPending, error: query.error };
}

export function usePlaylists() {
  const query = useQuery(playlistsQueryOptions);
  return { playlists: query.data ?? NO_PLAYLISTS, isLoading: query.isPending };
}

const CoversContext = createContext<Record<string, string>>(NO_COVERS);

export function CoversProvider({ children }: { children: ReactNode }) {
  const { data } = useQuery(coversQueryOptions);
  return <CoversContext.Provider value={data ?? NO_COVERS}>{children}</CoversContext.Provider>;
}

export function useCoverUrl(coverId: string | null | undefined): string | undefined {
  const covers = useContext(CoversContext);
  return coverId ? covers[coverId] : undefined;
}

export function useOnline(): boolean {
  const [online, setOnline] = useState(true);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  return online;
}

/** What is known of an artist, to be changed in part. */
const artistRecord = async (name: string): Promise<db.ArtistInfo> =>
  (await db.getArtistInfo(db.artistKey(name))) ?? {
    key: db.artistKey(name),
    name,
    image_id: null,
    bio: "",
    url: null,
    fans: null,
    fetched_at: Date.now(),
  };

/** Every change to the library on this device, with the lists refreshed afterwards. */
export function useLibraryActions() {
  const queryClient = useQueryClient();

  return useMemo(() => {
    const refresh = (...keys: string[]) =>
      Promise.all(keys.map((key) => queryClient.invalidateQueries({ queryKey: [key] })));
    const guard = async <T,>(work: () => Promise<T>, failure: string): Promise<T | undefined> => {
      try {
        return await work();
      } catch {
        toast.error(failure);
        return undefined;
      }
    };

    return {
      refresh,
      toggleLike: (track: Track) =>
        guard(async () => {
          await db.patchTracks([track.id], { liked: !track.liked });
          await refresh("tracks");
        }, "Non sono riuscito ad aggiornare i preferiti."),
      updateTrack: (
        id: string,
        patch: Pick<Track, "title" | "artist" | "album"> & {
          genres?: string[];
          year?: number | null;
          track_no?: number | null;
        },
      ) =>
        guard(async () => {
          await db.editTracks([id], patch);
          await refresh("tracks");
          return true;
        }, "Non sono riuscito a salvare le modifiche."),
      /** Changes the same information on several tracks at once. */
      updateTracks: (
        ids: string[],
        patch: Partial<Pick<Track, "artist" | "album" | "genres" | "year">>,
      ) =>
        guard(async () => {
          await db.editTracks(ids, patch);
          await refresh("tracks");
          toast.success(ids.length === 1 ? "1 brano aggiornato" : `${ids.length} brani aggiornati`);
          return true;
        }, "Non sono riuscito a salvare le modifiche."),
      /** Uses a picture chosen by the listener, or none, as the cover of every given track. */
      setCover: async (ids: string[], picture: Blob | string | null) => {
        const jpeg = picture && (await readPicture(picture));
        if (picture && !jpeg) {
          toast.error(unreadable(picture));
          return false;
        }
        return guard(async () => {
          await db.setCover(ids, jpeg || null);
          await refresh("tracks", "covers");
          toast.success(jpeg ? "Copertina cambiata" : "Copertina tolta");
          return true;
        }, "Non sono riuscito a cambiare la copertina.");
      },
      /** The photo of an artist: a picture of the listener, one found online, or none. */
      setArtistPhoto: async (name: string, picture: Blob | string | null) => {
        const jpeg = picture && (await readPicture(picture));
        if (picture && !jpeg) {
          toast.error(unreadable(picture));
          return false;
        }
        return guard(async () => {
          await db.putArtistInfo({
            ...(await artistRecord(name)),
            image_id: jpeg ? await db.putCover(jpeg) : null,
            by_hand: true,
          });
          await refresh("artist-info", "covers");
          toast.success(jpeg ? "Foto cambiata" : "Foto tolta");
          return true;
        }, "Non sono riuscito a cambiare la foto.");
      },
      /** Says which artist of the catalogue this is, among those with the same name. */
      setArtist: async (name: string, artist: CatalogueArtist) => {
        const jpeg = artist.picture ? await readPicture(artist.picture) : null;
        if (artist.picture && !jpeg) {
          toast.error(unreadable(artist.picture));
          return false;
        }
        return guard(async () => {
          await db.putArtistInfo({
            ...(await artistRecord(name)),
            image_id: jpeg ? await db.putCover(jpeg) : null,
            fans: artist.fans,
            deezer_id: artist.id,
            by_hand: true,
          });
          // The new records found so far were of the other one.
          const found = normalizeReleases(await db.getSetting("releases"));
          await db.setSetting("releases", correctArtist(found, name));
          await refresh("artist-info", "covers", "settings");
          toast.success("Artista corretto");
          return true;
        }, "Non sono riuscito a cambiare l'artista.");
      },
      /** The playlist is gone: its picture, if chosen, goes too. */
      forgetPlaylistCover: async (id: string) => {
        await db.setPlaylistCover(id, null).catch(() => undefined);
        await refresh("settings", "covers");
      },
      /** A picture of the listener, one that is already here (by its key), or none. */
      setPlaylistCover: async (id: string, picture: Blob | string | null) => {
        const jpeg = picture instanceof Blob ? await toCoverJpeg(picture) : null;
        if (picture instanceof Blob && !jpeg) {
          toast.error("Non riesco a leggere questa immagine. Prova con una foto JPG o PNG.");
          return;
        }
        await guard(async () => {
          const coverId = jpeg ? await db.putCover(jpeg) : (picture as string | null);
          await db.setPlaylistCover(id, coverId);
          await refresh("settings", "covers");
          toast.success("Copertina cambiata");
        }, "Non sono riuscito a cambiare la copertina.");
      },
      deleteTrack: (track: Track) =>
        guard(async () => {
          if (track.path !== undefined) await hidePath(track.path);
          await db.deleteTrack(track.id);
          await refresh("tracks", "playlists", "covers");
          toast.success(`"${track.title}" tolto dalla libreria`);
        }, "Non sono riuscito a eliminare il brano."),
      createPlaylist: (name: string, trackIds: string[] = []) =>
        guard(async () => {
          const playlist = await db.createPlaylist(name, trackIds);
          await refresh("playlists");
          return playlist;
        }, "Non sono riuscito a creare la playlist."),
      renamePlaylist: (id: string, name: string) =>
        guard(async () => {
          await db.renamePlaylist(id, name);
          await refresh("playlists");
          return true;
        }, "Non sono riuscito a rinominare la playlist."),
      deletePlaylist: (id: string) =>
        guard(async () => {
          await db.deletePlaylist(id);
          await db.setPlaylistCover(id, null);
          await refresh("playlists", "settings", "covers");
          return true;
        }, "Non sono riuscito a eliminare la playlist."),
      addToPlaylist: (playlist: Pick<Playlist, "id" | "name">, trackIds: string[]) =>
        guard(async () => {
          await db.addToPlaylist(playlist.id, trackIds);
          await refresh("playlists");
          toast.success(`Aggiunto a "${playlist.name}"`);
        }, "Non sono riuscito ad aggiungere il brano."),
      orderPlaylist: (id: string, trackIds: string[]) =>
        guard(async () => {
          await db.orderPlaylist(id, trackIds);
          await refresh("playlists");
          return true;
        }, "Non sono riuscito a riordinare la playlist."),
      removeFromPlaylist: (playlistId: string, trackId: string) =>
        guard(async () => {
          await db.removeFromPlaylist(playlistId, trackId);
          await refresh("playlists");
        }, "Non sono riuscito a togliere il brano."),
    };
  }, [queryClient]);
}

/** While online, quietly looks for the covers of tracks that came without one. */
export function useCoverEnrichment() {
  const { tracks } = useTracks();
  const online = useOnline();
  const queryClient = useQueryClient();
  const running = useRef(false);
  const pausedUntil = useRef(0);

  useEffect(() => {
    if (!online || running.current || Date.now() < pausedUntil.current) return;
    const groups = new Map<string, Track[]>();
    for (const t of tracks) {
      if (t.cover_id || t.cover_checked) continue;
      if (!t.artist.trim() && !t.album.trim()) continue;
      const key = t.album.trim() ? `album:${albumIdOf(t)}` : `song:${t.artist}:${t.title}`;
      groups.set(key, [...(groups.get(key) ?? []), t]);
    }
    if (groups.size === 0) return;

    running.current = true;
    void (async () => {
      try {
        for (const group of groups.values()) {
          const first = group[0];
          if (!first) continue;
          const result = await lookupCover(first);
          if (!result.ok) throw new Error("lookup failed");
          await applyCover(
            result.cover,
            group.map((t) => t.id),
          );
          await queryClient.invalidateQueries({ queryKey: ["covers"] });
          // The catalogue answers about 20 questions a minute.
          await new Promise((done) => setTimeout(done, 3200));
        }
      } catch {
        // Try again later instead of hammering the service.
        pausedUntil.current = Date.now() + 5 * 60_000;
      } finally {
        running.current = false;
        await queryClient.invalidateQueries({ queryKey: ["tracks"] });
        await queryClient.invalidateQueries({ queryKey: ["covers"] });
      }
    })();
  }, [tracks, online, queryClient]);
}

/**
 * Picture and short biography of an artist: read from the device, fetched online once.
 * Those found before namesakes were told apart are fetched again.
 */
export function useArtistInfo(name: string) {
  const { data, isPending } = useQuery(artistInfoQueryOptions);
  const { tracks, isLoading } = useTracks();
  const online = useOnline();
  const queryClient = useQueryClient();
  const requested = useRef(new Set<string>());
  const [searching, setSearching] = useState(false);

  const key = db.artistKey(name);
  const info = data?.find((a) => a.key === key);

  const settled = info !== undefined && (info.by_hand || info.deezer_id !== undefined);
  const library = useRef(tracks);
  library.current = tracks;

  useEffect(() => {
    if (isPending || isLoading || settled || !online || !key || name === UNKNOWN_ARTIST) return;
    if (requested.current.has(key)) return;
    requested.current.add(key);
    setSearching(true);
    void (async () => {
      try {
        const albums = library.current.filter((t) => db.artistKey(t.artist) === key);
        const result = await lookupArtist(
          name,
          albums.map((t) => t.album),
        );
        if (!result.ok) return;
        const artist = result.artist;
        const old = await db.getArtistInfo(key);
        // The listener may have chosen in the meantime.
        if (old?.by_hand) return;
        const found = artist?.image ? await storeOnlineImage(artist.image) : null;
        await db.putArtistInfo({
          key,
          name: artist?.name ?? name,
          image_id:
            found ?? (artist?.deezerId && !artist.imageMissed ? null : old?.image_id) ?? null,
          bio: artist?.bio || old?.bio || "",
          url: artist?.url ?? old?.url ?? null,
          fans: artist?.fans ?? null,
          fetched_at: Date.now(),
          deezer_id: artist?.deezerId ?? 0,
        });
        await queryClient.invalidateQueries({ queryKey: ["covers"] });
        await queryClient.invalidateQueries({ queryKey: ["artist-info"] });
      } catch {
        requested.current.delete(key);
      } finally {
        setSearching(false);
      }
    })();
  }, [isPending, isLoading, settled, online, key, name, queryClient]);

  return { info, searching: searching && !info };
}

export function useArtistImages(): Record<string, string | null> {
  const { data } = useQuery(artistInfoQueryOptions);
  return useMemo(() => Object.fromEntries((data ?? []).map((a) => [a.key, a.image_id])), [data]);
}
