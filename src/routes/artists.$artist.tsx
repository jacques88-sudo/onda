import { createFileRoute, Link } from "@tanstack/react-router";
import { ExternalLink, Loader2, MicVocal } from "lucide-react";
import { useMemo } from "react";

import { Cover } from "@/components/Cover";
import { BackLink, CollectionHero, EmptyState, ListSkeleton, Page } from "@/components/PageParts";
import { TrackList } from "@/components/TrackList";
import { useArtistInfo, useTracks } from "@/hooks/use-library";
import { artistOf, groupAlbums } from "@/lib/music";

export const Route = createFileRoute("/artists/$artist")({
  head: ({ params }) => ({
    meta: [
      { title: `${params.artist} — Onda` },
      { name: "description", content: `Brani, album e informazioni su ${params.artist} nella tua libreria Onda.` },
      { property: "og:title", content: `${params.artist} — Onda` },
      { property: "og:description", content: `Ascolta ${params.artist} dalla tua libreria.` },
      { property: "og:type", content: "profile" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: ArtistPage,
});

/** Tracks shown before the row of albums. */
const TOP = 3;

function ArtistPage() {
  const { artist: name } = Route.useParams();
  const { tracks, isLoading } = useTracks();
  const mine = useMemo(() => tracks.filter((t) => artistOf(t) === name), [tracks, name]);
  const albums = useMemo(() => groupAlbums(mine), [mine]);
  const ordered = useMemo(() => albums.flatMap((a) => a.tracks), [albums]);
  const { info, searching } = useArtistInfo(name);
  const fans = info?.fans ? new Intl.NumberFormat("it").format(info.fans) : null;

  const found = !isLoading && mine.length > 0;

  return (
    <Page>
      {!found && <BackLink to="/artists" label="Artisti" />}
      {isLoading ? (
        <ListSkeleton />
      ) : mine.length === 0 ? (
        <EmptyState
          icon={<MicVocal />}
          title="Artista non trovato"
          text="Non ci sono più brani di questo artista nella tua libreria."
        />
      ) : (
        <>
          <CollectionHero
            coverId={info?.image_id ?? mine.find((t) => t.cover_id)?.cover_id}
            seed={name}
            person
            backTo="/artists"
            backLabel="Artisti"
            title={name}
            {...(fans ? { subtitle: `${fans} fan su Deezer` } : {})}
            tracks={ordered}
          />

          <TrackList tracks={ordered.slice(0, TOP)} queue={ordered} cards />

          <section className="my-6" aria-label="Album">
            <h2 className="mb-3 text-lg font-semibold">Album</h2>
            <ul className="album-tiles">
              {albums.map((album) => (
                <li key={album.id}>
                  <Link to="/albums/$album" params={{ album: album.id }} className="album-tile">
                    <Cover coverId={album.coverId} seed={album.name} className="w-full rounded-none" />
                    <span className="album-tile-name">{album.name}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>

          {ordered.length > TOP && <TrackList tracks={ordered.slice(TOP)} queue={ordered} cards />}

          {searching && (
            <p className="mt-8 flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" /> Cerco informazioni su {name}…
            </p>
          )}
          {info?.bio && (
            <section aria-label="Biografia" className="mt-8 rounded-2xl bg-card p-5">
              <p className="text-[15px] leading-relaxed text-pretty text-card-foreground/90">
                {info.bio}
              </p>
              {info.url && (
                <a
                  href={info.url}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-3 inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline"
                >
                  Continua su Wikipedia <ExternalLink className="size-3.5" />
                </a>
              )}
            </section>
          )}
        </>
      )}
    </Page>
  );
}
