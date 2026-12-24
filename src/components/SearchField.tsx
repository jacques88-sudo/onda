import { Search, X } from "lucide-react";

import { Input } from "@/components/ui/input";

/** A field that finds something in the list under it, while one writes. */
export function SearchField({
  value,
  onChange,
  label,
}: {
  value: string;
  onChange: (value: string) => void;
  label: string;
}) {
  return (
    <div className="relative mb-3">
      <Search
        aria-hidden
        className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-muted-foreground"
      />
      <Input
        type="text"
        inputMode="search"
        enterKeyHint="search"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => event.key === "Enter" && event.currentTarget.blur()}
        placeholder={label}
        aria-label={label}
        className="h-12 rounded-full pr-12 pl-11"
      />
      {value && (
        <button
          type="button"
          aria-label="Cancella la ricerca"
          onClick={() => onChange("")}
          className="absolute top-0 right-0 flex size-12 items-center justify-center rounded-full text-muted-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X className="size-5" />
        </button>
      )}
    </div>
  );
}
