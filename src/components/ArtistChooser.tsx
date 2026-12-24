import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { PictureChooser, PictureGrid, PictureTile, SearchState } from "@/components/PictureChooser";
import { useCoverUrl, useLibraryActions, useOnline } from "@/hooks/use-library";
import type { ArtistInfo } from "@/lib/db";
import { searchArtists } from "@/lib/lookup";
import { searchPhotos } from "@/lib/pictures";

const fansLabel = (fans: number | null) =>
  fans === null
    ? "Deezer"
    : fans === 1
      ? "1 fan"
      : `${new Intl.NumberFormat("it", { useGrouping: "always" }).format(fans)} fan`;

/** Says who an artist is among those with the same name, or changes only the photo. */
export function ArtistChooser({
  name,
  info,
  onClose,
}: {
  name: string;
  info: ArtistInfo | undefined;
  onClose: () => void;
}) {
  const actions = useLibraryActions();
  const online = useOnline();
  const [term, setTerm] = useState(name);
  const [busy, setBusy] = useState(false);
  const now = useCoverUrl(info?.image_id);

  const options = { enabled: online, retry: false, staleTime: 10 * 60_000 };
  const artists = useQuery({
    queryKey: ["artist-search", term],
    queryFn: () => searchArtists(term),
    ...options,
  });
  const photos = useQuery({
    queryKey: ["photo-search", term],
    queryFn: () => searchPhotos(term),
    ...options,
  });

  const save = async (work: () => Promise<boolean | undefined>) => {
    if (busy) return;
    setBusy(true);
    const done = await work();
    setBusy(false);
    if (done) onClose();
  };
  const pick = (picture: Blob | string | null) =>
    void save(() => actions.setArtistPhoto(name, picture));

  return (
    <PictureChooser
      title={`Chi è ${name}?`}
      description="Scegli l'artista giusto: si correggono anche i fan, le Novità e la radio. Più sotto cambi solo la foto."
      term={term}
      onSearch={setTerm}
      onFile={pick}
      busy={busy}
      onClose={onClose}
    >
      {(artists.data?.length ?? 0) > 0 && (
        <PictureGrid label="Artisti">
          {artists.data?.map((artist) => (
            <PictureTile
              key={artist.id}
              src={artist.picture || undefined}
              size={false}
              title={artist.name}
              note={fansLabel(artist.fans)}
              on={artist.id === info?.deezer_id}
              disabled={busy}
              onPick={() => void save(() => actions.setArtist(name, artist))}
            />
          ))}
        </PictureGrid>
      )}
      <SearchState
        online={online}
        searching={artists.isFetching}
        failed={artists.isError}
        empty={artists.isSuccess && artists.data.length === 0}
        onRetry={() => void artists.refetch()}
      />
      {(now || (photos.data?.length ?? 0) > 0) && (
        <section aria-label="Cambia solo la foto" className="space-y-3">
          <h3 className="text-base font-semibold">Cambia solo la foto</h3>
          <PictureGrid label="Foto">
            {now && <PictureTile src={now} label="Adesso" on disabled={busy} onPick={onClose} />}
            {photos.data?.map((photo) => (
              <PictureTile
                key={photo.url}
                src={photo.url}
                title={photo.title}
                note={photo.from}
                disabled={busy}
                onPick={() => pick(photo.url)}
              />
            ))}
            {now && <PictureTile label="Usa un album" disabled={busy} onPick={() => pick(null)} />}
          </PictureGrid>
        </section>
      )}
    </PictureChooser>
  );
}
