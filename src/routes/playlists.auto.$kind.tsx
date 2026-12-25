import { createFileRoute } from "@tanstack/react-router";
import { ListMusic } from "lucide-react";
import { useMemo } from "react";

import { BackLink, CollectionHeader, EmptyState, ListSkeleton, Page } from "@/components/PageParts";
import { PhoneIcon } from "@/components/PhoneIcon";
import { PlaylistCover } from "@/components/PlaylistCover";
import { SearchableTracks } from "@/components/SearchableTracks";
import { usePlays, useTracks } from "@/hooks/use-library";
import { buildMixes } from "@/lib/mixes";
import { AUTO_PLAYLISTS, autoPlaylistTracks, isAutoPlaylist } from "@/lib/music";

export const Route = createFileRoute("/playlists/auto/$kind")({
  head: ({ params }) => {
    const name = isAutoPlaylist(params.kind) ? AUTO_PLAYLISTS[params.kind].name : "Mix per te";
    return {
      meta: [
        { title: `${name} — Onda` },
        {
          name: "description",
          content: `${name}: una playlist che Onda tiene aggiornata da sola con i tuoi ascolti.`,
        },
        { property: "og:title", content: `${name} — Onda` },
        { property: "og:description", content: "Playlist automatica della tua libreria su Onda." },
        { property: "og:type", content: "music.playlist" },
        { name: "twitter:card", content: "summary_large_image" },
      ],
    };
  },
  component: AutoPlaylistPage,
});

function AutoPlaylistPage() {
  const { kind } = Route.useParams();
  const { tracks, isLoading } = useTracks();
  const plays = usePlays();
  const found = useMemo(() => {
    if (isAutoPlaylist(kind)) {
      return {
        eyebrow: "Playlist automatica",
        name: AUTO_PLAYLISTS[kind].name,
        text: AUTO_PLAYLISTS[kind].text,
        tracks: autoPlaylistTracks(kind, tracks, plays),
      };
    }
    const mix = buildMixes(tracks, plays).find((m) => m.id === kind);
    return mix ? { eyebrow: "Mix per te", ...mix } : null;
  }, [kind, tracks, plays]);

  return (
    <Page>
      <BackLink to="/playlists" label="Playlist" />
      {isLoading ? (
        <ListSkeleton />
      ) : !found ? (
        <EmptyState
          icon={<ListMusic />}
          title="Playlist non trovata"
          text="Questa playlist non esiste, oppure non ha più abbastanza brani."
        />
      ) : (
        <>
          <CollectionHeader
            cover={<PlaylistCover id={kind} name={found.name} tracks={found.tracks} />}
            eyebrow={found.eyebrow}
            title={found.name}
            subtitle={found.text}
            tracks={found.tracks}
          >
            <PhoneIcon kind="auto" id={kind} name={found.name} tracks={found.tracks} />
          </CollectionHeader>
          {found.tracks.length === 0 ? (
            <EmptyState
              icon={<ListMusic />}
              title="Ancora niente qui"
              text="Questa playlist si riempie da sola man mano che ascolti la tua musica."
            />
          ) : (
            <SearchableTracks tracks={found.tracks} />
          )}
        </>
      )}
    </Page>
  );
}
