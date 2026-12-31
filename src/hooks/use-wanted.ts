import { useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { useOnline, useTracks } from "@/hooks/use-library";
import { useDiscover } from "@/hooks/use-settings";
import {
  normalizeDiscover,
  type DiscoverState,
  type Suggestion,
  type WantedSource,
} from "@/lib/discover";
import { deezer, RefusedError } from "@/lib/catalogue";
import { getSetting, setSetting } from "@/lib/db";
import {
  fetchHanded,
  HANDED,
  normalizeHanded,
  notHanded,
  takeBack,
  withoutRemix,
} from "@/lib/handed";
import { str } from "@/lib/lookup";
import { countLabel } from "@/lib/music";
import { isNative, readSongPage, takeShared } from "@/lib/native";
import {
  addWanted,
  insteadOf,
  linksOf,
  lookUpWanted,
  ownedCheck,
  putLookedUp,
  readLines,
  readPage,
  readShazam,
  sourceOf,
  toLookUp,
  versionsIn,
  type Found,
} from "@/lib/wanted";
import { ArchiveError, findOriginal } from "@/lib/original";

/** "Da avere": the songs still missing from the library, and the ways to change the list. */
export function useWanted() {
  const queryClient = useQueryClient();
  const { tracks, isLoading } = useTracks();
  const [discover, save, stored] = useDiscover();
  const isOwned = useMemo(() => ownedCheck(tracks), [tracks]);
  const songs = useMemo(
    () => discover.saved.filter((song) => !isOwned(song)),
    [discover.saved, isOwned],
  );

  /** Works on the list as it is now, which another part of the app may have just changed. */
  const change = useCallback(
    async (edit: (saved: Suggestion[]) => Suggestion[]) => {
      const now: DiscoverState = normalizeDiscover(
        queryClient.getQueryData(["settings", "discover"]),
      );
      await save({ ...now, saved: edit(now.saved) });
    },
    [queryClient, save],
  );

  /** Writes the albums found in both lists, as they are now. */
  const place = useCallback(
    async (answers: ReadonlyMap<number, Suggestion>) => {
      const now = normalizeDiscover(queryClient.getQueryData(["settings", "discover"]));
      const put = (list: Suggestion[]) =>
        list.map((song) => {
          const found = answers.get(song.id);
          return found
            ? {
                ...song,
                album: found.album,
                cover: found.cover,
                placed: true,
                ...(found.original && { original: true }),
              }
            : song;
        });
      await save({ ...now, saved: put(now.saved), songs: put(now.songs) });
    },
    [queryClient, save],
  );

  const add = useCallback(
    async (found: readonly Found[], from: WantedSource, quietly = false) => {
      let result = { added: 0, owned: 0, known: 0 };
      await change((saved) => {
        const next = addWanted(saved, found, isOwned, from);
        result = next;
        return next.saved;
      });
      const { added, owned, known } = result;
      if (quietly && added === 0) return 0;
      const rest = [
        owned > 0 ? `Già in libreria: ${owned}` : "",
        known > 0 ? `già nella lista: ${known}` : "",
      ].filter(Boolean);
      const only = found.length === 1 ? found[0] : undefined;
      if (added > 0) {
        toast.success(only ? `“${only.title}” è in Da avere` : `${countLabel(added)} in Da avere`, {
          description: rest.join(" · "),
        });
      } else if (only) {
        toast.info(
          owned > 0 ? `“${only.title}” ce l'hai già` : `“${only.title}” è già nella lista`,
        );
      } else toast.info("Nessun brano nuovo", { description: rest.join(" · ") });
      return added;
    },
    [change, isOwned],
  );

  return { songs, tracks, ready: stored && !isLoading, change, add, place };
}

/** The song behind a link, or null when its page tells nothing. */
async function readLink(link: string): Promise<Found | null> {
  const id = /deezer\.com\/(?:\w+\/)?track\/(\d+)/i.exec(link)?.[1];
  if (!id) return readPage(await readSongPage(link));
  const song = (await deezer(`track/${id}`)) as Record<string, unknown>;
  const artist = str((song["artist"] as Record<string, unknown> | undefined)?.["name"]);
  return str(song["title"]) ? { title: str(song["title"]), artist, album: "" } : null;
}

/** Reads what the listener pasted, line by line: words, and links to the page of a song. */
export async function readHanded(text: string): Promise<{ found: Found[]; unread: number }> {
  const found: Found[] = [];
  let unread = 0;
  for (const line of text.split(/\r?\n/)) {
    const said = readShazam(line);
    const links = said ? [] : linksOf(line);
    const songs = said ? [said] : [];
    for (const link of links) {
      const song = await readLink(link).catch(() => null);
      if (song) songs.push(song);
    }
    // The words around a link are often only "Listen to this song".
    if (songs.length === 0) songs.push(...readLines(line));
    if (songs.length === 0 && links.length > 0) unread++;
    found.push(...songs);
  }
  return { found, unread };
}

/** Reads what another app shared: a single song, said in a sentence or behind a link. */
async function readShared(text: string): Promise<Found[]> {
  const flat = text.replace(/\s+/g, " ");
  const said = readShazam(flat);
  if (said) return [said];
  for (const link of linksOf(flat)) {
    const song = await readLink(link).catch(() => null);
    if (song) return [song];
  }
  // Words alone, as when some text is selected and shared.
  return linksOf(flat).length > 0 ? [] : readLines(text);
}

/** Whether the album of a song is still to be checked. */
export const toPlace = (song: Suggestion) =>
  !song.original &&
  // Asked for on that very album.
  !(song.despite && song.album) &&
  (song.id > 0 || (song.looked === true && song.artist !== ""));

let looking = false;
/** Times in a row the archive of the albums did not answer: after a few, the shop is enough. */
let silent = 0;
const SILENT = 3;
const shopped = new Set<number>();
/** Songs the catalogue refuses to answer about: left alone until Onda is opened again. */
const refused = new Set<number>();
let receiving = false;
/** The list made elsewhere is read when Onda opens, and again after an hour. */
const LIST_AGAIN = 60 * 60_000;
let listRead = 0;

/** Kept running by the frame of the app: receives shared songs and completes the list. */
export function useWantedInbox(): void {
  const { ready, tracks, add, change, place } = useWanted();
  const [discover] = useDiscover();
  const online = useOnline();
  /** A round that changed nothing starts the next one too. */
  const [round, setRound] = useState(0);
  const navigate = useNavigate();

  useEffect(() => {
    if (!ready) return;
    const receive = async () => {
      const text = takeShared();
      if (!text) return;
      void navigate({ to: "/discover", search: { tab: "wanted" } });
      const found = await readShared(text);
      if (found.length > 0) await add(found, sourceOf(text));
      else {
        toast.error("Non riesco a leggere questo brano", {
          description: "Tocca Metti in lista e scrivi artista e titolo.",
          duration: 15000,
          // What another app writes may change: this way the listener can report it.
          action: {
            label: "Copia",
            onClick: () => void navigator.clipboard.writeText(text).catch(() => undefined),
          },
        });
      }
    };
    const onShared = () => void receive();
    onShared();
    window.addEventListener("onda:shared", onShared);
    return () => window.removeEventListener("onda:shared", onShared);
  }, [ready, add, navigate]);

  const filled = ready && tracks.length > 0;
  const library = useRef(tracks);
  library.current = tracks;
  useEffect(() => {
    if (!isNative || !filled) return;
    const receive = async () => {
      if (receiving || document.hidden || !navigator.onLine) return;
      if (Date.now() - listRead < LIST_AGAIN) return;
      receiving = true;
      try {
        const list = await fetchHanded();
        if (list.songs.length === 0) return;
        listRead = Date.now();
        const next = notHanded(list, normalizeHanded(await getSetting(HANDED)));
        if (next.withdrawn.length > 0) await change((saved) => takeBack(saved, next.withdrawn));
        const isOwned = ownedCheck(library.current);
        const songs = next.songs.filter((song) => !isOwned(withoutRemix(song)));
        if (songs.length > 0) await add(songs, "shazam", true);
        const versions = versionsIn(library.current);
        const anyway = next.anyway.map((song) => insteadOf(song, versions(song)));
        if (anyway.length > 0) await add(anyway, "list", true);
        await setSetting(HANDED, next.handed);
      } catch {
        // Not remembered as handed over: they come the next time.
      } finally {
        receiving = false;
      }
    };
    const onLook = () => void receive();
    onLook();
    window.addEventListener("online", onLook);
    document.addEventListener("visibilitychange", onLook);
    return () => {
      window.removeEventListener("online", onLook);
      document.removeEventListener("visibilitychange", onLook);
    };
  }, [filled, add, change]);

  const waiting = ready ? toLookUp(discover.saved).filter((s) => !refused.has(s.id)) : [];
  const due = online && waiting.length > 0;
  useEffect(() => {
    if (!due || looking) return;
    looking = true;
    void (async () => {
      // A few at a time, so a long list fills in while it is being looked at.
      const answers = new Map<number, Suggestion>();
      try {
        for (const song of waiting.slice(0, 8)) {
          try {
            answers.set(song.id, await lookUpWanted(song));
          } catch (error) {
            // One song that cannot be asked about must not keep the others waiting.
            if (!(error instanceof RefusedError)) throw error;
            refused.add(song.id);
          }
        }
      } catch {
        // Without the catalogue the songs stay as they were written, until the next time.
        await new Promise((done) => setTimeout(done, 60_000));
      } finally {
        looking = false;
      }
      await change((saved) => putLookedUp(saved, answers));
      setRound((n) => n + 1);
    })();
    // The list changes after every round, and that starts the next one.
  }, [due, discover.saved, change, round]);

  // The albums come after the songs, for both lists: they take several questions each.
  const unplaced = useMemo(
    () => [...discover.saved, ...discover.songs].filter(toPlace),
    [discover.saved, discover.songs],
  );
  const askable = (song: Suggestion) =>
    !refused.has(song.id) && (silent < SILENT || !shopped.has(song.id));
  const placeable = online && ready && !due && unplaced.some(askable);
  useEffect(() => {
    if (!placeable || looking) return;
    looking = true;
    void (async () => {
      const answers = new Map<number, Suggestion>();
      try {
        for (const song of unplaced.filter(askable).slice(0, 5)) {
          try {
            if (silent < SILENT) answers.set(song.id, await findOriginal(song));
            else {
              // For now what the shop knows; the archive is asked when Onda is opened again.
              const { original: _, ...placed } = await findOriginal(song, () =>
                Promise.resolve({}),
              );
              answers.set(song.id, placed);
              shopped.add(song.id);
            }
          } catch (error) {
            if (!(error instanceof RefusedError)) throw error;
            refused.add(song.id);
          }
        }
        if (silent < SILENT) silent = 0;
      } catch (error) {
        const archive = error instanceof ArchiveError;
        if (archive) silent++;
        await new Promise((done) => setTimeout(done, archive ? 20_000 : 60_000));
      } finally {
        looking = false;
      }
      await place(answers);
      setRound((n) => n + 1);
    })();
  }, [placeable, unplaced, place, round]);
}
