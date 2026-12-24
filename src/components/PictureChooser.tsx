import { Check, ImageOff, Images, Loader2, Search } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

/** One picture to choose, with its size on it and what it is underneath. */
export function PictureTile({
  src,
  label,
  title,
  note,
  size = true,
  on = false,
  disabled,
  onPick,
}: {
  /** Missing for the choice of having no picture. */
  src?: string | undefined;
  /** Written on the picture, over its size. */
  label?: string;
  title?: string;
  note?: string;
  /** False when the size says nothing, as for the photo of an artist to recognise. */
  size?: boolean;
  on?: boolean;
  disabled: boolean;
  onPick: () => void;
}) {
  const [measure, setMeasure] = useState("");
  const [broken, setBroken] = useState(false);
  if (broken) return null;
  const pills = [size ? measure : "", label ?? ""].filter(Boolean);
  return (
    <li className="min-w-0">
      <button
        type="button"
        disabled={disabled}
        aria-pressed={on}
        aria-label={[title, note, label, size ? measure : ""].filter(Boolean).join(", ")}
        onClick={onPick}
        className="block w-full rounded-xl text-left focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span
          className={cn(
            "relative flex aspect-square w-full items-center justify-center overflow-hidden rounded-xl bg-muted",
            on && "ring-3 ring-primary",
          )}
        >
          {src ? (
            <img
              src={src}
              alt=""
              // Asked the way it will be asked again to save it, or the copy kept could not be read.
              crossOrigin="anonymous"
              referrerPolicy="no-referrer"
              loading="lazy"
              decoding="async"
              className="size-full object-cover"
              onLoad={({ currentTarget: img }) =>
                setMeasure(`${img.naturalWidth}×${img.naturalHeight}`)
              }
              onError={() => setBroken(true)}
            />
          ) : (
            <ImageOff aria-hidden className="size-10 text-muted-foreground" />
          )}
          {pills.length > 0 && (
            <span className="absolute inset-x-1 bottom-2 flex flex-col items-center gap-1">
              {pills.map((text) => (
                <span
                  key={text}
                  className="max-w-full truncate rounded-full bg-black/80 px-2.5 py-0.5 text-xs font-semibold text-white"
                >
                  {text}
                </span>
              ))}
            </span>
          )}
          {on && (
            <span className="absolute top-2 right-2 flex size-6 items-center justify-center rounded-full bg-primary text-primary-foreground">
              <Check aria-hidden className="size-4" />
            </span>
          )}
        </span>
        {title && <span className="mt-1.5 block truncate text-sm font-medium">{title}</span>}
        {note && <span className="block truncate text-xs text-muted-foreground">{note}</span>}
      </button>
    </li>
  );
}

export const PictureGrid = ({ label, children }: { label: string; children: ReactNode }) => (
  <ul aria-label={label} className="grid grid-cols-2 gap-3 sm:grid-cols-3">
    {children}
  </ul>
);

/** What a search came to, when there is nothing to show for it. */
export function SearchState({
  online,
  searching,
  failed,
  empty,
  onRetry,
}: {
  online: boolean;
  searching: boolean;
  failed: boolean;
  empty: boolean;
  onRetry: () => void;
}) {
  const text = !online
    ? "Per cercare su internet serve la connessione."
    : searching
      ? "Cerco su internet…"
      : failed
        ? "La ricerca non è riuscita."
        : empty
          ? "Non ho trovato niente: prova con altre parole."
          : "";
  if (!text) return null;
  return (
    <div role="status" className="flex min-h-11 items-center gap-2 text-sm text-muted-foreground">
      {online && searching && <Loader2 aria-hidden className="size-4 animate-spin" />}
      <span>{text}</span>
      {online && !searching && failed && (
        <Button type="button" variant="ghost" size="sm" onClick={onRetry}>
          Riprova
        </Button>
      )}
    </div>
  );
}

/** The window where a picture is chosen: words to look for, the pictures, and the gallery. */
export function PictureChooser({
  title,
  description,
  term,
  onSearch,
  onFile,
  busy,
  onClose,
  children,
}: {
  title: string;
  description: string;
  term: string;
  onSearch: (term: string) => void;
  onFile: (file: File) => void;
  busy: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const [text, setText] = useState(term);
  const gallery = useRef<HTMLInputElement>(null);
  const field = useRef<HTMLInputElement>(null);

  function submit(event: FormEvent) {
    event.preventDefault();
    // Puts the keyboard away, which would cover the pictures.
    field.current?.blur();
    if (text.trim()) onSearch(text.trim());
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        className="flex max-h-[92dvh] flex-col p-4 sm:max-w-xl sm:p-6"
        // The first field would open the keyboard at once.
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (event.currentTarget as HTMLElement).focus();
        }}
      >
        <DialogHeader className="pr-8 text-left">
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <form role="search" onSubmit={submit} className="flex gap-2">
          <Input
            ref={field}
            type="search"
            enterKeyHint="search"
            aria-label="Parole da cercare"
            value={text}
            onChange={(event) => setText(event.target.value)}
            className="h-11 min-w-0 flex-1"
          />
          <Button
            type="submit"
            size="icon"
            className="size-11 shrink-0"
            aria-label="Cerca immagini"
            disabled={!text.trim()}
          >
            <Search />
          </Button>
        </form>
        <div
          tabIndex={0}
          role="region"
          aria-label="Immagini"
          aria-busy={busy}
          className={cn(
            "-mx-2 min-h-40 flex-1 space-y-4 overflow-y-auto px-2 py-1 focus-visible:outline-hidden",
            busy && "opacity-60",
          )}
        >
          {children}
        </div>
        <input
          ref={gallery}
          type="file"
          accept="image/*"
          className="sr-only"
          tabIndex={-1}
          aria-hidden
          data-testid="picture-file"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) onFile(file);
          }}
        />
        <Button
          type="button"
          variant="secondary"
          size="lg"
          className="w-full shrink-0 rounded-full"
          disabled={busy}
          onClick={() => gallery.current?.click()}
        >
          {busy ? <Loader2 className="animate-spin" /> : <Images />}
          {busy ? "Salvo…" : "Scegli dalla galleria"}
        </Button>
      </DialogContent>
    </Dialog>
  );
}

/** A link to a picture in hand, for as long as it is shown. */
export function useBlobUrl(blob: Blob | null | undefined): string | undefined {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (!blob) return;
    const made = URL.createObjectURL(blob);
    setUrl(made);
    return () => {
      URL.revokeObjectURL(made);
      setUrl(undefined);
    };
  }, [blob]);
  return url;
}
