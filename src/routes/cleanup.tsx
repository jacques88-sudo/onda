import { createFileRoute, Link } from "@tanstack/react-router";
import {
  CalendarOff,
  ChevronLeft,
  ChevronRight,
  Copy,
  Disc3,
  MicVocal,
  Sparkles,
  Tags,
} from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";

import { EmptyState, ListSkeleton, Page, PageTitle } from "@/components/PageParts";
import { TrackList } from "@/components/TrackList";
import { Button } from "@/components/ui/button";
import { useLibraryActions, useTracks } from "@/hooks/use-library";
import {
  possibleDuplicates,
  splitAlbums,
  splitArtists,
  withoutGenre,
  withoutYear,
  type SplitName,
} from "@/lib/cleanup";
import { countLabel } from "@/lib/music";

const VIEWS = {
  albums: { title: "Album scritti in più modi", icon: Disc3 },
  artists: { title: "Artisti scritti in più modi", icon: MicVocal },
  year: { title: "Brani senza anno", icon: CalendarOff },
  genre: { title: "Brani senza genere", icon: Tags },
  duplicates: { title: "Possibili doppioni", icon: Copy },
} as const;
type View = keyof typeof VIEWS;
const isView = (value: unknown): value is View => typeof value === "string" && value in VIEWS;
const GROUPS_SHOWN = 40;

