import { useQueryClient } from "@tanstack/react-query";
import { FolderOpen, FolderX } from "lucide-react";
import { useEffect, useRef } from "react";

import { ImportButton } from "@/components/ImportButton";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { useFolder } from "@/lib/folder";
import {
  importRunning,
  keepMissing,
  removeMissing,
  runFolderSync,
  useFolderProblem,
  useImportBusy,
  useMissingTracks,
} from "@/lib/import-run";
import { countLabel } from "@/lib/music";
import { isNative, NativeDir } from "@/lib/native";

const needsPermission = async () =>
  isNative && (await new NativeDir().queryPermission()) !== "granted";

/**
 * The folder is checked by itself when the app opens, and when the listener comes back to it: on
 * the phone it can stay open for days, while songs arrive from the computer.
 */
const EVERY = 30_000;
let checked = 0;

/** Keeps the library in step with the music folder and asks when only the listener can decide. */
export function FolderSync() {
  const queryClient = useQueryClient();
  const { locked } = useFolder();
  const busy = useImportBusy();
  const missing = useMissingTracks();
  const problem = useFolderProblem();

  useEffect(() => {
    let news = false;
    const look = async () => {
      if (document.hidden || importRunning()) return;
      if (!news && checked > 0 && Date.now() - checked < EVERY) return;
      news = false;
      const first = checked === 0;
      checked = Date.now();
      // The app asks for the music as soon as it opens the first time.
      const ask = first && (await needsPermission());
      await runFolderSync(queryClient, !ask);
    };
    const back = () => void look();
    // Opened by the car with the phone in a pocket, it looks when somebody does.
    back();
    // The Android app hears of the songs that arrive.
    const onNews = () => {
      news = true;
      back();
    };
    // What arrived during a check waits for the next.
    const timer = setInterval(() => news && back(), 5000);
    document.addEventListener("visibilitychange", back);
    window.addEventListener("onda:seen", back);
    window.addEventListener("onda:music", onNews);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", back);
      window.removeEventListener("onda:seen", back);
      window.removeEventListener("onda:music", onNews);
    };
  }, [queryClient]);

  // Playing a track can reopen the folder too: look at it then.
  const wasLocked = useRef(false);
  useEffect(() => {
    const reopened = wasLocked.current && !locked;
    wasLocked.current = locked;
    if (!reopened) return;
    // Let the track that was tapped start first.
    const timer = setTimeout(() => void runFolderSync(queryClient, true), 4000);
    return () => clearTimeout(timer);
  }, [locked, queryClient]);

  return (
    <>
      {locked && !busy && (
        <div className="mx-auto w-full max-w-5xl px-4 pt-4 sm:px-8">
          <button
            type="button"
            onClick={() => void runFolderSync(queryClient)}
            className="grid min-h-12 w-full grid-cols-[auto_minmax(0,1fr)] items-center gap-3 rounded-2xl bg-accent px-4 py-3 text-left text-sm font-medium"
          >
            <FolderOpen aria-hidden className="size-5 text-primary" />
            {isNative
              ? "Tocca qui per far leggere a Onda la tua musica"
              : "Tocca qui per riaprire la cartella della musica"}
          </button>
        </div>
      )}
      {problem && !locked && (
        <div className="mx-auto w-full max-w-5xl px-4 pt-4 sm:px-8">
          <section
            role="alert"
            aria-label={problem.title}
            className="grid grid-cols-[auto_minmax(0,1fr)] gap-3 rounded-2xl bg-accent p-4 text-sm"
          >
            <FolderX aria-hidden className="size-5 text-primary" />
            <div>
              <p className="font-semibold">{problem.title}</p>
              <p className="mt-1 text-pretty">{problem.text}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button
                  type="button"
                  className="rounded-full"
                  disabled={busy}
                  onClick={() => void runFolderSync(queryClient)}
                >
                  Riprova
                </Button>
                <ImportButton
                  label="Scegli la musica"
                  variant="secondary"
                  className="rounded-full"
                />
              </div>
            </div>
          </section>
        </div>
      )}
      <AlertDialog open={missing.length > 0} onOpenChange={(open) => !open && keepMissing()}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {missing.length === 1
                ? "Un brano non è più nella cartella"
                : `${countLabel(missing.length)} non sono più nella cartella`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              Per esempio «{missing[0]?.title}». Se li hai cancellati tu, toglili anche da Onda:
              usciranno dalle playlist e dai preferiti. Se non te lo aspettavi, tienili e controlla
              la cartella.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Tienili</AlertDialogCancel>
            <AlertDialogAction onClick={() => void removeMissing(queryClient)}>
              Toglili da Onda
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
