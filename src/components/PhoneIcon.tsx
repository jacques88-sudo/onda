import { useNavigate } from "@tanstack/react-router";
import { ListStart, Shuffle, Smartphone } from "lucide-react";
import { useEffect, useSyncExternalStore } from "react";
import { toast } from "sonner";

import { usePlayer } from "@/components/player/PlayerProvider";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useCoverUrl, usePlaysLoaded } from "@/hooks/use-library";
import { usePlaylistCovers } from "@/hooks/use-settings";
import type { Track } from "@/lib/music";
import { addIcon, takeOpened, takesIcons } from "@/lib/native";
import {
  askToPlay,
  drawIcon,
  onRequest,
  readRequest,
  takeRequest,
  waitingRequest,
  writeRequest,
  type IconList,
} from "@/lib/phone-icon";

/** Kept running by the frame of the app: opens the playlist touched on the home screen. */
export function usePhoneIcons(): void {
  const navigate = useNavigate();
  useEffect(() => {
    const receive = () => {
      const request = readRequest(takeOpened());
      if (!request) return;
      askToPlay(request);
      const { kind, id } = request;
      if (kind === "liked") void navigate({ to: "/favorites" });
      else if (kind === "auto")
        void navigate({ to: "/playlists/auto/$kind", params: { kind: id } });
      else if (kind === "smart")
        void navigate({ to: "/playlists/smart/$smartId", params: { smartId: id } });
      else void navigate({ to: "/playlists/$playlistId", params: { playlistId: id } });
    };
    receive();
    window.addEventListener("onda:open", receive);
    return () => window.removeEventListener("onda:open", receive);
  }, [navigate]);
}

/**
 * Puts the playlist of this page on the home screen of the phone, and plays it when the page
 * was opened from there. To be shown once the songs are known.
 */
export function PhoneIcon({
  kind,
  id,
  name,
  tracks,
}: IconList & { name: string; tracks: Track[] }) {
  const { decks, playTracks } = usePlayer();
  const waiting = useSyncExternalStore(onRequest, waitingRequest);
  // Some playlists are made from the listens: before those, they would hold the wrong songs.
  const ready = usePlaysLoaded() && decks !== null;
  const chosen = usePlaylistCovers()[id];
  const cover = useCoverUrl(chosen ?? tracks.find((t) => t.cover_id)?.cover_id);

  useEffect(() => {
    if (!waiting || !ready) return;
    const request = takeRequest({ kind, id });
    if (!request) return;
    const { shuffle } = request;
    playTracks(tracks, shuffle ? Math.floor(Math.random() * tracks.length) : 0, { shuffle });
  }, [waiting, ready, kind, id, tracks, playTracks]);

  if (!takesIcons || tracks.length === 0) return null;

  const add = (shuffle: boolean) => {
    const liked = kind === "liked";
    drawIcon(liked ? undefined : cover, name, liked)
      .then((picture) => addIcon(writeRequest({ kind, id, shuffle }), name, picture))
      .catch(() => toast.error("Non riesco a creare l'icona. Riprova."));
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="secondary" size="lg" className="rounded-full px-5">
          <Smartphone /> Icona sul telefono
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="center" className="w-64">
        <DropdownMenuItem className="min-h-11" onSelect={() => add(false)}>
          <ListStart /> Parte dal primo brano
        </DropdownMenuItem>
        <DropdownMenuItem className="min-h-11" onSelect={() => add(true)}>
          <Shuffle /> Parte in ordine casuale
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
