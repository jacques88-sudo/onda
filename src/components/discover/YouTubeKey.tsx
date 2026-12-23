import { ExternalLink, Loader2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { checkKey, YouTubeError } from "@/lib/youtube";

const CONSOLE = "https://console.cloud.google.com";

function Out({ href, children }: { href: string; children: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-1 font-semibold text-primary underline underline-offset-2"
    >
      {children} <ExternalLink aria-hidden className="size-3.5" />
    </a>
  );
}

/** How to make the free key that finds the videos, and where to put it. */
export function YouTubeKey({
  open,
  onOpenChange,
  onSave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSave: (key: string) => Promise<void>;
}) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);

  async function save(event: FormEvent) {
    event.preventDefault();
    const key = text.trim();
    if (!key) return;
    setBusy(true);
    try {
      await checkKey(key);
      toast.dismiss("youtube-key");
      setText("");
      onOpenChange(false);
      await onSave(key);
    } catch (error) {
      toast.error(
        error instanceof YouTubeError && error.reason === "network"
          ? "Google non risponde. Controlla la connessione e riprova."
          : "Google non accetta questa chiave. Se l'hai appena creata aspetta cinque minuti, poi controlla i passaggi 2 e 4.",
        { id: "youtube-key", duration: 10_000 },
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Brani interi con YouTube</DialogTitle>
          <DialogDescription>
            Per trovare i video serve una chiave gratuita di Google. Si crea una volta sola.
          </DialogDescription>
        </DialogHeader>
        <ol className="grid list-decimal gap-3 pl-5 text-sm marker:font-semibold">
          <li>
            <Out href={`${CONSOLE}/projectcreate`}>Crea un progetto</Out> con il tuo account Google
            e chiamalo Onda.
          </li>
          <li>
            <Out href={`${CONSOLE}/apis/library/youtube.googleapis.com`}>
              Apri YouTube Data API v3
            </Out>{" "}
            e premi Abilita.
          </li>
          <li>
            <Out href={`${CONSOLE}/apis/credentials`}>Apri Credenziali</Out>, premi Crea credenziali
            e scegli Chiave API.
          </li>
          <li>
            Limita la chiave: tra le applicazioni scegli Siti web e scrivi{" "}
            <span className="font-mono break-all select-all">{location.origin}/*</span>, tra le API
            scegli solo YouTube Data API v3.
          </li>
          <li>Copia la chiave e incollala qui sotto.</li>
        </ol>
        <form className="grid gap-2" onSubmit={(event) => void save(event)}>
          <Label htmlFor="youtube-key">La tua chiave</Label>
          <Input
            id="youtube-key"
            value={text}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            onChange={(event) => setText(event.target.value)}
          />
          <Button type="submit" className="rounded-full" disabled={busy || !text.trim()}>
            {busy && <Loader2 className="animate-spin" />} Prova e salva
          </Button>
        </form>
        <p className="text-xs text-muted-foreground">
          La chiave resta su questo dispositivo e non entra nei backup. I nomi dei brani da cercare
          vanno a YouTube, e usandolo accetti i{" "}
          <Out href="https://www.youtube.com/t/terms">Termini di YouTube</Out> e la{" "}
          <Out href="https://policies.google.com/privacy">privacy di Google</Out>.
        </p>
      </DialogContent>
    </Dialog>
  );
}
