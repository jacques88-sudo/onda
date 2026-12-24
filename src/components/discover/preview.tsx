import { Loader2, Pause, Play } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { usePlayer } from "@/components/player/PlayerProvider";

/** Plays the 30 second taste of one song at a time, with the listener's own music paused. */
export function usePreview() {
  const player = usePlayer();
  // Rows are not drawn again at every change, so what they hold must read the player as it is now.
  const latest = useRef(player);
  latest.current = player;
  const audio = useRef<HTMLAudioElement | null>(null);
  const [state, setState] = useState<{ id: string; loading: boolean } | null>(null);
  const wanted = useRef<string | null>(null);

  const stop = useCallback(() => {
    wanted.current = null;
    audio.current?.pause();
    setState(null);
  }, []);
  useEffect(() => stop, [stop]);
  // The listener's own music has started again.
  useEffect(() => {
    if (player.playing) stop();
  }, [player.playing, stop]);

  async function toggle(id: string, find: () => Promise<string | null>) {
    if (wanted.current === id) {
      stop();
      return;
    }
    audio.current?.pause();
    if (latest.current.playing) latest.current.toggle();
    wanted.current = id;
    setState({ id, loading: true });
    try {
      const url = await find();
      if (wanted.current !== id) return;
      if (!url) {
        stop();
        toast.info("Qui non c'è un assaggio: provalo su YouTube o Spotify dal menu ⋮.");
        return;
      }
      const sound = (audio.current ??= new Audio());
      sound.onended = stop;
      sound.src = url;
      await sound.play();
      if (wanted.current === id) setState({ id, loading: false });
      else sound.pause();
    } catch {
      if (wanted.current !== id) return;
      stop();
      toast.error("Non riesco a far partire l'assaggio. Controlla la connessione e riprova.");
    }
  }

  return { state, toggle, stop };
}

export type Preview = ReturnType<typeof usePreview>;

/** A picture that plays its taste when touched. */
export function PreviewCover({
  preview,
  id,
  find,
  cover,
  title,
}: {
  preview: Preview;
  id: string;
  /** Null when there is nothing to listen to. */
  find: (() => Promise<string | null>) | null;
  cover: string;
  title: string;
}) {
  const active = preview.state?.id === id;
  return (
    <button
      type="button"
      disabled={!find}
      onClick={() => find && void preview.toggle(id, find)}
      aria-label={`${active ? "Ferma" : "Ascolta un assaggio di"} ${title}`}
      className="relative size-14 overflow-hidden rounded-xl bg-muted"
    >
      {cover && (
        <img
          src={cover}
          alt=""
          loading="lazy"
          width={56}
          height={56}
          className="size-full object-cover"
        />
      )}
      {find && (
        <span className="absolute inset-0 m-auto flex size-8 items-center justify-center rounded-full bg-black/60 text-white [&_svg]:size-4">
          {active && preview.state?.loading ? (
            <Loader2 className="animate-spin" />
          ) : active ? (
            <Pause className="fill-current" />
          ) : (
            <Play className="fill-current" />
          )}
        </span>
      )}
    </button>
  );
}
