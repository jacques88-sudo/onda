import { Check, Copy, Radio } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { canHear, hearing, openHearing } from "@/lib/native";
import { readUnread } from "@/lib/unread";

const TRIED = "onda-shazam-tried";

/** Lets Onda pick up by itself the songs Shazam recognises, from its notification. */
export function ShazamCard() {
  const [on, setOn] = useState(hearing);
  const [tried, setTried] = useState(() => localStorage.getItem(TRIED) !== null);
  const [unread, setUnread] = useState(readUnread);

  useEffect(() => {
    // The switch is in the settings of the phone: look again on the way back.
    const look = () => {
      setOn(hearing());
      setUnread(readUnread());
    };
    document.addEventListener("visibilitychange", look);
    window.addEventListener("focus", look);
    window.addEventListener("onda:unread", look);
    return () => {
      document.removeEventListener("visibilitychange", look);
      window.removeEventListener("focus", look);
      window.removeEventListener("onda:unread", look);
    };
  }, []);

  useEffect(() => {
    if (on || !tried) return;
    // The phone may take a moment to put the switch into effect.
    const timer = setInterval(() => setOn(hearing()), 1500);
    return () => clearInterval(timer);
  }, [on, tried]);

  if (!canHear) return null;

  const connect = () => {
    localStorage.setItem(TRIED, "1");
    setTried(true);
    openHearing(false);
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(unread.join("\n"));
      toast.success("Copiato", { description: "Ora puoi incollarlo dove vuoi." });
    } catch {
      toast.error("Non riesco a copiare.");
    }
  };

  return (
    <section
      aria-label="Collegamento a Shazam"
      className="mb-5 grid gap-3 rounded-2xl border border-border bg-card p-4"
    >
      <div className="flex items-start gap-3">
        {on ? (
          <Check className="mt-0.5 size-5 shrink-0 text-primary" />
        ) : (
          <Radio className="mt-0.5 size-5 shrink-0 text-primary" />
        )}
        <div>
          <h2 className="font-semibold">{on ? "Shazam è collegato" : "Collega Shazam"}</h2>
          <p className="mt-1 text-sm text-pretty text-muted-foreground">
            {on
              ? "Avvia Shazam dalla tendina del telefono: il brano riconosciuto entra qui da solo, anche se Onda è chiusa."
              : "I brani che riconosci dalla tendina del telefono entrano qui da soli. Android chiede l'accesso a tutte le notifiche: Onda legge solo quelle di Shazam, e dal telefono escono solo titolo e artista, per cercare la copertina su Deezer."}
          </p>
        </div>
      </div>
      {!on && (
        <Button type="button" className="justify-self-start rounded-full" onClick={connect}>
          Collega Shazam
        </Button>
      )}
      {!on && tried && (
        <div className="grid gap-2 text-sm text-pretty text-muted-foreground">
          <p>
            Se il telefono dice che l'impostazione è limitata, apri le informazioni di Onda, tocca i
            tre puntini in alto a destra e consenti le impostazioni con limitazioni. Poi torna qui e
            tocca di nuovo Collega Shazam.
          </p>
          <Button
            type="button"
            variant="secondary"
            className="justify-self-start rounded-full"
            onClick={() => openHearing(true)}
          >
            Informazioni di Onda
          </Button>
        </div>
      )}
      {on && unread.length > 0 && (
        <div className="grid gap-2 text-sm text-muted-foreground">
          <p>Shazam ha mostrato qualcosa che non ho capito.</p>
          <Button
            type="button"
            variant="secondary"
            className="justify-self-start rounded-full"
            onClick={() => void copy()}
          >
            <Copy /> Copia cosa ha scritto
          </Button>
        </div>
      )}
    </section>
  );
}
