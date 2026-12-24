import { Bluetooth, Headphones, Smartphone } from "lucide-react";
import { useEffect, useState } from "react";

import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { usePlayback, useSound } from "@/hooks/use-settings";
import type { OutputKind } from "@/lib/output";
import { EQ_BANDS, EQ_PRESETS, EQ_RANGE, FADE_CHOICES, type EqPreset } from "@/lib/settings";
import { cn } from "@/lib/utils";

const bandLabel = (hz: number) => (hz >= 1000 ? `${hz / 1000} kHz` : `${hz} Hz`);
const gainLabel = (db: number) => `${db > 0 ? "+" : ""}${db} dB`;

const OUTPUT_ICONS = { bluetooth: Bluetooth, wired: Headphones, speaker: Smartphone };
function OutputIcon({ kind }: { kind: OutputKind }) {
  const Icon = OUTPUT_ICONS[kind];
  return <Icon aria-hidden className="size-5 shrink-0 text-primary" />;
}

/** Equalizer with presets, one for each device, and loudness levelling; used in settings and in the player. */
export function SoundControls() {
  const [sound, save, output] = useSound();
  const [playback, savePlayback] = usePlayback();
  const [apple, setApple] = useState(false);

  useEffect(() => {
    const touchMac = navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1;
    setApple(/iPad|iPhone|iPod/.test(navigator.userAgent) || touchMac);
  }, []);

  return (
    <div className="grid gap-5">
      <div className="grid gap-3 border-b border-border pb-5">
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
          <div className="min-w-0">
            <Label htmlFor="overlap-on" className="text-base font-semibold">
              Sovrapponi i brani
            </Label>
            <p className="text-sm text-muted-foreground">
              Il brano nuovo entra mentre il precedente finisce.
            </p>
          </div>
          <Switch
            id="overlap-on"
            checked={playback.overlap}
            onCheckedChange={(overlap) => void savePlayback({ ...playback, overlap })}
          />
        </div>
        <div
          role="group"
          aria-label="Secondi di sovrapposizione"
          className={cn("flex flex-wrap gap-2", !playback.overlap && "opacity-50")}
        >
          {FADE_CHOICES.map((seconds) => (
            <button
              key={seconds}
              type="button"
              disabled={!playback.overlap}
              aria-pressed={playback.fade === seconds}
              onClick={() => void savePlayback({ ...playback, fade: seconds })}
              className={cn(
                "rounded-full border border-border px-3 py-1.5 text-sm font-medium transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
                playback.fade === seconds
                  ? "border-transparent bg-primary text-primary-foreground"
                  : "bg-secondary text-foreground hover:bg-accent",
              )}
            >
              {seconds} secondi
            </button>
          ))}
        </div>
        {apple && (
          <p className="text-sm text-muted-foreground">
            Su iPhone e iPad il volume lo decide il telefono: lì i due brani si sovrappongono senza
            sfumare.
          </p>
        )}
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
        <div className="min-w-0">
          <Label htmlFor="eq-on" className="text-base font-semibold">
            Equalizzatore
          </Label>
          <p className="text-sm text-muted-foreground">Regola bassi, medi e acuti a tuo gusto.</p>
        </div>
        <Switch
          id="eq-on"
          checked={sound.eq}
          onCheckedChange={(eq) => void save({ ...sound, eq })}
        />
      </div>

      {output && (
        <p className="flex items-center gap-3 rounded-xl bg-secondary p-3 text-sm">
          <OutputIcon kind={output.kind} />
          <span className="min-w-0">
            <span className="block truncate font-semibold">{output.name}</span>
            <span className="block text-muted-foreground">
              Questa regolazione vale solo qui. Con un altro dispositivo Onda usa la sua.
            </span>
          </span>
        </p>
      )}

      <div
        role="group"
        aria-label="Regolazioni dell'equalizzatore"
        aria-disabled={!sound.eq}
        className={cn("grid gap-4", !sound.eq && "opacity-50")}
      >
        <div role="group" aria-label="Preset dell'equalizzatore" className="flex flex-wrap gap-2">
          {(Object.keys(EQ_PRESETS) as (keyof typeof EQ_PRESETS)[]).map((id) => (
            <button
              key={id}
              type="button"
              disabled={!sound.eq}
              aria-pressed={sound.preset === id}
              onClick={() => void save({ ...sound, preset: id, gains: [...EQ_PRESETS[id].gains] })}
              className={cn(
                "rounded-full border border-border px-3 py-1.5 text-sm font-medium transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
                sound.preset === id
                  ? "border-transparent bg-primary text-primary-foreground"
                  : "bg-secondary text-foreground hover:bg-accent",
              )}
            >
              {EQ_PRESETS[id].label}
            </button>
          ))}
        </div>
        <div className="grid gap-3">
          {EQ_BANDS.map((hz, i) => {
            const gain = sound.gains[i] ?? 0;
            return (
              <div
                key={hz}
                className="grid grid-cols-[4rem_minmax(0,1fr)_3.5rem] items-center gap-3 text-sm"
              >
                <span className="text-muted-foreground">{bandLabel(hz)}</span>
                <Slider
                  aria-label={`Banda ${bandLabel(hz)}`}
                  disabled={!sound.eq}
                  min={-EQ_RANGE}
                  max={EQ_RANGE}
                  step={1}
                  value={[gain]}
                  onValueChange={(value) => {
                    const gains = [...sound.gains];
                    gains[i] = value[0] ?? 0;
                    void save({ ...sound, preset: "custom" satisfies EqPreset, gains });
                  }}
                />
                <span className="text-right tabular-nums">{gainLabel(gain)}</span>
              </div>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-t border-border pt-4">
        <div className="min-w-0">
          <Label htmlFor="level-on" className="text-base font-semibold">
            Stesso volume per tutti i brani
          </Label>
          <p className="text-sm text-muted-foreground">
            Onda ascolta ogni brano e abbassa quelli registrati più forte. L'insieme suona un po'
            più piano: alza una volta il volume del telefono o dell'auto.
          </p>
        </div>
        <Switch
          id="level-on"
          checked={playback.level}
          onCheckedChange={(level) => void savePlayback({ ...playback, level })}
        />
      </div>

      {apple && (
        <p className="rounded-xl bg-secondary p-3 text-sm text-muted-foreground">
          Su iPhone e iPad, con l'equalizzatore acceso la musica può fermarsi quando lo schermo si
          blocca. Se succede, spegnilo e riapri Onda.
        </p>
      )}
    </div>
  );
}