export const Route = createFileRoute("/cleanup")({
  validateSearch: (search: Record<string, unknown>): { view?: View } =>
    isView(search["view"]) ? { view: search["view"] } : {},
  head: () => ({
    meta: [
      { title: "Pulizia della libreria — Onda" },
      {
        name: "description",
        content:
          "Trova album divisi per piccole differenze nei nomi, brani senza anno o genere e possibili doppioni nella tua libreria Onda.",
      },
      { property: "og:title", content: "Pulizia della libreria — Onda" },
      {
        property: "og:description",
        content: "Metti in ordine la tua musica: nomi uguali, anni, generi e doppioni.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: CleanupPage,
});

function Hint({ children }: { children: ReactNode }) {
  return (
    <p className="mb-4 rounded-xl bg-muted p-3 text-sm text-pretty text-muted-foreground">
      {children}
    </p>
  );
}

/** One name written in several ways, with a button to keep one spelling for all its tracks. */
function SplitGroups({ groups, field }: { groups: SplitName[]; field: "album" | "artist" }) {
  const actions = useLibraryActions();
  const [busy, setBusy] = useState(false);
  return (
    <ul className="grid gap-3">
      {groups.slice(0, GROUPS_SHOWN).map((group) => (
        <li key={group.key} className="rounded-2xl border border-border bg-card p-4">
          <p className="mb-3 text-sm text-muted-foreground">
            Scegli il nome giusto: verrà usato per tutti i{" "}
            {countLabel(group.variants.reduce((sum, v) => sum + v.tracks.length, 0))}.
          </p>
          <ul className="grid gap-2">
            {group.variants.map((variant) => (
              <li
                key={variant.name}
                className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3"
              >
                <span className="min-w-0">
                  <span className="block truncate font-semibold whitespace-pre">
                    “{variant.name}”
                  </span>
                  <span className="block text-sm text-muted-foreground">
                    {countLabel(variant.tracks.length)}
                  </span>
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  className="rounded-full"
                  disabled={busy}
                  aria-label={`Usa il nome ${variant.name}`}
                  onClick={async () => {
                    setBusy(true);
                    await actions.updateTracks(
                      group.variants.flatMap((v) => v.tracks.map((t) => t.id)),
                      field === "album" ? { album: variant.name } : { artist: variant.name },
                    );
                    setBusy(false);
                  }}
                >
                  Usa questo
                </Button>
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ul>
  );
}

function CleanupPage() {
  const { tracks, isLoading } = useTracks();
  const { view } = Route.useSearch();
  const found = useMemo(
    () => ({
      albums: splitAlbums(tracks),
      artists: splitArtists(tracks),
      year: withoutYear(tracks),
      genre: withoutGenre(tracks),
      duplicates: possibleDuplicates(tracks),
    }),
    [tracks],
  );
  const counts: Record<View, number> = {
    albums: found.albums.length,
    artists: found.artists.length,
    year: found.year.length,
    genre: found.genre.length,
    duplicates: found.duplicates.length,
  };
  const tidy = Object.values(counts).every((n) => n === 0);

  if (!view) {
    return (
      <Page>
        <PageTitle title="Pulizia della libreria" subtitle="Niente cambia senza la tua conferma" />
        {isLoading ? (
          <ListSkeleton />
        ) : tracks.length === 0 ? (
          <EmptyState
            icon={<Sparkles />}
            title="Ancora nessun brano"
            text="Aggiungi la tua musica: qui troverai cosa sistemare."
          />
        ) : (
          <>
            {tidy && (
              <p role="status" className="mb-4 rounded-2xl bg-accent p-4 font-medium">
                La libreria è in ordine: non ho trovato nulla da sistemare.
              </p>
            )}
            <ul className="grid gap-2">
              {(Object.keys(VIEWS) as View[]).map((id) => {
                const Icon = VIEWS[id].icon;
                return (
                  <li key={id}>
                    <Link
                      to="/cleanup"
                      search={{ view: id }}
                      className="grid grid-cols-[auto_minmax(0,1fr)_auto_auto] items-center gap-3 rounded-2xl bg-card p-4 transition-colors hover:bg-accent focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <span className="flex size-11 items-center justify-center rounded-xl bg-muted text-primary">
                        <Icon className="size-5" />
                      </span>
                      <span className="truncate font-semibold">{VIEWS[id].title}</span>
                      <span
                        data-testid={`cleanup-count-${id}`}
                        className="rounded-full bg-muted px-2.5 py-1 text-sm font-semibold tabular-nums"
                      >
                        {counts[id]}
                      </span>
                      <ChevronRight aria-hidden className="size-4 text-muted-foreground" />
                    </Link>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </Page>
    );
  }

  return (
    <Page>
      <Link
        to="/cleanup"
        className="mb-5 inline-flex items-center gap-1 rounded-md text-sm text-muted-foreground transition-colors hover:text-foreground"
      >
        <ChevronLeft className="size-4" /> Pulizia della libreria
      </Link>
      <PageTitle title={VIEWS[view].title} subtitle={`${counts[view]} da controllare`} />
      {isLoading ? (
        <ListSkeleton />
      ) : counts[view] === 0 ? (
        <EmptyState
          icon={<Sparkles />}
          title="Tutto a posto"
          text="Qui non c'è nulla da sistemare."
        />
      ) : view === "albums" ? (
        <>
          <Hint>
            Questi album compaiono divisi perché il nome è scritto in modi leggermente diversi
            (maiuscole, accenti, spazi o punteggiatura).
          </Hint>
          <SplitGroups groups={found.albums} field="album" />
        </>
      ) : view === "artists" ? (
        <>
          <Hint>
            Questi artisti compaiono più volte perché il nome è scritto in modi leggermente diversi.
          </Hint>
          <SplitGroups groups={found.artists} field="artist" />
        </>
      ) : view === "year" || view === "genre" ? (
        <>
          <Hint>
            Per sistemarne tanti insieme tocca ⋮ su un brano, scegli «Seleziona più brani», spunta
            quelli che vuoi e premi Modifica.
          </Hint>
          <TrackList tracks={view === "year" ? found.year : found.genre} />
        </>
      ) : (
        <>
          <Hint>
            Stesso titolo e artista, con durata quasi uguale. Ascoltali e, se sono davvero lo stesso
            brano, elimina quello in più dal menu ⋮. Non elimino nulla da solo.
          </Hint>
          <ul className="grid gap-3">
            {found.duplicates.slice(0, GROUPS_SHOWN).map((group) => (
              <li
                key={group.map((t) => t.id).join("|")}
                className="rounded-2xl border border-border bg-card p-2"
              >
                <TrackList tracks={group} />
              </li>
            ))}
          </ul>
          {found.duplicates.length > GROUPS_SHOWN && (
            <p className="mt-4 text-sm text-muted-foreground">
              Ne mostro {GROUPS_SHOWN} alla volta: sistemati questi compariranno gli altri.
            </p>
          )}
        </>
      )}
    </Page>
  );
}
