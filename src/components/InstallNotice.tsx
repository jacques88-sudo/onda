import { Share } from "lucide-react";

import { isApple, isInstalled } from "@/lib/apple";

/**
 * On an iPhone the icon on the home screen has its own space: songs added in Safari are not found
 * there, and Safari may delete them. So the icon comes first.
 */
export function InstallNotice() {
  if (!isApple() || isInstalled()) return null;
  return (
    <section
      aria-label="Metti Onda sul telefono"
      className="mb-6 flex gap-3 rounded-2xl border border-primary/50 bg-card p-4 sm:p-6"
    >
      <Share aria-hidden className="size-6 shrink-0 text-primary" />
      <div>
        <h2 className="font-bold">Prima metti Onda tra le tue app</h2>
        <ol className="mt-1 list-decimal pl-5 text-sm text-pretty text-muted-foreground">
          <li>In Safari tocca Condividi.</li>
          <li>Scegli “Aggiungi alla schermata Home”.</li>
          <li>Apri Onda dalla nuova icona e aggiungi lì i tuoi brani.</li>
        </ol>
        <p className="mt-2 text-sm text-pretty text-muted-foreground">
          I brani aggiunti qui in Safari non si vedono nell'app.
        </p>
      </div>
    </section>
  );
}
