import type { QueryClient } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";
import { toast } from "sonner";

import { deleteTracks, listTracks, type Track } from "@/lib/db";
import { folderAllowed, getFolder } from "@/lib/folder";
import { shouldAskBeforeRemoving, syncFolder } from "@/lib/folder-sync";
import { importTrack, ImportError } from "@/lib/import";
import { note } from "@/lib/diary";
import { isMac } from "@/lib/apple";
import { countLabel, duplicateIndex } from "@/lib/music";
import { isNative } from "@/lib/native";

let busy = false;
const listeners = new Set<() => void>();
function setBusy(value: boolean) {
  busy = value;
  listeners.forEach((listener) => listener());
}
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** True while brani are being added, whichever button started it. */
export function useImportBusy(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => busy,
    () => false,
  );
}

export const importRunning = () => busy;

/** Copies the files into the library. */
export async function runImport(files: File[], queryClient: QueryClient): Promise<void> {
  if (files.length === 0 || busy) return;

  setBusy(true);
  const id = toast.loading(`Aggiungo 1 di ${files.length}…`);
  // Ask the browser not to clear the saved music when space runs low.
  void navigator.storage?.persist?.().catch(() => false);

  const failed: string[] = [];
  let done = 0;
  let duplicates = 0;
  try {
    const known = duplicateIndex(await listTracks().catch(() => []));
    for (const [i, file] of files.entries()) {
      toast.loading(`Aggiungo ${i + 1} di ${files.length}…`, { id, description: file.name });
      try {
        if (await importTrack(file, known)) done++;
        else duplicates++;
      } catch (error) {
        failed.push(`${file.name}: ${error instanceof ImportError ? error.message : "errore"}`);
      }
      if (done > 0 && done % 25 === 0)
        await queryClient.invalidateQueries({ queryKey: ["tracks"] });
    }
    await queryClient.invalidateQueries({ queryKey: ["tracks"] });
    await queryClient.invalidateQueries({ queryKey: ["covers"] });
  } finally {
    setBusy(false);
  }

  const skipped =
    duplicates === 0
      ? ""
      : duplicates === 1
        ? "1 brano era già in libreria e non è stato aggiunto di nuovo."
        : `${duplicates} brani erano già in libreria e non sono stati aggiunti di nuovo.`;
  if (failed.length === 0) {
    const added = done === 1 ? "1 brano aggiunto" : `${done} brani aggiunti`;
    toast.success(done === 0 && duplicates > 0 ? "Nessun brano nuovo" : added, {
      id,
      description: skipped || "Salvati su questo dispositivo.",
    });
  } else {
    toast.error(
      done > 0 ? `${done} aggiunti, ${failed.length} non riusciti` : "Nessun brano aggiunto",
      {
        id,
        description: [skipped, ...failed.slice(0, 3)].filter(Boolean).join(" · "),
        duration: 8000,
      },
    );
  }
}

/* ---------- music folder ---------- */

/** Tracks whose file is gone, waiting for the listener to say what to do with them. */
let missing: Track[] = [];
const NONE: Track[] = [];
function setMissing(tracks: Track[]) {
  missing = tracks.length > 0 ? tracks : NONE;
  listeners.forEach((listener) => listener());
}
export const useMissingTracks = () => useSyncExternalStore(subscribe, () => missing);
export const keepMissing = () => setMissing([]);

export async function removeMissing(queryClient: QueryClient): Promise<void> {
  const tracks = missing;
  setMissing([]);
  try {
    await deleteTracks(tracks.map((t) => t.id));
    toast.success(`${countLabel(tracks.length)} tolti dalla libreria`);
  } catch {
    toast.error("Non sono riuscito a togliere i brani.");
  } finally {
    await queryClient.invalidateQueries();
  }
}

/** Why the folder gives no music: it stays on the page until a look at the folder goes well. */
export interface FolderProblem {
  title: string;
  text: string;
}
let problem: FolderProblem | null = null;
function setProblem(next: FolderProblem | null) {
  if (next?.title === problem?.title && next?.text === problem?.text) return;
  problem = next;
  listeners.forEach((listener) => listener());
}
export const useFolderProblem = () => useSyncExternalStore(subscribe, () => problem);

