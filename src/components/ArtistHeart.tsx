import { Heart } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useLovedArtists } from "@/hooks/use-settings";
import { isLoved } from "@/lib/loved-artists";
import { cn } from "@/lib/utils";

/** The heart of an artist: "Novità" follows those who have one. */
export function ArtistHeart({ name }: { name: string }) {
  const [loved, toggle] = useLovedArtists();
  const on = isLoved(loved, name);
  return (
    <Button
      type="button"
      size="icon"
      variant="secondary"
      className={cn("size-11 shrink-0 rounded-full", on && "text-primary")}
      aria-label={`Mi piace ${name}`}
      aria-pressed={on}
      onClick={() => toggle(name)}
    >
      <Heart className={cn(on && "fill-current")} />
    </Button>
  );
}
