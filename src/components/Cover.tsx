import { Music2, User } from "lucide-react";

import { useCoverUrl } from "@/hooks/use-library";
import { cn } from "@/lib/utils";

export function hueOf(seed: string): number {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) % 360;
  return h;
}

interface CoverProps {
  coverId: string | null | undefined;
  /** Text that decides the colour of the stand-in picture. */
  seed: string;
  className?: string;
  round?: boolean;
  priority?: boolean;
  /** A person, for the stand-in picture: a round cover can also be the label of a record. */
  person?: boolean;
}

export function Cover({ coverId, seed, className, round = false, priority = false, person = round }: CoverProps) {
  const url = useCoverUrl(coverId);
  const hue = hueOf(seed);
  const Icon = person ? User : Music2;
  return (
    <div
      className={cn(
        "relative aspect-square shrink-0 overflow-hidden bg-muted",
        round ? "rounded-full" : "rounded-lg",
        className,
      )}
      style={
        url
          ? undefined
          : {
              backgroundImage: `linear-gradient(135deg, oklch(0.5 0.13 ${hue}), oklch(0.3 0.09 ${(hue + 50) % 360}))`,
            }
      }
    >
      {url ? (
        <img
          src={url}
          alt=""
          loading={priority ? "eager" : "lazy"}
          decoding="async"
          fetchPriority={priority ? "high" : "auto"}
          width={640}
          height={640}
          className="size-full object-cover"
        />
      ) : (
        <Icon aria-hidden className="absolute inset-0 m-auto size-[38%] text-(--genre-ink)/75" />
      )}
    </div>
  );
}

export function Equalizer({ active }: { active: boolean }) {
  return (
    <span aria-hidden className="flex h-3.5 items-end gap-[3px]">
      {[0, 0.25, 0.5].map((delay) => (
        <span
          key={delay}
          className={cn("h-full w-[3px] rounded-full bg-primary", active ? "eq-bar" : "scale-y-50")}
          style={{ animationDelay: `${delay}s` }}
        />
      ))}
    </span>
  );
}


export function VinylRecord({ coverId, seed, playing, className }: {
  coverId: string | null | undefined;
  seed: string;
  playing: boolean;
  className?: string;
}) {
  return (
    <div
      className={cn("vinyl-record", className)}
      role="img"
      aria-label={playing ? `Disco in rotazione: ${seed}` : `Disco in pausa: ${seed}`}
    >
      <div className="vinyl-spin" data-playing={playing}>
        <Cover coverId={coverId} seed={seed} priority round person={false} className="vinyl-label" />
      </div>
    </div>
  );
}
