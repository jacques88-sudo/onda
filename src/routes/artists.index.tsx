import { createFileRoute, Link } from "@tanstack/react-router";
import { MicVocal } from "lucide-react";
import { useMemo } from "react";

import { Cover } from "@/components/Cover";
import { EmptyState, ListSkeleton, Page, PageTitle } from "@/components/PageParts";
import { useArtistImages, useTracks } from "@/hooks/use-library";
import { artistKey } from "@/lib/db";
import { factsLabel, groupArtists } from "@/lib/music";

export const Route = createFileRoute("/artists/")({
  head: () => ({
    meta: [
      { title: "Artisti — Onda" },
      {
        name: "description",
        content: "Gli artisti della tua libreria musicale su Onda, con foto e informazioni.",
      },
      { property: "og:title", content: "Artisti — Onda" },
      { property: "og:description", content: "Sfoglia la tua musica artista per artista." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Artists,
});

function Artists() {
  const { tracks, isLoading } = useTracks();
  const artists = useMemo(() => groupArtists(tracks), [tracks]);
  const images = useArtistImages();

  return (
    <Page>
      <PageTitle
        title="Artisti"
        subtitle={artists.length === 1 ? "1 artista" : `${artists.length} artisti`}
      />
      {isLoading ? (
        <ListSkeleton />
      ) : artists.length === 0 ? (
        <EmptyState
          icon={<MicVocal />}
          title="Ancora nessun artista"
          text="Quando aggiungi dei brani, qui trovi i loro artisti con foto e qualche notizia."
        />
      ) : (
        <ul className="grid grid-cols-2 gap-x-4 gap-y-7 sm:grid-cols-3 lg:grid-cols-4">
          {artists.map((artist) => (
            <li key={artist.name}>
              <Link
                to="/artists/$artist"
                params={{ artist: artist.name }}
                className="group block rounded-2xl text-center focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Cover
                  coverId={images[artistKey(artist.name)] ?? artist.coverId}
                  seed={artist.name}
                  round
                  className="mx-auto w-4/5 shadow-lg transition-transform group-hover:scale-[1.03]"
                />
                <p className="mt-3 truncate font-semibold">{artist.name}</p>
                <p className="text-sm text-muted-foreground">{factsLabel(artist.tracks)}</p>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Page>
  );
}
