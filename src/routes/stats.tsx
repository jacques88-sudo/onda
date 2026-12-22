import { createFileRoute, Link } from "@tanstack/react-router";
import { BarChart3 } from "lucide-react";
import { useMemo, type ReactNode } from "react";

import { Cover } from "@/components/Cover";
import { EmptyState, ListSkeleton, Page, PageTitle } from "@/components/PageParts";
import { usePlayer } from "@/components/player/PlayerProvider";
import { useArtistImages, useHistory, usePlays, useTracks } from "@/hooks/use-library";
import { artistKey } from "@/lib/db";
import { albumOf, artistOf, UNKNOWN_ALBUM, UNKNOWN_ARTIST } from "@/lib/music";
import { historyByDay, libraryStats, listeningLabel } from "@/lib/stats";

const HISTORY_SHOWN = 100;

export const Route = createFileRoute("/stats")({
  head: () => ({
    meta: [
      { title: "Statistiche di ascolto — Onda" },
      {
        name: "description",
        content:
          "Artisti e album più ascoltati, tempo di ascolto e cronologia: le tue statistiche su Onda restano sul dispositivo.",
      },
      { property: "og:title", content: "Statistiche di ascolto — Onda" },
      {
        property: "og:description",
        content: "Cosa ascolti di più, quanto e quando: tutto calcolato sul tuo dispositivo.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: StatsPage,
});

const listens = (n: number) => (n === 1 ? "1 ascolto" : `${n} ascolti`);

function Figure({ label, value, testId }: { label: string; value: string; testId: string }) {
  return (
    <div className="rounded-2xl bg-card p-4">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd data-testid={testId} className="mt-1 text-2xl font-bold tabular-nums">
        {value}
      </dd>
    </div>
  );
}

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="mt-8">
      <h2 className="mb-3 text-xl font-bold">{title}</h2>
      {children}
    </section>
  );
}

const ROW =
  "grid w-full grid-cols-[1.5rem_auto_minmax(0,1fr)_auto] items-center gap-3 rounded-xl p-2 text-left transition-colors hover:bg-accent focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring";

function StatsPage() {
  const { tracks, isLoading } = useTracks();
  const plays = usePlays();
  const history = useHistory();
  const images = useArtistImages();
  const player = usePlayer();
  const stats = useMemo(() => libraryStats(tracks, plays), [tracks, plays]);
  const days = useMemo(
    () => historyByDay(history.slice(0, HISTORY_SHOWN), tracks),
    [history, tracks],
  );
  const dayLabel = useMemo(
    () => new Intl.DateTimeFormat("it", { weekday: "long", day: "numeric", month: "long" }),
    [],
  );
  const timeLabel = useMemo(
    () => new Intl.DateTimeFormat("it", { hour: "2-digit", minute: "2-digit" }),
    [],
  );

  return (
    <Page>
      <PageTitle
        title="Statistiche"
        subtitle="Calcolate su questo dispositivo, mai inviate online"
      />
      {isLoading ? (
        <ListSkeleton />
      ) : stats.plays === 0 ? (
        <EmptyState
          icon={<BarChart3 />}
          title="Ancora nessun ascolto"
          text="Ascolta la tua musica: qui vedrai artisti e album preferiti, il tempo di ascolto e la cronologia."
        />
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <Figure label="Ascolti" value={String(stats.plays)} testId="stat-plays" />
            <Figure
              label="Tempo di ascolto"
              value={`circa ${listeningLabel(stats.seconds)}`}
              testId="stat-time"
            />
            <Figure
              label="Brani ascoltati"
              value={`${stats.played} su ${tracks.length}`}
              testId="stat-played"
            />
          </dl>

          <Block title="Artisti più ascoltati">
            <ol className="grid gap-1">
              {stats.artists.map((artist, i) => {
                const row = (
                  <>
                    <span className="text-center text-sm text-muted-foreground tabular-nums">
                      {i + 1}
                    </span>
                    <Cover
                      coverId={images[artistKey(artist.name)] ?? artist.coverId}
                      seed={artist.name}
                      className="size-11 rounded-full"
                    />
                    <span className="truncate font-medium">{artist.name}</span>
                    <span className="text-sm text-muted-foreground">{listens(artist.plays)}</span>
                  </>
                );
                return (
                  <li key={artist.name}>
                    {artist.name === UNKNOWN_ARTIST ? (
                      <div className={ROW}>{row}</div>
                    ) : (
                      <Link to="/artists/$artist" params={{ artist: artist.name }} className={ROW}>
                        {row}
                      </Link>
                    )}
                  </li>
                );
              })}
            </ol>
          </Block>

          <Block title="Album più ascoltati">
            <ol className="grid gap-1">
              {stats.albums.map((album, i) => {
                const row = (
                  <>
                    <span className="text-center text-sm text-muted-foreground tabular-nums">
                      {i + 1}
                    </span>
                    <Cover coverId={album.coverId} seed={album.name} className="size-11" />
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{album.name}</span>
                      <span className="block truncate text-sm text-muted-foreground">
                        {album.detail}
                      </span>
                    </span>
                    <span className="text-sm text-muted-foreground">{listens(album.plays)}</span>
                  </>
                );
                return (
                  <li key={album.id}>
                    {album.name === UNKNOWN_ALBUM ? (
                      <div className={ROW}>{row}</div>
                    ) : (
                      <Link to="/albums/$album" params={{ album: album.id }} className={ROW}>
                        {row}
                      </Link>
                    )}
                  </li>
                );
              })}
            </ol>
          </Block>

          <Block title="Brani più ascoltati">
            <ol className="grid gap-1">
              {stats.tracks.map(({ track, plays: count }, i) => (
                <li key={track.id}>
                  <button
                    type="button"
                    className={ROW}
                    aria-label={`Riproduci ${track.title}`}
                    onClick={() =>
                      player.playTracks(
                        stats.tracks.map((entry) => entry.track),
                        i,
                        { shuffle: false },
                      )
                    }
                  >
                    <span className="text-center text-sm text-muted-foreground tabular-nums">
                      {i + 1}
                    </span>
                    <Cover coverId={track.cover_id} seed={albumOf(track)} className="size-11" />
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{track.title}</span>
                      <span className="block truncate text-sm text-muted-foreground">
                        {artistOf(track)}
                      </span>
                    </span>
                    <span className="text-sm text-muted-foreground">{listens(count)}</span>
                  </button>
                </li>
              ))}
            </ol>
          </Block>

          <Block title="Cronologia">
            {days.length === 0 ? (
              <p className="rounded-xl bg-muted p-3 text-sm text-muted-foreground">
                La cronologia registra gli ascolti da adesso in poi: quelli fatti prima sono già
                contati qui sopra, ma senza data e ora.
              </p>
            ) : (
              <ol className="grid gap-5">
                {days.map((day) => (
                  <li key={day.day}>
                    <h3 className="mb-2 text-sm font-semibold text-primary first-letter:uppercase">
                      {dayLabel.format(day.day)}
                    </h3>
                    <ol className="grid gap-1">
                      {day.items.map(({ track, at }) => (
                        <li
                          key={`${track.id}:${at}`}
                          className="grid grid-cols-[3rem_minmax(0,1fr)] items-baseline gap-3 rounded-lg px-2 py-1.5"
                        >
                          <time
                            dateTime={new Date(at).toISOString()}
                            className="text-sm text-muted-foreground tabular-nums"
                          >
                            {timeLabel.format(at)}
                          </time>
                          <span className="min-w-0">
                            <span className="block truncate font-medium">{track.title}</span>
                            <span className="block truncate text-sm text-muted-foreground">
                              {artistOf(track)}
                            </span>
                          </span>
                        </li>
                      ))}
                    </ol>
                  </li>
                ))}
              </ol>
            )}
          </Block>
        </>
      )}
    </Page>
  );
}
