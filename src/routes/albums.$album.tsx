import { createFileRoute } from "@tanstack/react-router";
import { Disc3, ImagePlus } from "lucide-react";
import { useMemo, useRef } from "react";

import { VinylRecord } from "@/components/Cover";
import { BackLink, CollectionHero, EmptyState, ListSkeleton, Page } from "@/components/PageParts";
import { usePlayer } from "@/components/player/PlayerProvider";
import { TrackList } from "@/components/TrackList";
import { Button } from "@/components/ui/button";
import { useLibraryActions, useTracks } from "@/hooks/use-library";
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
  const actions = useLibraryActions();
  const picture = useRef<HTMLInputElement>(null);
  const album = useMemo(() => groupAlbums(tracks).find((a) => a.id === id), [tracks, id]);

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
            <input
              ref={picture}
              type="file"
              accept="image/*"
              className="sr-only"
              tabIndex={-1}
              aria-hidden
              data-testid="album-cover-file"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (file) {
                  void actions.setCover(
                    album.tracks.map((t) => t.id),
                    file,
                  );
                }
              }}
            />
            <Button
              type="button"
              size="lg"
              variant="secondary"
              className="rounded-full px-5"
              aria-label="Cambia copertina"
              onClick={() => picture.current?.click()}
            >
              <ImagePlus /> Copertina
            </Button>
          </CollectionHero>
          <TrackList tracks={album.tracks} numbered cards />
        </>
      )}
    </Page>
  );
}
