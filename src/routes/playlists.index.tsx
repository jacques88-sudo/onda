import { createFileRoute, Link } from "@tanstack/react-router";
import {
  Clock,
  Flame,
  Heart,
  ListFilter,
  ListMusic,
  Plus,
  Sparkles,
  Wand2,
  Zap,
} from "lucide-react";
import { useMemo, useState } from "react";

import { Cover } from "@/components/Cover";
import { NameDialog } from "@/components/NameDialog";
import { ListSkeleton, Page, PageTitle } from "@/components/PageParts";
import { SmartEditor } from "@/components/SmartEditor";
import { Button } from "@/components/ui/button";
import { useLibraryActions, usePlaylists, usePlays, useTracks } from "@/hooks/use-library";
import { usePlaylistCovers, useSmartPlaylists } from "@/hooks/use-settings";
import { buildMixes } from "@/lib/mixes";
import { AUTO_PLAYLISTS, countLabel, type AutoPlaylistKind } from "@/lib/music";
import { describeSmart, smartTracks } from "@/lib/smart";

const AUTO_ICONS = { recent: Clock, top: Flame, added: Sparkles, never: Zap } as const;

export const Route = createFileRoute("/playlists/")({
  head: () => ({
    meta: [
      { title: "Playlist — Onda" },
      {
        name: "description",
        content: "Le tue playlist e i brani preferiti su Onda, salvati sul tuo dispositivo.",
      },
      { property: "og:title", content: "Playlist — Onda" },
      {
        property: "og:description",
        content: "Crea playlist con i tuoi brani e ascoltale quando vuoi.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Playlists,
});

function Playlists() {
  const { playlists, isLoading } = usePlaylists();
  const { tracks } = useTracks();
  const actions = useLibraryActions();
  const navigate = Route.useNavigate();
  const [creating, setCreating] = useState(false);
  const [rules, setRules] = useState(false);
  const [smart, saveSmart] = useSmartPlaylists();
  const byId = useMemo(() => new Map(tracks.map((t) => [t.id, t])), [tracks]);
  const liked = tracks.filter((t) => t.liked).length;
  const plays = usePlays();
  const covers = usePlaylistCovers();
  const mixes = useMemo(() => buildMixes(tracks, plays), [tracks, plays]);

  return (
    <Page>
      <PageTitle
        title="Playlist"
        subtitle="Salvate su questo dispositivo"
        action={
          <Button
            type="button"
            variant="secondary"
            className="rounded-full"
            onClick={() => setCreating(true)}
          >
            <Plus /> Nuova
          </Button>
        }
      />

      <ul className="grid gap-2">
        <li>
          <Link
            to="/favorites"
            className="flex items-center gap-4 rounded-2xl bg-card p-3 transition-colors hover:bg-accent focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span className="flex size-16 shrink-0 items-center justify-center rounded-xl bg-brand text-primary-foreground shadow-glow">
              <Heart className="size-7 fill-current" />
            </span>
            <span className="min-w-0">
              <span className="block truncate font-semibold">Brani che ti piacciono</span>
              <span className="block text-sm text-muted-foreground">{countLabel(liked)}</span>
            </span>
          </Link>
        </li>
        {isLoading ? (
          <li className="pt-3">
            <ListSkeleton />
          </li>
        ) : (
          playlists.map((p) => {
            const first = p.trackIds.map((id) => byId.get(id)).find((t) => t?.cover_id);
            return (
              <li key={p.id} className="min-w-0">
                <Link
                  to="/playlists/$playlistId"
                  params={{ playlistId: p.id }}
                  className="flex items-center gap-4 rounded-2xl bg-card p-3 transition-colors hover:bg-accent focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <Cover
                    coverId={covers[p.id] ?? first?.cover_id}
                    seed={p.name}
                    className="size-16 rounded-xl"
                  />
                  <span className="min-w-0">
                    <span className="block truncate font-semibold">{p.name}</span>
                    <span className="block text-sm text-muted-foreground">
                      {countLabel(p.trackIds.filter((id) => byId.has(id)).length)}
                    </span>
                  </span>
                </Link>
              </li>
            );
          })
        )}
      </ul>

      <section aria-label="Playlist intelligenti">
        <div className="mt-8 mb-3 flex items-center justify-between gap-3">
          <h2 className="text-lg font-bold">Playlist intelligenti</h2>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="rounded-full"
            aria-label="Nuova playlist intelligente"
            onClick={() => setRules(true)}
          >
            <Plus /> Nuova
          </Button>
        </div>
        {smart.length === 0 ? (
          <p className="text-sm text-pretty text-muted-foreground">
            Scegli tu le regole, per esempio rock anni Novanta che non ascolti da un mese. La
            playlist si aggiorna da sola.
          </p>
        ) : (
          <ul className="grid gap-2 sm:grid-cols-2">
            {smart.map((p) => (
              <li key={p.id} className="min-w-0">
                <Link
                  to="/playlists/smart/$smartId"
                  params={{ smartId: p.id }}
                  className="flex items-center gap-4 rounded-2xl bg-card p-3 transition-colors hover:bg-accent focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {covers[p.id] ? (
                    <Cover coverId={covers[p.id]} seed={p.name} className="size-12 rounded-xl" />
                  ) : (
                    <span className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-secondary text-primary">
                      <ListFilter className="size-6" />
                    </span>
                  )}
                  <span className="min-w-0">
                    <span className="block truncate font-semibold">{p.name}</span>
                    <span className="block truncate text-sm text-muted-foreground">
                      {countLabel(smartTracks(p, tracks, plays).length)}
                      {p.name === describeSmart(p) ? "" : ` · ${describeSmart(p)}`}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <h2 className="mt-8 mb-3 text-lg font-bold">Playlist automatiche</h2>
      <ul className="grid gap-2 sm:grid-cols-2">
        {(Object.keys(AUTO_PLAYLISTS) as AutoPlaylistKind[]).map((kind) => {
          const Icon = AUTO_ICONS[kind];
          return (
            <li key={kind} className="min-w-0">
              <Link
                to="/playlists/auto/$kind"
                params={{ kind }}
                className="flex items-center gap-4 rounded-2xl bg-card p-3 transition-colors hover:bg-accent focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
              >
                {covers[kind] ? (
                  <Cover
                    coverId={covers[kind]}
                    seed={AUTO_PLAYLISTS[kind].name}
                    className="size-12 rounded-xl"
                  />
                ) : (
                  <span className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-secondary text-primary">
                    <Icon className="size-6" />
                  </span>
                )}
                <span className="min-w-0">
                  <span className="block truncate font-semibold">{AUTO_PLAYLISTS[kind].name}</span>
                  <span className="block truncate text-sm text-muted-foreground">
                    {AUTO_PLAYLISTS[kind].text}
                  </span>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>

      {mixes.length > 0 && (
        <section aria-label="Mix per te">
          <h2 className="mt-8 mb-1 text-lg font-bold">Mix per te</h2>
          <p className="mb-3 text-sm text-muted-foreground">
            Creati su questo dispositivo dai tuoi brani e dai tuoi ascolti; cambiano ogni giorno.
          </p>
          <ul className="grid gap-2 sm:grid-cols-2">
            {mixes.map((mix) => (
              <li key={mix.id} className="min-w-0">
                <Link
                  to="/playlists/auto/$kind"
                  params={{ kind: mix.id }}
                  className="flex items-center gap-4 rounded-2xl bg-card p-3 transition-colors hover:bg-accent focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {(covers[mix.id] ?? mix.tracks[0]?.cover_id) ? (
                    <Cover
                      coverId={covers[mix.id] ?? mix.tracks[0]?.cover_id}
                      seed={mix.name}
                      className="size-12 rounded-xl"
                    />
                  ) : (
                    <span className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-secondary text-primary">
                      <Wand2 className="size-6" />
                    </span>
                  )}
                  <span className="min-w-0">
                    <span className="block truncate font-semibold">{mix.name}</span>
                    <span className="block truncate text-sm text-muted-foreground">
                      {countLabel(mix.tracks.length)}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {!isLoading && playlists.length === 0 && (
        <div className="mt-8 flex flex-col items-center rounded-2xl border border-dashed border-border px-6 py-10 text-center">
          <ListMusic className="mb-3 size-8 text-muted-foreground" />
          <p className="font-semibold">Crea la tua prima playlist</p>
          <p className="mt-1 max-w-xs text-sm text-muted-foreground">
            Raccogli i brani per momento o per umore: restano su questo dispositivo.
          </p>
          <Button type="button" className="mt-5 rounded-full" onClick={() => setCreating(true)}>
            <Plus /> Nuova playlist
          </Button>
        </div>
      )}

      {rules && (
        <SmartEditor
          onClose={() => setRules(false)}
          onSave={(playlist) => {
            setRules(false);
            void saveSmart([...smart, playlist]).then(() =>
              navigate({ to: "/playlists/smart/$smartId", params: { smartId: playlist.id } }),
            );
          }}
        />
      )}

      <NameDialog
        open={creating}
        onOpenChange={setCreating}
        title="Nuova playlist"
        description="Dai un nome alla playlist. Potrai aggiungere i brani subito dopo."
        confirmLabel="Crea"
        onSubmit={async (name) => {
          const playlist = await actions.createPlaylist(name);
          if (playlist) {
            await navigate({ to: "/playlists/$playlistId", params: { playlistId: playlist.id } });
          }
        }}
      />
    </Page>
  );
}
