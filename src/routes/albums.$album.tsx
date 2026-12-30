import { createFileRoute } from "@tanstack/react-router";
import { Disc3, ImagePlus } from "lucide-react";
import { useMemo, useState } from "react";

import { CoverChooser } from "@/components/CoverChooser";
import { VinylRecord } from "@/components/Cover";
import { BackLink, CollectionHero, EmptyState, ListSkeleton, Page } from "@/components/PageParts";
import { usePlayer } from "@/components/player/PlayerProvider";
import { TrackList } from "@/components/TrackList";
import { Button } from "@/components/ui/button";
import { useTracks } from "@/hooks/use-library";
import { usePlaces } from "@/hooks/use-places";
import { albumIdOf, albumNameOf, groupAlbums } from "@/lib/music";

export const Route = createFileRoute("/albums/$album")({
  head: ({ params }) => ({
    meta: [
      { title: `${albumNameOf(params.album)} — Onda` },
      {
        name: "description",
        content: `Ascolta l'album ${albumNameOf(params.album)} dalla tua libreria su Onda.`,
      },
      { property: "og:title", content: `${albumNameOf(params.album)} — Onda` },
      {
        property: "og:description",
        content: `I brani dell'album ${albumNameOf(params.album)} nella tua libreria.`,
      },
      { property: "og:type", content: "music.album" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: AlbumPage,
});

function AlbumPage() {
  const { album: id } = Route.useParams();
  const { tracks, isLoading } = useTracks();
  const player = usePlayer();
  const [choosing, setChoosing] = useState(false);
  const album = useMemo(() => groupAlbums(tracks).find((a) => a.id === id), [tracks, id]);
  usePlaces(album?.tracks);

  return (
    <Page>
      {(isLoading || !album) && <BackLink to="/albums" label="Scaffale" />}
      {isLoading ? (
        <ListSkeleton />
      ) : !album ? (
        <EmptyState
          icon={<Disc3 />}
          title="Album non trovato"
          text="Questo album non è più nella tua libreria."
        />
      ) : (
        <>
          <CollectionHero
            coverId={album.coverId}
            seed={album.name}
            backTo="/albums"
            backLabel="Scaffale"
            title={album.name}
            subtitle={album.year ? `${album.artist} · ${album.year}` : album.artist}
            {...(player.current && albumIdOf(player.current) === album.id
              ? {
                  badge: (
                    <VinylRecord
                      coverId={album.coverId}
                      seed={album.name}
                      playing={player.playing}
                      className="w-full"
                    />
                  ),
                }
              : {})}
            tracks={album.tracks}
          >
            <Button
              type="button"
              size="lg"
              variant="secondary"
              className="rounded-full px-5"
              aria-label="Cambia copertina"
              onClick={() => setChoosing(true)}
            >
              <ImagePlus /> Copertina
            </Button>
          </CollectionHero>
          {choosing && <CoverChooser album={album.tracks} onClose={() => setChoosing(false)} />}
          <TrackList tracks={album.tracks} numbered cards />
        </>
      )}
    </Page>
  );
}
