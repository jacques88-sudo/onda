import { createFileRoute } from "@tanstack/react-router";
import { Heart } from "lucide-react";
import { useMemo } from "react";

import { BackLink, CollectionHeader, EmptyState, ListSkeleton, Page } from "@/components/PageParts";
import { PhoneIcon } from "@/components/PhoneIcon";
import { TrackList } from "@/components/TrackList";
import { useTracks } from "@/hooks/use-library";

export const Route = createFileRoute("/favorites")({
  head: () => ({
    meta: [
      { title: "Brani che ti piacciono — Onda" },
      { name: "description", content: "I brani che hai segnato come preferiti su Onda, tutti in un posto." },
      { property: "og:title", content: "Brani che ti piacciono — Onda" },
      { property: "og:description", content: "La raccolta dei tuoi brani preferiti." },
      { property: "og:type", content: "music.playlist" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Favorites,
});

function Favorites() {
  const { tracks, isLoading } = useTracks();
  const liked = useMemo(() => tracks.filter((t) => t.liked), [tracks]);

  return (
    <Page>
      <BackLink to="/playlists" label="Playlist" />
      {isLoading ? (
        <ListSkeleton />
      ) : (
        <>
          <CollectionHeader
            cover={
              <span className="liked-tile flex size-44 shrink-0 items-center justify-center rounded-3xl sm:size-52">
                <Heart className="size-20 fill-current" />
              </span>
            }
            eyebrow="Playlist"
            title="Brani che ti piacciono"
            tracks={liked}
          >
            <PhoneIcon kind="liked" id="" name="Brani che ti piacciono" tracks={liked} />
          </CollectionHeader>
          {liked.length === 0 ? (
            <EmptyState
              icon={<Heart />}
              title="Ancora nessun preferito"
              text="Tocca il cuore accanto a un brano per ritrovarlo qui."
            />
          ) : (
            <TrackList tracks={liked} />
          )}
        </>
      )}
    </Page>
  );
}
