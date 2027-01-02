import {
  addClock,
  addWidget,
  appVersion,
  askForCar,
  hasClockWidget,
  hasLockClock,
  lockClock,
  setLockClock,
  hasWidget,
  isNative,
  meetsCar,
  phoneName,
  takesFromMac,
} from "@/lib/native";
import { useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  ArchiveRestore,
  BarChart3,
  Car,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Clock,
  Copy,
  FileArchive,
  FolderSearch,
  HardDriveDownload,
  LayoutGrid,
  Sparkles,
} from "lucide-react";
import { useEffect, useRef, useState, type ChangeEvent, type ReactNode } from "react";
import { toast } from "sonner";

import { AccountPanel } from "@/components/AccountCard";
import { BatteryNotice } from "@/components/BatteryNotice";
import { ImportButton } from "@/components/ImportButton";
import { LookChooser } from "@/components/LookChooser";
import { MacPanel } from "@/components/MacCard";
import { Page, PageTitle } from "@/components/PageParts";
import { SoundControls } from "@/components/SoundControls";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useTracks } from "@/hooks/use-library";
import { useHomeLayout, useOnlineLyrics } from "@/hooks/use-settings";
import { useAccount } from "@/lib/account";
import {
  BackupError,
  backupFileName,
  exportBackup,
  pickSaveTarget,
  restoreBackup,
  type BackupKind,
} from "@/lib/backup";
import { readDiary } from "@/lib/diary";
import {
  canPickFolder,
  folderAllowed,
  getFolder,
  getHidden,
  showHidden,
  useFolder,
} from "@/lib/folder";
import { runFolderSync, useImportBusy } from "@/lib/import-run";
import { countLabel, sizeLabel } from "@/lib/music";
import { HOME_SECTIONS, moveHomeItem } from "@/lib/settings";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/settings")({
  head: () => ({
    meta: [
      { title: "Impostazioni — Onda" },
      {
        name: "description",
        content:
          "Backup e ripristino della libreria, pulizia, statistiche, suono e ordine della home di Onda.",
      },
      { property: "og:title", content: "Impostazioni — Onda" },
      {
        property: "og:description",
        content: "Metti al sicuro la tua libreria e regola il suono di Onda.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: SettingsPage,
});

function Card({ title, text, children }: { title: string; text: string; children: ReactNode }) {
  return (
    <section
      aria-label={title}
      className="mb-5 rounded-2xl border border-border bg-card p-4 sm:p-6"
    >
      <h2 className="text-xl font-bold">{title}</h2>
      <p className="mt-1 mb-5 text-sm text-pretty text-muted-foreground">{text}</p>
      {children}
    </section>
  );
}

function BigAction({
  icon,
  title,
  text,
  tone,
  ...props
}: {
  icon: ReactNode;
  title: string;
  text: string;
  tone: "primary" | "soft" | "outline";
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      {...props}
      className={cn(
        "grid grid-cols-[auto_minmax(0,1fr)] items-center gap-4 rounded-2xl p-4 text-left transition-colors focus-visible:outline-hidden focus-visible:ring-4 focus-visible:ring-ring/40 disabled:opacity-50 [&_svg]:size-6",
        tone === "primary" && "bg-primary text-primary-foreground hover:bg-primary/90",
        tone === "soft" && "bg-muted hover:bg-accent",
        tone === "outline" && "border border-border hover:bg-accent",
      )}
    >
      {icon}
      <span className="grid gap-0.5">
        <span className="font-semibold">{title}</span>
        <span
          className={cn("text-sm", tone === "primary" ? "opacity-85" : "text-muted-foreground")}
        >
          {text}
        </span>
      </span>
    </button>
  );
}

function FolderCard() {
  const { name, locked } = useFolder();
  const { tracks } = useTracks();
  const queryClient = useQueryClient();
  const busy = useImportBusy();
  const [hidden, setHidden] = useState(0);
  const copies = tracks.filter((t) => t.path === undefined).length;

  useEffect(() => {
    void getHidden().then((paths) => setHidden(paths.size));
  }, [tracks]);

  return (
    <Card
      title="Cartella della musica"
      text={
        isNative || canPickFolder()
          ? "Onda legge i brani direttamente dalla cartella, senza copiarli e senza modificarla. A ogni apertura segue i brani nuovi, corretti, spostati o cancellati."
          : "Qui Onda tiene una copia dei brani che aggiungi. Quelli nuovi vanno aggiunti a mano, e i file di partenza non vengono toccati."
      }
    >
      {name ? (
        <>
          <p className="mb-4 text-[15px]">
            <span className="font-semibold">{name}</span> · {countLabel(tracks.length - copies)}
            {copies > 0 && `, più ${countLabel(copies)} copiati dentro Onda`}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              className="rounded-full"
              disabled={busy}
              onClick={() => void runFolderSync(queryClient)}
            >
              <FolderSearch /> {locked ? "Riapri e aggiorna" : "Aggiorna adesso"}
            </Button>
            {hidden > 0 && (
              <Button
                type="button"
                variant="secondary"
                className="rounded-full"
                disabled={busy}
                onClick={() => void showHidden().then(() => runFolderSync(queryClient))}
              >
                Rimetti i brani tolti ({hidden})
              </Button>
            )}
          </div>
        </>
      ) : (
        <ImportButton className="rounded-full" label="Scegli la musica" />
      )}
    </Card>
  );
}

function BackupCard() {
  const { tracks } = useTracks();
  const queryClient = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [space, setSpace] = useState<{ usage: number; quota: number; kept: boolean } | null>(null);
  const bytes = tracks.reduce((sum, t) => sum + t.size_bytes, 0);

  useEffect(() => {
    void (async () => {
      try {
        const estimate = await navigator.storage.estimate();
        // The space of an app is never cleared by itself.
        const kept = isNative || (await navigator.storage.persisted());
        setSpace({ usage: estimate.usage ?? 0, quota: estimate.quota ?? 0, kept });
      } catch {
        setSpace(null);
      }
    })();
  }, [tracks.length]);

  async function save(kind: BackupKind) {
    // Ask for the folder first: the "save as" window uses up the tap.
    const folder = kind === "full" ? await getFolder() : null;
    if (folder && !(await folderAllowed(folder, true))) {
      toast.error("Per il backup completo devo poter leggere la cartella della musica.");
      return;
    }
    let target: Awaited<ReturnType<typeof pickSaveTarget>> = null;
    if (kind === "full") {
      try {
        target = await pickSaveTarget(backupFileName(kind, new Date()));
      } catch {
        return; // The listener closed the "save as" window.
      }
    }
    setBusy(true);
    const id = toast.loading("Preparo il backup…");
    try {
      const { parts } = await exportBackup(kind, target, (done, total) =>
        toast.loading(`Preparo il backup… ${done} di ${total}`, { id }),
      );
      toast.success("Backup pronto", {
        id,
        description:
          parts > 1
            ? `Diviso in ${parts} file: conservali tutti insieme, servono tutti per il ripristino.`
            : isNative
              ? "È nella cartella Download del telefono: copialo anche in un posto sicuro."
              : "Conserva il file in un posto sicuro, fuori da questo dispositivo.",
        duration: 8000,
      });
    } catch (error) {
      await target?.abort().catch(() => undefined);
      const full = error instanceof DOMException && error.name === "QuotaExceededError";
      toast.error(
        error instanceof BackupError
          ? error.message
          : full
            ? "Spazio insufficiente per salvare il backup."
            : "Il backup non è riuscito. Riprova.",
        { id },
      );
    } finally {
      setBusy(false);
    }
  }

  async function restore(event: ChangeEvent<HTMLInputElement>) {
    const files = [...(event.target.files ?? [])];
    event.target.value = "";
    if (files.length === 0) return;
    setBusy(true);
    const id = toast.loading("Ripristino il backup…");
    void navigator.storage?.persist?.().catch(() => false);
    try {
      const result = await restoreBackup(files, (done, total) =>
        toast.loading(`Ripristino… ${done} di ${total}`, { id }),
      );
      const parts = [
        result.added > 0 ? `${countLabel(result.added)} aggiunti` : "",
        result.updated > 0 ? `${countLabel(result.updated)} aggiornati` : "",
        result.playlists > 0 ? `${result.playlists} playlist` : "",
      ].filter(Boolean);
      toast.success("Ripristino completato", {
        id,
        description:
          (parts.join(" · ") || "Nessuna novità da aggiungere.") +
          (result.missing > 0
            ? ` · ${countLabel(result.missing)} senza file audio: scegli anche le altre parti del backup, oppure aggiungi prima i brani.`
            : ""),
        duration: 10000,
      });
    } catch (error) {
      const full = error instanceof DOMException && error.name === "QuotaExceededError";
      toast.error(
        error instanceof BackupError
          ? error.message
          : full
            ? "Spazio sul dispositivo esaurito: il ripristino si è fermato a metà."
            : "Il ripristino non è riuscito. Riprova.",
        { id },
      );
    } finally {
      await queryClient.invalidateQueries();
      setBusy(false);
    }
  }

  return (
    <Card
      title="Backup e ripristino"
      text="Playlist, preferiti, ascolti e correzioni vivono dentro Onda: se cancelli i dati del browser o cambi telefono li perdi. Un backup li mette al sicuro. I file nella cartella della musica non vengono mai toccati."
    >
      <div className="grid gap-3">
        <BigAction
          tone="primary"
          icon={<HardDriveDownload />}
          title="Backup completo"
          text={`Brani, copertine, playlist e preferiti · ${countLabel(tracks.length)}, circa ${sizeLabel(bytes)}`}
          disabled={busy || tracks.length === 0}
          onClick={() => void save("full")}
        />
        <BigAction
          tone="soft"
          icon={<FileArchive />}
          title="Solo playlist, preferiti e informazioni"
          text="File piccolo, senza i brani: sull'altro dispositivo aggiungi prima la musica, poi ripristina."
          disabled={busy || tracks.length === 0}
          onClick={() => void save("info")}
        />
        <input
          ref={input}
          type="file"
          accept=".zip,application/zip"
          multiple
          className="sr-only"
          tabIndex={-1}
          aria-hidden
          data-testid="restore-files"
          onChange={(event) => void restore(event)}
        />
        <BigAction
          tone="outline"
          icon={<ArchiveRestore />}
          title="Ripristina da un backup"
          text="Se il backup è diviso in più file, sceglili tutti insieme. Non viene cancellato nulla di quello che hai già."
          disabled={busy}
          onClick={() => input.current?.click()}
        />
      </div>
      {space && space.quota > 0 && (
        <p className="mt-4 text-sm text-muted-foreground">
          Spazio usato da Onda: {sizeLabel(space.usage)} su {sizeLabel(space.quota)} disponibili.{" "}
          {space.kept
            ? "Il dispositivo non cancellerà la musica da solo."
            : "Il dispositivo potrebbe liberare questo spazio se resta a corto di memoria: tieni un backup."}
        </p>
      )}
    </Card>
  );
}

function HomeCard() {
  const [layout, save] = useHomeLayout();
  return (
    <Card title="Home" text="Scegli quali sezioni vedere nella Home e in che ordine.">
      <ol className="grid gap-2">
        {layout.map((item, i) => (
          <li
            key={item.id}
            className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 rounded-xl bg-secondary p-2"
          >
            <span className="flex">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                disabled={i === 0}
                aria-label={`Sposta ${HOME_SECTIONS[item.id]} in su`}
                onClick={() => void save(moveHomeItem(layout, i, -1))}
                className="rounded-full"
              >
                <ChevronUp />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                disabled={i === layout.length - 1}
                aria-label={`Sposta ${HOME_SECTIONS[item.id]} in giù`}
                onClick={() => void save(moveHomeItem(layout, i, 1))}
                className="rounded-full"
              >
                <ChevronDown />
              </Button>
            </span>
            <Label htmlFor={`home-${item.id}`} className="truncate text-[15px]">
              {HOME_SECTIONS[item.id]}
            </Label>
            <Switch
              id={`home-${item.id}`}
              checked={item.visible}
              onCheckedChange={(visible) =>
                void save(
                  layout.map((other) => (other.id === item.id ? { ...other, visible } : other)),
                )
              }
            />
          </li>
        ))}
      </ol>
    </Card>
  );
}

function LyricsCard() {
  const [online, setOnline] = useOnlineLyrics();
  return (
    <Card title="Testi delle canzoni" text="Li trovi nel lettore, con il pulsante Testo.">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4">
        <div>
          <Label htmlFor="online-lyrics" className="text-base font-semibold">
            Cerca i testi online
          </Label>
          <p className="mt-1 text-sm text-pretty text-muted-foreground">
            Li prende da LRCLIB, un archivio gratuito, solo quando apri il testo. Dal telefono
            escono titolo, artista, album e durata del brano, mai i file. I testi trovati restano
            salvati qui.
          </p>
        </div>
        <Switch
          id="online-lyrics"
          checked={online}
          onCheckedChange={(value) => void setOnline(value)}
        />
      </div>
    </Card>
  );
}

function CarCard() {
  const [ready, setReady] = useState(meetsCar);
  useEffect(() => {
    // The answer is given in a window of Android, which does not tell when it closes.
    if (ready !== false) return;
    const timer = setInterval(() => setReady(meetsCar()), 1000);
    return () => clearInterval(timer);
  }, [ready]);
  if (ready === undefined) return null;
  return (
    <Card
      title="In macchina"
      text="Quando la macchina si ricollega, la musica riparte dal punto in cui si era fermata, anche se il telefono nel frattempo ha chiuso Onda."
    >
      {ready ? (
        <p className="flex items-center gap-2 font-semibold">
          <Check className="size-5 text-primary" /> Attivo
        </p>
      ) : (
        <>
          <p className="text-sm text-pretty text-muted-foreground">
            Il telefono ti chiederà il permesso per i dispositivi vicini. Serve solo a riconoscere
            la tua macchina.
          </p>
          <Button className="justify-self-start" onClick={askForCar}>
            <Car /> Attiva
          </Button>
        </>
      )}
    </Card>
  );
}

function WidgetCard() {
  if (!hasWidget) return null;
  return (
    <Card
      title="Widget"
      text="Copertina e tasti sulla schermata iniziale del telefono. Si può allargare: tienilo premuto e trascina i bordi. Per una playlist, aprila e tocca Icona sul telefono."
    >
      <Button className="justify-self-start" onClick={addWidget}>
        <LayoutGrid /> Metti il widget
      </Button>
    </Card>
  );
}

function ClockWidgetCard() {
  if (!hasClockWidget) return null;
  return (
    <Card
      title="Widget dell'orologio"
      text="Un disco con le lancette e la copertina della canzone che dice l'ora. Tienilo premuto e trascina i bordi per farlo più grande o più piccolo: da piccolo resta solo il disco."
    >
      <Button className="justify-self-start" onClick={addClock}>
        <Clock /> Metti l'orologio
      </Button>
    </Card>
  );
}

function LockClockCard() {
  const [on, setOn] = useState(lockClock);
  useEffect(() => {
    // The permission is given in a window of Android, which does not tell when it closes.
    const timer = setInterval(() => setOn(lockClock()), 1000);
    return () => clearInterval(timer);
  }, []);
  if (!hasLockClock) return null;
  return (
    <Card
      title="Orologio sul telefono bloccato"
      text="Mentre suona la musica, quando accendi lo schermo trovi l'orologio con la data e i comandi. Scorri in su per sbloccare, torna indietro per vedere la schermata del telefono. La prima volta Android chiede un permesso."
    >
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4">
        <Label htmlFor="lock-clock" className="text-base font-semibold">
          Mostra l'orologio
        </Label>
        <Switch
          id="lock-clock"
          checked={on}
          onCheckedChange={(value) => {
            setLockClock(value);
            setOn(lockClock());
          }}
        />
      </div>
    </Card>
  );
}

function DiaryCard() {
  async function copy() {
    const lines = readDiary();
    if (lines.length === 0) {
      toast.info("Il diario è vuoto: finora nessun problema.");
      return;
    }
    try {
      const about = `Onda ${appVersion() || "senza versione"}, ${phoneName() || "telefono sconosciuto"}`;
      await navigator.clipboard.writeText([about, ...lines].join("\n"));
      toast.success("Diario copiato", { description: "Ora puoi incollarlo dove vuoi." });
    } catch {
      toast.error("Non riesco a copiare il diario.");
    }
  }
  return (
    <Card
      title="Se la musica si ferma"
      text="Onda si segna quando e perché l'audio si è interrotto. Non ci sono i titoli dei brani."
    >
      <Button variant="secondary" className="justify-self-start" onClick={() => void copy()}>
        <Copy /> Copia il diario
      </Button>
    </Card>
  );
}

/** What to read out when something does not work. */
function Version() {
  const built = new Date(String(import.meta.env["VITE_BUILT"])).toLocaleString("it-IT", {
    dateStyle: "long",
    timeStyle: "short",
  });
  return (
    <p className="mb-5 px-4 text-center text-sm text-muted-foreground">
      {isNative && (
        <>
          <span className="font-semibold">Versione dell'app: {appVersion() || "vecchia"}</span>
          <br />
        </>
      )}
      Pagine aggiornate il {built}
    </p>
  );
}

function SettingsPage() {
  const { status } = useAccount();
  return (
    <Page>
      <PageTitle
        title="Impostazioni"
        subtitle={
          status === "in"
            ? "La musica resta su questo dispositivo"
            : "Tutto resta su questo dispositivo"
        }
      />
      <BatteryNotice />

      <Card
        title="Il tuo account"
        text="Con lo stesso account su telefono e computer ritrovi le stesse playlist, i preferiti, gli artisti con il cuore, Da avere e gli ascolti. I file della musica non vengono caricati: devono essere su ogni dispositivo."
      >
        <AccountPanel />
      </Card>
      <Card
        title="Aspetto"
        text="Scegli i colori di Onda e il disegno in cima alla Home. Chiaro o scuro segue il tuo dispositivo."
      >
        <LookChooser />
      </Card>
      <FolderCard />
      {takesFromMac && (
        <Card
          title="Il tuo Mac"
          text="Onda mostra i brani che stanno sul tuo computer e scarica quelli che scegli nella cartella Music/Onda del telefono. Sul computer serve Navidrome acceso; sul telefono, Tailscale."
        >
          <MacPanel />
        </Card>
      )}
      <BackupCard />
      <Card title="Libreria" text="Metti in ordine i dati dei brani e guarda cosa ascolti di più.">
        <div className="grid gap-2">
          {(
            [
              {
                to: "/cleanup",
                icon: Sparkles,
                title: "Pulizia della libreria",
                text: "Nomi scritti in più modi, brani senza anno o genere, possibili doppioni",
              },
              {
                to: "/stats",
                icon: BarChart3,
                title: "Statistiche",
                text: "Artisti e album più ascoltati, tempo di ascolto e cronologia",
              },
            ] as const
          ).map(({ to, icon: Icon, title, text }) => (
            <Link
              key={to}
              to={to}
              className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-4 rounded-2xl bg-muted p-4 transition-colors hover:bg-accent focus-visible:outline-hidden focus-visible:ring-4 focus-visible:ring-ring/40"
            >
              <Icon className="size-6 text-primary" />
              <span className="grid gap-0.5">
                <span className="font-semibold">{title}</span>
                <span className="text-sm text-muted-foreground">{text}</span>
              </span>
              <ChevronRight aria-hidden className="size-4 text-muted-foreground" />
            </Link>
          ))}
        </div>
      </Card>
      <Card title="Suono" text="Sovrapposizione dei brani, equalizzatore e volume uniforme.">
        <SoundControls />
      </Card>
      <LyricsCard />
      <CarCard />
      <WidgetCard />
      <ClockWidgetCard />
      <LockClockCard />
      <DiaryCard />
      <HomeCard />
      <Version />
    </Page>
  );
}
