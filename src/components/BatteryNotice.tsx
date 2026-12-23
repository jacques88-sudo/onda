import { BatteryWarning } from "lucide-react";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { batteryLimited, openAppSettings } from "@/lib/native";

/** With this setting of the phone the music cannot start again when the screen is off. */
export function BatteryNotice() {
  const [limited, setLimited] = useState(batteryLimited);
  useEffect(() => {
    // The setting is changed in a window of Android, which does not tell when it closes.
    const look = () => setLimited(batteryLimited());
    const timer = setInterval(look, limited ? 1000 : 30_000);
    window.addEventListener("onda:seen", look);
    document.addEventListener("visibilitychange", look);
    return () => {
      clearInterval(timer);
      window.removeEventListener("onda:seen", look);
      document.removeEventListener("visibilitychange", look);
    };
  }, [limited]);
  if (!limited) return null;
  return (
    <section
      aria-label="Batteria"
      className="mb-6 grid gap-4 rounded-2xl border border-primary/50 bg-card p-4 sm:p-6"
    >
      <div className="flex gap-3">
        <BatteryWarning aria-hidden className="size-6 shrink-0 text-primary" />
        <div>
          <h2 className="font-bold">Il telefono limita Onda</h2>
          <p className="mt-1 text-sm text-pretty text-muted-foreground">
            A schermo spento la musica può fermarsi e non ripartire. Apri le impostazioni e tocca
            Batteria: scegli “Senza restrizioni”, oppure spegni la sospensione avanzata.
          </p>
        </div>
      </div>
      <Button className="justify-self-start" onClick={openAppSettings}>
        Apri le impostazioni
      </Button>
    </section>
  );
}
