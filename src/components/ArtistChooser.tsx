import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { PictureChooser, PictureGrid, PictureTile, SearchState } from "@/components/PictureChooser";
import { Button } from "@/components/ui/button";
import { useCoverUrl, useLibraryActions, useOnline } from "@/hooks/use-library";
import type { ArtistInfo } from "@/lib/db";
import { searchArtists } from "@/lib/lookup";
import { searchPhotos } from "@/lib/pictures";

/** Artists shown at first, so the photos are not too far down. */
const FEW = 4;

const fansLabel = (fans: number | null) =>
  fans === null
    ? "Deezer"
    : fans === 1
      ? "1 fan"
      : `${new Intl.NumberFormat("it", { useGrouping: "always" }).format(fans)} fan`;

/** Says who an artist is among those with the same name, or changes only the photo. */
export function ArtistChooser({
  name,
  albums,
  info,
  onClose,
}: {
  name: string;
  /** The records of the library, which tell the right one from its namesakes. */
  albums: string[];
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
    queryKey: ["artist-search", term, albums],
    queryFn: () => searchArtists(term, albums),
    ...options,
  });
  const photos = useQuery({
    queryKey: ["photo-search", term],
    queryFn: () => searchPhotos(term),
    ...options,
  });

  const [all, setAll] = useState(false);
  const found = artists.data ?? [];
  const shown = all ? found : found.slice(0, FEW);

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
      {found.length > 0 && (
        <PictureGrid label="Artisti">
          {shown.map((artist) => (
            <PictureTile
              key={artist.id}
              src={artist.picture || undefined}
              size={false}
              title={artist.name}
              note={fansLabel(artist.fans)}
              {...(artist.proof ? { label: "Ha i tuoi album" } : {})}
              on={artist.id === info?.deezer_id}
              disabled={busy}
              onPick={() => void save(() => actions.setArtist(name, artist))}
            />
          ))}
        </PictureGrid>
      )}
      {shown.length < found.length && (
        <Button type="button" variant="ghost" className="min-h-11" onClick={() => setAll(true)}>
          Mostra altri {found.length - shown.length} artisti
        </Button>
      )}
      <SearchState
        online={online}
        searching={artists.isFetching}
        failed={artists.isError}
        empty={artists.isSuccess && found.length === 0}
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
