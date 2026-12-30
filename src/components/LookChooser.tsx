import { Check } from "lucide-react";

import { HomeArt } from "@/components/HomeArt";
import { Chip } from "@/components/ui/chip";
import { useLook } from "@/hooks/use-settings";
import { ARTS, THEMES, type ArtId, type ThemeId } from "@/lib/look";

const SHOWN = ["magenta", "orange", "yellow", "teal", "violet"] as const;

/** The colours to pick from, each on a small piece of Onda, and the drawing of the home. */
export function LookChooser() {
  const [look, save] = useLook();
  return (
    <>
      <h3 className="mb-2 font-semibold">Colori</h3>
      <ul className="-mx-1.5 grid grid-cols-2 gap-1 sm:grid-cols-3">
        {(Object.keys(THEMES) as ThemeId[]).map((theme) => (
          <li key={theme}>
            <button
              type="button"
              aria-pressed={look.theme === theme}
              onClick={() => void save({ ...look, theme })}
              className="look-choice"
            >
              <span data-theme={theme} aria-hidden className="look-sample">
                {look.art !== "none" && <HomeArt art={look.art} theme={theme} />}
                <span className="look-dots">
                  {SHOWN.map((name) => (
                    <i key={name} style={{ background: `var(--${name})` }} />
                  ))}
                </span>
              </span>
              <span className="look-name">
                {THEMES[theme]} {look.theme === theme && <Check aria-hidden />}
              </span>
            </button>
          </li>
        ))}
      </ul>
      <h3 className="mt-5 mb-3 font-semibold">Disegno della Home</h3>
      <div className="flex flex-wrap gap-2">
        {(Object.keys(ARTS) as ArtId[]).map((art) => (
          <Chip key={art} on={look.art === art} onClick={() => void save({ ...look, art })}>
            {ARTS[art]}
          </Chip>
        ))}
      </div>
    </>
  );
}
