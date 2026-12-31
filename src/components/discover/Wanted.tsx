import { BookmarkPlus, FileUp, Loader2, Plus } from "lucide-react";
import {
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from "react";
import { toast } from "sonner";

import { ListenAllButton, ListenAllPanel, useListenAll } from "@/components/discover/ListenAll";
import type { Preview } from "@/components/discover/preview";
import { SongRow } from "@/components/discover/SongRow";
import { ToSpotify } from "@/components/discover/ToSpotify";
import { EmptyState, ListSkeleton } from "@/components/PageParts";
import { SearchField } from "@/components/SearchField";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { useOnline } from "@/hooks/use-library";
import { readHanded, toPlace, useWanted } from "@/hooks/use-wanted";
import type { Suggestion } from "@/lib/discover";
import { norm } from "@/lib/lookup";
import { countLabel } from "@/lib/music";
import { canReceive } from "@/lib/native";
import { readListFile, sourceOf, type Found } from "@/lib/wanted";

/** Songs drawn at first; the others come while scrolling. */
const PAGE = 60;
/** With fewer songs than these there is no need to look for one. */
const FEW = 20;

const FROM = { shazam: "Da Shazam", spotify: "Da Spotify", list: "Da un elenco" } as const;
const noteOf = (song: Suggestion) =>
  song.despite ? "Al posto di quella che hai" : song.from ? FROM[song.from] : "Da Scopri";

export function Wanted({ preview }: { preview: Preview }) {
  const { songs, ready, change, add } = useWanted();
  const listening = useListenAll(preview);
  const online = useOnline();
  const checking = useMemo(() => (online ? songs.filter(toPlace).length : 0), [songs, online]);
  const [adding, setAdding] = useState(false);
  const [limit, setLimit] = useState(PAGE);
  const [q, setQ] = useState("");
  const wanted = useDeferredValue(norm(q));
  const found = useMemo(() => {
    const words = wanted.split(" ").filter(Boolean);
    if (words.length === 0) return songs;
    return songs.filter((song) => {
      const text = norm(`${song.artist} ${song.title} ${song.album}`);
      return words.every((word) => text.includes(word));
    });
  }, [songs, wanted]);

  const more = useRef<HTMLDivElement>(null);
  const total = found.length;
  useEffect(() => {
    const node = more.current;
    if (!node || limit >= total) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) setLimit((n) => n + PAGE);
      },
      { rootMargin: "800px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [limit, total]);

  const remove = (song: Suggestion) => {
    let place = 0;
    void change((saved) => {
      place = saved.findIndex((s) => s.id === song.id);
      return saved.filter((s) => s.id !== song.id);
    });
    toast(`“${song.title}” tolto da Da avere`, {
      action: {
        label: "Annulla",
        onClick: () => void change((saved) => saved.toSpliced(Math.max(0, place), 0, song)),
      },
    });
  };

  if (!ready) return <ListSkeleton />;
  const button = (
    <Button type="button" className="rounded-full" onClick={() => setAdding(true)}>
      <Plus /> Metti in lista
    </Button>
  );
  return (
    <>
      {songs.length === 0 ? (
        <EmptyState
          icon={<BookmarkPlus />}
          title="Qui metti i brani che vorresti avere"
          text={
            canReceive
              ? "Tocca Condividi nella notifica di Shazam, o su Spotify, e scegli Onda. Oppure incolla un elenco: quelli che hai già li tolgo io."
              : "Incolla un elenco, scegli un file di Shazam o Spotify, o usa il segnalibro in Brani per te. Quelli che hai già li tolgo io."
          }
          action={button}
        />
      ) : (
        <>
          <ListenAllPanel listening={listening} />
          <div className="mb-3 flex items-center justify-between gap-3">
            <p className="text-sm text-muted-foreground">
              {countLabel(songs.length)}. Quando li aggiungi alla libreria spariscono da soli.
            </p>
            {button}
          </div>
          <div className="mb-3 flex flex-wrap gap-2">
            <ListenAllButton listening={listening} songs={found} />
            <ToSpotify songs={found} />
          </div>
          {(songs.length > FEW || q) && (
            <SearchField value={q} onChange={setQ} label="Cerca in Da avere" />
          )}
          {checking > 0 && (
            <p className="mb-3 text-sm text-pretty text-muted-foreground">
              Cerco l'album originale di {countLabel(checking)}. Continua da solo mentre Onda è
              aperta.
            </p>
          )}
          <p aria-live="polite" className="mb-2 px-1 text-sm text-muted-foreground empty:hidden">
            {wanted && (total > 0 ? countLabel(total) : "Nessun brano trovato.")}
          </p>
          <ul className="grid gap-1">
            {found.slice(0, limit).map((song) => (
              <SongRow
                key={song.id}
                song={song}
                note={noteOf(song)}
                saved
                preview={preview}
                onToggle={() => remove(song)}
              />
            ))}
          </ul>
          {total > limit && <div ref={more} aria-hidden className="h-1" />}
        </>
      )}
      <AddDialog open={adding} onClose={() => setAdding(false)} add={add} />
    </>
  );
}

function AddDialog({
  open,
  onClose,
  add,
}: {
  open: boolean;
  onClose: () => void;
  add: ReturnType<typeof useWanted>["add"];
}) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const finish = async (found: Found[], from: Parameters<typeof add>[1]) => {
    await add(found, from);
    setText("");
    onClose();
  };

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      const { found, unread } = await readHanded(text);
      if (found.length > 0) await finish(found, sourceOf(text));
      if (unread > 0 || found.length === 0) {
        toast.error("Non riesco a leggere questo link", {
          description:
            "Scrivi al suo posto artista e titolo, per esempio: Nina Simone - Sinnerman.",
          duration: 9000,
        });
      }
    } finally {
      setBusy(false);
    }
  }

  async function pick(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setBusy(true);
    try {
      const found = await readListFile(file).catch(() => []);
      if (found.length > 0) {
        const from = sourceOf(/\.(zip|json)$/i.test(file.name) ? "spotify" : file.name);
        await finish(found, from);
      } else {
        toast.error("Non ho trovato brani in questo file", {
          description: "Mi serve un elenco con titolo e artista.",
          duration: 9000,
        });
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent>
        <form onSubmit={(event) => void submit(event)} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Metti in Da avere</DialogTitle>
            <DialogDescription>
              Scrivi o incolla un brano per riga: prima l'artista, poi il titolo.
            </DialogDescription>
          </DialogHeader>
          <div>
            <Label htmlFor="wanted-text" className="sr-only">
              Brani
            </Label>
            <textarea
              id="wanted-text"
              rows={6}
              value={text}
              onChange={(event) => setText(event.target.value)}
              placeholder={"Nina Simone - Sinnerman\nTalk Talk - It's My Life"}
              className="w-full resize-y rounded-xl border border-input bg-background px-3 py-2 text-base focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
            />
          </div>
          <input
            ref={input}
            type="file"
            accept=".csv,.json,.txt,.zip,text/csv,text/plain,application/json,application/zip,text/comma-separated-values"
            className="sr-only"
            tabIndex={-1}
            aria-hidden
            data-testid="wanted-file"
            onChange={(event) => void pick(event)}
          />
          <Button
            type="button"
            variant="secondary"
            className="h-auto min-h-12 justify-start gap-3 rounded-2xl px-4 py-3 text-left whitespace-normal"
            disabled={busy}
            onClick={() => input.current?.click()}
          >
            <FileUp />
            <span>
              Scegli un file
              <span className="block text-xs font-normal text-muted-foreground">
                L'elenco di Shazam, o i dati che Spotify ti manda quando li chiedi
              </span>
            </span>
          </Button>
          <DialogFooter>
            <Button type="submit" className="rounded-full" disabled={busy || !text.trim()}>
              {busy && <Loader2 className="animate-spin" />} Aggiungi
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
