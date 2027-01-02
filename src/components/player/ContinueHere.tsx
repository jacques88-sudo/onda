import { Link } from "@tanstack/react-router";
import { Play, X } from "lucide-react";

import { Cover } from "@/components/Cover";
import { usePlayer } from "@/components/player/PlayerProvider";
import { Button } from "@/components/ui/button";
import type { ListeningOffer } from "@/hooks/use-listening";
import { fromPlace, isAlive, onPlace, positionNow, thisPlace } from "@/lib/listening";
import { albumOf } from "@/lib/music";
import { takesFromMac } from "@/lib/native";
import { formatDuration } from "@/lib/queue";
import { cn } from "@/lib/utils";

/** What was playing on the other device, to go on with it on this one. */
export function ContinueHere({
  listening: { offer, resume, refuse },
}: {
  listening: ListeningOffer;
}) {
  const { current } = usePlayer();
  if (!offer) return null;
  const { listening, found } = offer;
  const track = found?.tracks[found.index];
  const alive = isAlive(listening, Date.now());
  return (
    <section
      aria-label="Riprendi la musica"
      className={cn(
        "fixed inset-x-3 z-40 rounded-2xl border border-border bg-popover p-3 shadow-lg md:left-auto md:right-5 md:w-96",
        current
          ? "bottom-[calc(var(--nav-h)+var(--player-h)+env(safe-area-inset-bottom)+0.75rem)] md:bottom-24"
          : "bottom-[calc(var(--nav-h)+env(safe-area-inset-bottom)+0.75rem)] md:bottom-5",
      )}
    >
      <div className="flex items-center gap-3">
        <Cover
          coverId={track?.cover_id}
          seed={track ? albumOf(track) : listening.title}
          className="size-14"
        />
        <div className="min-w-0 flex-1">
          <p className="text-xs text-muted-foreground">
            {alive
              ? `In ascolto ${onPlace(listening.place)}`
              : `Continua ${fromPlace(listening.place)}`}
          </p>
          <p className="truncate text-sm font-semibold">{listening.title}</p>
          <p className="truncate text-xs text-muted-foreground">{listening.artist}</p>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="Non ora"
          onClick={refuse}
          className="size-11 self-start rounded-full"
        >
          <X />
        </Button>
      </div>
      {track ? (
        <Button type="button" onClick={resume} className="mt-3 h-11 w-full rounded-full">
          <Play className="fill-current" /> Riprendi da{" "}
          {formatDuration(positionNow(listening, Date.now()))}
        </Button>
      ) : (
        <p className="mt-3 text-sm text-pretty">
          Questo brano non è {onPlace(thisPlace())}.{" "}
          {takesFromMac && listening.place === "Mac" && (
            <Link
              to="/discover"
              search={{ tab: "mac" }}
              className="font-medium text-primary underline"
            >
              Scaricalo dal Mac
            </Link>
          )}
        </p>
      )}
    </section>
  );
}
