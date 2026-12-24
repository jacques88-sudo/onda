import { Copy, SlidersHorizontal } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { describeTastes, listTastes, MOST_TASTES, tasteName, type Listens } from "@/lib/discover";
import type { Track } from "@/lib/music";
import { isNative } from "@/lib/native";

/** Genres shown at first; the others are behind a button. */
const FEW = 12;

/** What the listener wants more of in "Scopri". */
export function Tastes({
  tracks,
  listens,
  value,
  disabled,
  onSave,
}: {
  tracks: readonly Track[];
  listens: Listens;
  value: readonly string[];
  disabled: boolean;
  onSave: (tastes: string[]) => void;
}) {
  const [picked, setPicked] = useState<string[] | null>(null);
  const [all, setAll] = useState(false);
  const { folders, genres } = useMemo(() => listTastes(tracks), [tracks]);
  const chosen = picked ?? [];
  const shown = all ? genres : genres.filter((g, i) => i < FEW || chosen.includes(g));

  const chip = (taste: string) => (
    <Chip
      key={taste}
      on={chosen.includes(taste)}
      onClick={() => {
        if (chosen.includes(taste)) setPicked(chosen.filter((t) => t !== taste));
        else if (chosen.length < MOST_TASTES) setPicked([...chosen, taste]);
        else toast.info(`Puoi sceglierne ${MOST_TASTES}: togline uno per cambiarlo.`);
      }}
    >
      {tasteName(taste)}
    </Chip>
  );

  return (
    <>
      <Button
        type="button"
        variant="secondary"
        size="sm"
        className="max-w-full rounded-full"
        disabled={disabled}
        onClick={() => setPicked([...value])}
      >
        <SlidersHorizontal />
        <span className="truncate">
          {value.length > 0 ? `Generi: ${value.map(tasteName).join(", ")}` : "Generi"}
        </span>
      </Button>
      <Dialog open={picked !== null} onOpenChange={(open) => !open && setPicked(null)}>
        <DialogContent className="max-h-[92dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Cosa vuoi di più?</DialogTitle>
            <DialogDescription>
              Scegline fino a {MOST_TASTES}: i brani nuovi partono dai tuoi artisti di questi
              generi, più spesso da quelli che ascolti di più. Senza scelte vale tutta la libreria.
            </DialogDescription>
          </DialogHeader>
          {folders.length > 0 && (
            <div role="group" aria-label="Cartelle" className="flex flex-wrap gap-2">
              {folders.map(chip)}
            </div>
          )}
          <div role="group" aria-label="Generi" className="flex flex-wrap gap-2">
            {shown.map(chip)}
            {genres.length > FEW && (
              <button
                type="button"
                onClick={() => setAll(!all)}
                className="min-h-9 rounded px-2 text-sm font-semibold text-primary"
              >
                {all ? "Mostra meno" : "Tutti i generi"}
              </button>
            )}
          </div>
          {isNative && (
            <p className="text-sm text-muted-foreground">
              La lista del lunedì la prepara Claude, che non vede né la scelta né i tuoi ascolti.
              Copiali qui e incollali nella chat del progetto.
            </p>
          )}
          <DialogFooter className="gap-2">
            {isNative && (
              <Button
                type="button"
                variant="secondary"
                className="rounded-full"
                onClick={() =>
                  navigator.clipboard.writeText(describeTastes(chosen, listens)).then(
                    () => toast.success("Copiato: incollalo nella chat."),
                    () => toast.error("Non riesco a copiare."),
                  )
                }
              >
                <Copy /> Copia per Claude
              </Button>
            )}
            <Button
              type="button"
              className="rounded-full"
              onClick={() => {
                setPicked(null);
                onSave(chosen);
              }}
            >
              Salva e cerca brani
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
