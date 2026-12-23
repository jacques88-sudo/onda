import { useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef } from "react";
import { toast } from "sonner";

import { useOnline, useTracks } from "@/hooks/use-library";
import { useDiscover } from "@/hooks/use-settings";
import {
  normalizeDiscover,
  type DiscoverState,
  type Suggestion,
  type WantedSource,
} from "@/lib/discover";
import { deezer } from "@/lib/catalogue";
import { str } from "@/lib/lookup";
import { countLabel } from "@/lib/music";
import { readHeard, readings, recognise } from "@/lib/heard";
import { heardDone, readSongPage, takeShared, waitingHeard } from "@/lib/native";
import { keepUnread } from "@/lib/unread";
import {
  addWanted,
  linksOf,
  lookUpWanted,
  ownedCheck,
  putLookedUp,
  readLines,
  readPage,
  readShazam,
  sourceOf,
  toLookUp,
  type Found,
} from "@/lib/wanted";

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

  const add = useCallback(
    async (found: readonly Found[], from: WantedSource, quiet = false) => {
      let result = { added: 0, owned: 0, known: 0 };
      await change((saved) => {
        const next = addWanted(saved, found, isOwned, from);
        result = next;
        return next.saved;
      });
      const { added, owned, known } = result;
      const rest = [
        owned > 0 ? `Già in libreria: ${owned}` : "",
        known > 0 ? `già nella lista: ${known}` : "",
      ].filter(Boolean);
      const only = found.length === 1 ? found[0] : undefined;
      if (added > 0) {
        toast.success(only ? `“${only.title}” è in Da avere` : `${countLabel(added)} in Da avere`, {
          description: rest.join(" · "),
        });
      } else if (quiet && owned === 0) return added;
      else if (only) {
        toast.info(
          owned > 0 ? `“${only.title}” ce l'hai già` : `“${only.title}” è già nella lista`,
        );
      } else toast.info("Nessun brano nuovo", { description: rest.join(" · ") });
      return added;
    },
    [change, isOwned],
  );

  return { songs, tracks, ready: stored && !isLoading, change, add };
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

let looking = false;
let hearing = false;

/** Kept running by the frame of the app: receives shared songs and completes the list. */
export function useWantedInbox(): void {
  const { ready, add, change } = useWanted();
  const [discover] = useDiscover();
  const online = useOnline();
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
          duration: 9000,
        });
      }
    };
    const onShared = () => void receive();
    onShared();
    window.addEventListener("onda:shared", onShared);
    return () => window.removeEventListener("onda:shared", onShared);
  }, [ready, add, navigate]);

  const addNow = useRef(add);
  addNow.current = add;
  useEffect(() => {
    if (!ready || !online) return;
    const hear = async () => {
      if (hearing) return;
      hearing = true;
      try {
        // One at a time: what cannot be looked up now stays for the next time.
        for (;;) {
          const [card] = readHeard(waitingHeard());
          if (!card) break;
          const song = await recognise(card);
          if (song) await addNow.current([song], "shazam", true);
          else if (readings(card).length > 0 || !card.title) keepUnread(JSON.stringify(card));
          heardDone(1);
        }
      } catch {
        // The catalogue is away.
      } finally {
        hearing = false;
      }
    };
    const onHeard = () => void hear();
    const onSeen = () => document.visibilityState === "visible" && onHeard();
    onHeard();
    window.addEventListener("onda:heard", onHeard);
    document.addEventListener("visibilitychange", onSeen);
    return () => {
      window.removeEventListener("onda:heard", onHeard);
      document.removeEventListener("visibilitychange", onSeen);
    };
  }, [ready, online]);

  const waiting = ready ? toLookUp(discover.saved) : [];
  const due = online && waiting.length > 0;
  useEffect(() => {
    if (!due || looking) return;
    looking = true;
    void (async () => {
      // A few at a time, so a long list fills in while it is being looked at.
      const answers = new Map<number, Suggestion>();
      try {
        for (const song of waiting.slice(0, 8)) answers.set(song.id, await lookUpWanted(song));
      } catch {
        // Without the catalogue the songs stay as they were written, until the next time.
        await new Promise((done) => setTimeout(done, 60_000));
      } finally {
        looking = false;
      }
      await change((saved) => putLookedUp(saved, answers));
    })();
    // The list changes after every round, and that starts the next one.
  }, [due, discover.saved, change]);
}
