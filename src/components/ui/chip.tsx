import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

/** One of a few choices, on or off. */
export function Chip({
  on,
  onClick,
  children,
}: {
  on: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        "min-h-9 rounded-full border px-3.5 text-sm focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
        on ? "border-primary bg-primary text-primary-foreground" : "border-border bg-muted",
      )}
    >
      {children}
    </button>
  );
}
