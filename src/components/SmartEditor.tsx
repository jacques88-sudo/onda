import { useMemo, useState, type FormEvent, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { usePlays, useTracks } from "@/hooks/use-library";
import { artistOf, countLabel, genresOf, UNKNOWN_GENRE } from "@/lib/music";
import { listDecades } from "@/lib/search";
import {
  describeSmart,
  HEARD,
  LIMITS,
  NEW_SMART,
  ORDERS,
  smartTracks,
  type Heard,
  type Order,
  type SmartPlaylist,
} from "@/lib/smart";
import { cn } from "@/lib/utils";

/** Genres shown at first; the others are behind a button. */
const FEW = 10;

function Chip({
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

const flip = <T,>(list: T[], item: T): T[] =>
  list.includes(item) ? list.filter((other) => other !== item) : [...list, item];

/** Makes a smart playlist or changes the rules of one. Mount it anew each time it opens. */
export function SmartEditor({
  initial,
  onClose,
  onSave,
}: {
  initial?: SmartPlaylist;
  onClose: () => void;
  onSave: (playlist: SmartPlaylist) => void;
}) {
  const { tracks } = useTracks();
  const plays = usePlays();
  const [rules, setRules] = useState<SmartPlaylist>(
    () => initial ?? { ...NEW_SMART, id: crypto.randomUUID() },
  );
  const [allGenres, setAllGenres] = useState(false);
  const change = (patch: Partial<SmartPlaylist>) => setRules((r) => ({ ...r, ...patch }));

  const genres = useMemo(() => {
    const counts = new Map<string, number>();
    for (const track of tracks)
      for (const genre of genresOf(track))
        if (genre !== UNKNOWN_GENRE) counts.set(genre, (counts.get(genre) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([genre]) => genre);
  }, [tracks]);
  const decades = useMemo(() => listDecades(tracks), [tracks]);
  const artists = useMemo(
    () => [...new Set(tracks.map(artistOf))].sort((a, b) => a.localeCompare(b)),
    [tracks],
  );
  const found = useMemo(() => smartTracks(rules, tracks, plays), [rules, tracks, plays]);
  const shown = allGenres
    ? genres
    : genres.filter((genre, i) => i < FEW || rules.genres.includes(genre));

  const submit = (event: FormEvent) => {
    event.preventDefault();
    onSave({ ...rules, name: rules.name.trim() || describeSmart(rules).slice(0, 80) });
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {initial ? "Modifica le regole" : "Nuova playlist intelligente"}
          </DialogTitle>
          <DialogDescription>
            Scegli le regole: Onda tiene la playlist aggiornata da sola.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="grid min-w-0 gap-5">
          <div className="grid gap-2">
            <Label htmlFor="smart-name">Nome</Label>
            <Input
              id="smart-name"
              value={rules.name}
              maxLength={80}
              placeholder={describeSmart(rules)}
              onChange={(e) => change({ name: e.target.value })}
            />
          </div>
          <fieldset>
            <legend className="mb-2 text-sm font-medium">Genere</legend>
            <div className="flex flex-wrap gap-2">
              {shown.map((genre) => (
                <Chip
                  key={genre}
                  on={rules.genres.includes(genre)}
                  onClick={() => change({ genres: flip(rules.genres, genre) })}
                >
                  {genre}
                </Chip>
              ))}
              {genres.length > FEW && (
                <button
                  type="button"
                  onClick={() => setAllGenres((all) => !all)}
                  className="min-h-9 rounded px-2 text-sm font-semibold text-primary"
                >
                  {allGenres ? "Mostra meno" : "Tutti i generi"}
                </button>
              )}
            </div>
          </fieldset>
          <fieldset>
            <legend className="mb-2 text-sm font-medium">Anni</legend>
            <div className="flex flex-wrap gap-2">
              {decades.map((decade) => (
                <Chip
                  key={decade}
                  on={rules.decades.includes(decade)}
                  onClick={() => change({ decades: flip(rules.decades, decade) })}
                >
                  {decade}
                </Chip>
              ))}
            </div>
          </fieldset>
          <div className="grid gap-2">
            <Label htmlFor="smart-artist">Artista</Label>
            <Input
              id="smart-artist"
              list="smart-artists"
              value={rules.artist}
              placeholder="Tutti"
              autoComplete="off"
              onChange={(e) => change({ artist: e.target.value })}
            />
            <datalist id="smart-artists">
              {artists.map((artist) => (
                <option key={artist} value={artist} />
              ))}
            </datalist>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="smart-heard">Ascolti</Label>
            <Select
              value={rules.heard}
              onValueChange={(heard) => change({ heard: heard as Heard })}
            >
              <SelectTrigger id="smart-heard">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Object.entries(HEARD).map(([id, { label }]) => (
                  <SelectItem key={id} value={id}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex items-center justify-between gap-4">
            <Label htmlFor="smart-liked">Solo i preferiti</Label>
            <Switch
              id="smart-liked"
              checked={rules.liked}
              onCheckedChange={(liked) => change({ liked })}
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="smart-order">Ordine</Label>
            <Select
              value={rules.order}
              onValueChange={(order) => change({ order: order as Order })}
            >
              <SelectTrigger id="smart-order">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Object.entries(ORDERS).map(([id, label]) => (
                  <SelectItem key={id} value={id}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <fieldset>
            <legend className="mb-2 text-sm font-medium">Quanti brani al massimo</legend>
            <div className="flex flex-wrap gap-2">
              {LIMITS.map((limit) => (
                <Chip key={limit} on={rules.limit === limit} onClick={() => change({ limit })}>
                  {limit || "Tutti"}
                </Chip>
              ))}
            </div>
          </fieldset>
          {rules.excluded.length > 0 && (
            <div className="flex items-center justify-between gap-4 text-sm">
              <p>
                {rules.excluded.length === 1
                  ? "1 brano tolto a mano"
                  : `${rules.excluded.length} brani tolti a mano`}
              </p>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="text-primary"
                onClick={() => change({ excluded: [] })}
              >
                Rimetti
              </Button>
            </div>
          )}
          <DialogFooter className="items-center gap-3">
            <p role="status" className="text-sm text-muted-foreground sm:mr-auto">
              {found.length > 0 ? `Adesso: ${countLabel(found.length)}` : "Adesso nessun brano"}
            </p>
            <Button type="submit" className="w-full rounded-full sm:w-auto">
              {initial ? "Salva" : "Crea"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
