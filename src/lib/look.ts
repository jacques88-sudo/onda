/** The colours of Onda and the drawing of its home, as the listener wants them. */

export const LOOK = "look";

/** The colours themselves are in themes.css; those of "onda" in styles.css. */
export const THEMES = {
  onda: "Onda",
  mare: "Mare",
  bosco: "Bosco",
  velluto: "Velluto",
  neon: "Neon",
  carbone: "Carbone",
} as const;
export type ThemeId = keyof typeof THEMES;

export const ARTS = {
  waves: "Onde",
  record: "Vinile",
  bars: "Equalizzatore",
  sunset: "Tramonto",
  none: "Nessuno",
} as const;
export type ArtId = keyof typeof ARTS;

export interface Look {
  theme: ThemeId;
  art: ArtId;
}
export const DEFAULT_LOOK: Look = { theme: "onda", art: "waves" };

export function normalizeLook(value: unknown): Look {
  if (typeof value !== "object" || value === null) return DEFAULT_LOOK;
  const { theme, art } = value as Record<string, unknown>;
  return {
    theme:
      typeof theme === "string" && Object.hasOwn(THEMES, theme)
        ? (theme as ThemeId)
        : DEFAULT_LOOK.theme,
    art: typeof art === "string" && Object.hasOwn(ARTS, art) ? (art as ArtId) : DEFAULT_LOOK.art,
  };
}

/** A copy that can be read at once: the library opens too late for the first picture. */
const COPY = "onda-look";

function lastWorn(): Look {
  try {
    return normalizeLook(JSON.parse(localStorage.getItem(COPY) ?? "null"));
  } catch {
    return DEFAULT_LOOK;
  }
}

/** Puts the colours on the page and around it, on the bars of the browser. */
export function wearLook(look: Look = lastWorn()): void {
  document.documentElement.dataset["theme"] = look.theme;
  try {
    localStorage.setItem(COPY, JSON.stringify(look));
  } catch {
    // Without this copy the first colours appear for a moment, nothing more.
  }
  paintBars();
}

let following = false;
function paintBars(): void {
  const color = getComputedStyle(document.documentElement).backgroundColor;
  if (color)
    for (const bar of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]'))
      bar.content = color;
  if (following) return;
  following = true;
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", paintBars);
}
