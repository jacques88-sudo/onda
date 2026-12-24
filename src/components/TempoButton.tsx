import { useQueryClient } from "@tanstack/react-query";
import { AudioLines, Loader2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { FolderLockedError } from "@/lib/folder";
import { hear, heardOf } from "@/lib/hear";
import type { Track } from "@/lib/music";
import { byTempo } from "@/lib/tempo";

const bpmOf = (track: Track) => {
  const { bpm } = heardOf(track);
  return bpm === undefined ? {} : { bpm };
};

/** Puts songs in order of rhythm. The first time it listens to each of them, on the device. */
export function TempoButton({
  tracks,
  auto = false,
  onOrder,
}: {
  tracks: readonly Track[];
  /** Listens by itself to the songs still without a rhythm. */
  auto?: boolean;
  onOrder?: (tracks: Track[]) => void;
}) {
  const queryClient = useQueryClient();
  const [progress, setProgress] = useState<{ done: number; of: number } | null>(null);
  const run = useRef(0);
  useEffect(
    () => () => {
      run.current++;
    },
    [],
  );

  const listen = useCallback(
    async (list: readonly Track[], then?: (tracks: Track[]) => void) => {
      const mine = ++run.current;
      const all = list.map((t) => ({ ...t, ...bpmOf(t) }));
      const todo = all.flatMap((t, i) => (t.bpm === undefined ? [i] : []));
      setProgress({ done: 0, of: todo.length });
      let unread = 0;
      try {
        for (const [n, i] of todo.entries()) {
          const track = all[i]!;
          try {
            const { bpm } = await hear(track, n === 0);
            all[i] = { ...track, bpm };
          } catch (error) {
            if (error instanceof FolderLockedError) throw error;
            unread++;
          }
          if (run.current !== mine) return;
          setProgress({ done: n + 1, of: todo.length });
        }
        if (unread > 0 && unread === todo.length) {
          toast.error("Non riesco a leggere questi brani.");
          return;
        }
        then?.(byTempo(all));
      } catch {
        toast.error("Per ascoltare i brani devo poter leggere la cartella della musica.");
      } finally {
        await queryClient.invalidateQueries({ queryKey: ["tracks"] });
        if (run.current === mine) setProgress(null);
      }
    },
    [queryClient],
  );

  const wanted = auto && tracks.some((t) => heardOf(t).bpm === undefined);
  const once = useRef(false);
  useEffect(() => {
    if (!wanted || once.current) return;
    once.current = true;
    void listen(tracks);
  }, [wanted, tracks, listen]);

  if (progress === null && !onOrder) return null;
  return (
    <Button
      type="button"
      variant="secondary"
      size="lg"
      className="rounded-full px-5"
      disabled={progress !== null}
      onClick={() => void listen(tracks, onOrder)}
    >
      {progress === null ? (
        <>
          <AudioLines /> Riordina per ritmo
        </>
      ) : (
        <span role="status" className="flex items-center gap-2">
          <Loader2 aria-hidden className="animate-spin" /> Ascolto il ritmo: {progress.done} di{" "}
          {progress.of}
        </span>
      )}
    </Button>
  );
}
