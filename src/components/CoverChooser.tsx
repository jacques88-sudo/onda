import { useQuery } from "@tanstack/react-query";
import { useId, useState } from "react";

import {
  PictureChooser,
  PictureGrid,
  PictureTile,
  SearchState,
  useBlobUrl,
} from "@/components/PictureChooser";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { useCoverUrl, useLibraryActions, useOnline } from "@/hooks/use-library";
import { getTrackFile } from "@/lib/folder";
import { readAudioFile } from "@/lib/import";
import type { Track } from "@/lib/music";
import { searchCovers } from "@/lib/pictures";

/** The cover inside the music file, whatever was chosen in Onda. */
async function coverInFile(track: Track): Promise<Blob | null> {
  const file = await getTrackFile(track);
  const name = track.path?.split("/").pop() ?? "brano";
  return (await readAudioFile(new File([file], name, { type: track.mime_type }))).picture;
}

/** Chooses the cover of a record, or of one of its songs, among those found online. */
export function CoverChooser({
  album,
  track,
  onClose,
}: {
  /** Songs of the record; the song alone when it belongs to none. */
  album: Track[];
  /** The song it was opened from, if any: the cover may then be only for it. */
  track?: Track;
  onClose: () => void;
}) {
  const actions = useLibraryActions();
  const online = useOnline();
  const first = track ?? album.find((t) => t.cover_id) ?? album[0];
  const [term, setTerm] = useState(() =>
    `${first?.artist ?? ""} ${first?.album.trim() || first?.title || ""}`.trim(),
  );
  const [whole, setWhole] = useState(true);
  const [busy, setBusy] = useState(false);
  const wholeId = useId();

  const search = useQuery({
    queryKey: ["cover-search", term],
    queryFn: () => searchCovers(term),
    enabled: online && term !== "",
    retry: false,
    staleTime: 10 * 60_000,
  });
  const inside = useQuery({
    queryKey: ["cover-in-file", first?.id],
    queryFn: () => (first ? coverInFile(first) : null),
    networkMode: "always",
    retry: false,
    gcTime: 0,
  });
  const insideUrl = useBlobUrl(inside.data);
  const now = useCoverUrl(first?.cover_id);
  const found = search.data ?? [];

  const pick = async (picture: Blob | string | null) => {
    if (busy) return;
    setBusy(true);
    const tracks = track && !whole ? [track] : album;
    const done = await actions.setCover(
      tracks.map((t) => t.id),
      picture,
    );
    setBusy(false);
    if (done) onClose();
  };

  return (
    <PictureChooser
      title="Scegli la copertina"
      description="Cambia solo in Onda: il file della canzone resta com'è."
      term={term}
      onSearch={setTerm}
      onFile={(file) => void pick(file)}
      busy={busy}
      onClose={onClose}
    >
      {track && album.length > 1 && (
        <div className="flex min-h-11 items-center gap-3">
          <Checkbox
            id={wholeId}
            checked={whole}
            onCheckedChange={(value) => setWhole(value === true)}
            className="size-6"
          />
          <Label htmlFor={wholeId} className="flex-1 leading-snug">
            Per tutto l'album ({album.length} brani)
          </Label>
        </div>
      )}
      <PictureGrid label="Copertine">
        {now && <PictureTile src={now} label="Adesso" on disabled={busy} onPick={onClose} />}
        {insideUrl && (
          <PictureTile
            src={insideUrl}
            label="Nel file"
            disabled={busy}
            onPick={() => void pick(inside.data ?? null)}
          />
        )}
        {found.map((picture) => (
          <PictureTile
            key={picture.url}
            src={picture.url}
            title={picture.title}
            note={`${picture.artist} · ${picture.from}`}
            disabled={busy}
            onPick={() => void pick(picture.url)}
          />
        ))}
        {now && (
          <PictureTile label="Nessuna copertina" disabled={busy} onPick={() => void pick(null)} />
        )}
      </PictureGrid>
      <SearchState
        online={online}
        searching={search.isFetching}
        failed={search.isError}
        empty={search.isSuccess && found.length === 0}
        onRetry={() => void search.refetch()}
      />
    </PictureChooser>
  );
}