export type FolderFailure = "denied" | "gone" | "empty" | "silent";
export function explainFailure(why: FolderFailure, name: string): FolderProblem {
  switch (why) {
    case "gone":
      return {
        title: `Non trovo la cartella «${name}»`,
        text: "Se è su un disco esterno, controlla che sia collegato e acceso, poi tocca Riprova. Se l'hai spostata, sceglila di nuovo.",
      };
    case "empty":
      return {
        title: `La cartella «${name}» risulta vuota`,
        text: "Se è su un disco esterno, controlla che sia collegato, poi tocca Riprova. Altrimenti scegli la cartella che contiene la musica.",
      };
    case "silent":
      return {
        title: `In «${name}» non ho trovato musica`,
        text: "Ho guardato anche nelle sottocartelle. Scegli la cartella che contiene i tuoi brani.",
      };
    case "denied":
      return {
        title: isMac()
          ? "Il Mac non lascia leggere la musica al browser"
          : `Non ho il permesso di leggere «${name}»`,
        text: isMac()
          ? "Apri Impostazioni di Sistema, poi Privacy e sicurezza, poi File e cartelle. Sotto il nome del browser accendi Volumi rimovibili. Poi chiudi del tutto il browser con Cmd+Q, riaprilo e tocca Riprova."
          : "Controlla i permessi della cartella su questo computer, poi tocca Riprova.",
      };
  }
}
/** What the browser says when it cannot open a folder. */
const failureOf = (error: unknown): FolderFailure | null =>
  !(error instanceof DOMException) || error.name === "QuotaExceededError"
    ? null
    : error.name === "NotFoundError"
      ? "gone"
      : "denied";

/** The last check written in the diary: the same again would only take room. */
let noted = "";

/** Follows what changed in the music folder. `quiet` speaks only when something did. */
export async function runFolderSync(queryClient: QueryClient, quiet = false): Promise<void> {
  const dir = await getFolder();
  if (!dir || busy) return;
  if (!(await folderAllowed(dir, !quiet))) {
    if (!quiet) {
      toast.error("Permesso negato", {
        description: "Per ascoltare i brani devo poter leggere la cartella della musica.",
      });
    }
    return;
  }
  // Another check may have started while the browser was asking.
  if (importRunning()) return;
  setBusy(true);
  let id = quiet ? undefined : toast.loading(`Guardo dentro «${dir.name}»…`);
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["tracks"] });
  void navigator.storage?.persist?.().catch(() => false);
  try {
    let shown = 0;
    const report = await syncFolder(
      dir,
      (done, total) => {
        if (done % 100 === 0) {
          void refresh();
          void queryClient.invalidateQueries({ queryKey: ["covers"] });
        }
        if (Date.now() - shown < 250) return;
        shown = Date.now();
        id = toast.loading(`Leggo i brani: ${done} di ${total}`, {
          ...(id === undefined ? {} : { id }),
          description: "Intanto puoi già usare Onda.",
        });
      },
      quiet,
    );
    const why: FolderFailure | null =
      report.found > 0 || isNative
        ? null
        : report.unreadable > 0
          ? "denied"
          : report.empty
            ? "empty"
            : "silent";
    setProblem(why && explainFailure(why, dir.name));
    const total = (await listTracks()).filter((t) => t.path !== undefined).length;
    let removed = 0;
    if (report.missing.length > 0) {
      if (shouldAskBeforeRemoving(report.missing.length, total)) setMissing(report.missing);
      else {
        await deleteTracks(report.missing.map((t) => t.id));
        removed = report.missing.length;
      }
    }
    const parts = [
      report.added > 0 ? `aggiunti: ${report.added}` : "",
      report.changed > 0 ? `aggiornati: ${report.changed}` : "",
      report.moved > 0 ? `spostati: ${report.moved}` : "",
      report.linked > 0 ? `collegati alla cartella: ${report.linked}` : "",
      removed > 0 ? `tolti: ${removed}` : "",
    ].filter(Boolean);
    const options = { ...(id === undefined ? {} : { id }) };
    const about = `cartella: ${report.found} file, non letti ${report.unreadable}${parts.length > 0 ? `, ${parts.join(", ")}` : ""}`;
    if (about !== noted) note(about);
    noted = about;
    if (why) {
      // The page itself says what happened.
      if (id !== undefined) toast.dismiss(id);
    } else if (report.unreadable > 0) {
      toast.warning("Cartella letta solo in parte", {
        ...options,
        description: `Non sono riuscito ad aprire ${report.unreadable} tra file e cartelle: non ho tolto nulla. ${parts.join(" · ")}`,
        duration: 9000,
      });
    } else if (parts.length > 0) {
      toast.success("Libreria aggiornata", {
        ...options,
        description: `Brani ${parts.join(" · ")}`,
      });
    } else if (id !== undefined) {
      toast.success("Nessuna novità", {
        id,
        description:
          report.found === 0
            ? "Non ho trovato file musicali, nemmeno nelle sottocartelle."
            : `${countLabel(report.found)} nella cartella.`,
      });
    }
  } catch (error) {
    note(`cartella non letta: ${String(error)}`);
    const full = error instanceof DOMException && error.name === "QuotaExceededError";
    const why = isNative ? null : failureOf(error);
    if (why) {
      setProblem(explainFailure(why, dir.name));
      if (id !== undefined) toast.dismiss(id);
    } else if (id !== undefined || full) {
      toast.error(full ? "Spazio sul dispositivo esaurito" : "Non riesco a leggere la cartella", {
        ...(id === undefined ? {} : { id }),
        description: full
          ? "Libera un po' di spazio e riprova: riparto da dove sono arrivato."
          : "Riprova, oppure sceglila di nuovo da Aggiungi.",
      });
    }
  } finally {
    setBusy(false);
    await queryClient.invalidateQueries();
  }
}
