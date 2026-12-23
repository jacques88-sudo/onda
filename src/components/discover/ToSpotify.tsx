import { Check, Copy, ExternalLink, ListMusic } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { Suggestion } from "@/lib/discover";
import { countLabel } from "@/lib/music";
import { asLines } from "@/lib/wanted";

/** What the service below takes at once for free. */
const MOST = 500;
const SERVICE = "https://www.tunemymusic.com/transfer/freetext-to-spotify";

/**
 * Spotify lets only paying listeners connect an app of their own. A service that makes a playlist
 * from a written list works for everybody: here the list is copied, and the listener pastes it.
 */
export function ToSpotify({ songs }: { songs: readonly Suggestion[] }) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const some = songs.slice(0, MOST);

  async function copy() {
    try {
      await navigator.clipboard.writeText(asLines(some));
      setCopied(true);
    } catch {
      toast.error("Non riesco a copiare l'elenco.");
    }
  }

  return (
    <>
      <Button
        type="button"
        variant="secondary"
        size="sm"
        className="rounded-full"
        onClick={() => {
          setCopied(false);
          setOpen(true);
        }}
      >
        <ListMusic /> Playlist su Spotify
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Playlist su Spotify</DialogTitle>
            <DialogDescription>
              La crea TuneMyMusic, un sito esterno a Onda: ti chiederà di entrare con il tuo account
              Spotify.
            </DialogDescription>
          </DialogHeader>
          <ol className="grid list-decimal gap-2 pl-5 text-sm marker:font-semibold">
            <li>Copia l'elenco dei brani.</li>
            <li>Apri TuneMyMusic e incollalo nel riquadro del testo.</li>
            <li>Scegli Spotify, entra e avvia il trasferimento.</li>
          </ol>
          {songs.length > MOST && (
            <p className="text-sm text-muted-foreground">
              Gratis ne accetta {MOST} alla volta: copio i primi {MOST} su {songs.length}.
            </p>
          )}
          <div className="grid gap-2">
            <Button type="button" className="rounded-full" onClick={() => void copy()}>
              {copied ? <Check /> : <Copy />}
              <span aria-live="polite">
                {copied
                  ? `Copiati: ${countLabel(some.length)}`
                  : `Copia ${countLabel(some.length)}`}
              </span>
            </Button>
            <Button asChild variant={copied ? "default" : "secondary"} className="rounded-full">
              <a href={SERVICE} target="_blank" rel="noopener noreferrer">
                <ExternalLink /> Apri TuneMyMusic
              </a>
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
