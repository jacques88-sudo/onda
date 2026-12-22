import { Link } from "@tanstack/react-router";
import { Play, Radio, SearchX, X } from "lucide-react";
import { useCallback, useMemo } from "react";

import { Cover } from "@/components/Cover";
import { EmptyState } from "@/components/PageParts";
import { usePlayer } from "@/components/player/PlayerProvider";
import { LetterShelf } from "@/components/shelf/LetterShelf";
import type { SetSearch } from "@/components/shelf/SearchBar";
import { TrackList } from "@/components/TrackList";
import { Button } from "@/components/ui/button";
import { useArtistImages } from "@/hooks/use-library";
import { artistKey } from "@/lib/db";
import { albumIdOf, artistOf, countLabel } from "@/lib/music";
import type { SearchResults } from "@/lib/search";
import {
  albumDisc,
  artistDisc,
  FOLDERS,
  trackDisc,
  type Disc,
  type Folder,
  type Found,
  type ShelfSearch,
} from "@/lib/shelf";

const IDS = Object.keys(FOLDERS) as Folder[];
const NONE: Disc[] = [];

/** The same shelves, named after what the search found instead of by letter. */
export function FoundShelves({
  found,
  title,
  search,
  setSearch,
}: {
  found: Found;
  /** What was looked for, as written on the folders. */
  title: string;
  search: ShelfSearch;
  setSearch: SetSearch;
}) {
  const images = useArtistImages();
  const discs = useMemo(() => {
    const of = (results: SearchResults): Record<Folder, Disc[]> => ({
      artists: results.artists.map((a) => artistDisc(a, images[artistKey(a.name)])),
      albums: results.albums.map(albumDisc),
      tracks: results.tracks.map(trackDisc),
    });
    const named = of(found.named);
    return { ...of(found), named: [...named.artists, ...named.albums, ...named.tracks] };
  }, [found, images]);

  if (found.tracks.length + found.albums.length + found.artists.length === 0)
    return (
      <EmptyState
        icon={<SearchX />}
        title="Nessun risultato"
        text="Non c'è nulla così nella tua libreria. Prova un'altra parola o togli un filtro."
      />
    );
  if (search.folder)
    return (
      <OpenFolder
        folder={search.folder}
        title={title}
        found={found}
        discs={discs[search.folder]}
        onClose={() => setSearch({ folder: undefined })}
      />
    );
  if (!found.folders)
    return (
      <Records
        shelves={IDS.map((id) => ({ id, title: FOLDERS[id], discs: discs[id] }))}
        found={found}
        disc={search.disc}
        openFirst
        setSearch={setSearch}
      />
    );
  return (
    <>
      {IDS.map((id) => (
        <section key={id} className="letter-shelf">
          <h2 className="letter-shelf-name">{FOLDERS[id]}</h2>
          <div className="folder-row">
            <button
              type="button"
              className="shelf-folder"
              onClick={() => {
                window.scrollTo({ top: 0 });
                setSearch({ folder: id }, true);
              }}
            >
              {[...new Set(discs[id].flatMap(({ coverId }) => coverId ?? []))]
                .slice(0, 4)
                .map((coverId) => (
                  <Cover key={coverId} coverId={coverId} seed={title} className="folder-sleeve" />
                ))}
              <span className="folder-front">
                <span className="block truncate text-base font-bold">{title}</span>
                <span className="block text-xs">{folderCount(id, discs[id].length)}</span>
              </span>
            </button>
          </div>
          <div aria-hidden className="shelf-board" />
        </section>
      ))}
      <Records
        shelves={[{ id: "named", title: "Nel titolo", discs: discs.named }]}
        found={found.named}
        disc={search.disc}
        setSearch={setSearch}
      />
    </>
  );
}

function folderCount(id: Folder, count: number): string {
  if (id === "tracks") return countLabel(count);
  if (id === "albums") return `${count} album`;
  return count === 1 ? "1 artista" : `${count} artisti`;
}

/** Shelves of single records: turn one to see it, touch it again to open or play it. */
function Records({
  shelves,
  found,
  disc,
  openFirst = false,
  setSearch,
}: {
  shelves: { id: Folder | "named"; title: string; discs: Disc[] }[];
  found: SearchResults;
  disc: string | undefined;
  /** Shows the first cover right away, before any record is touched. */
  openFirst?: boolean;
  setSearch: SetSearch;
}) {
  const player = usePlayer();
  const { playTracks, current } = player;
  // An artist and their album can share a name: the kind tells the records apart.
  const keyOf = (record: Disc) => `${record.kind}:${record.id}`;
  const first = openFirst ? shelves.find((shelf) => shelf.discs.length > 0)?.discs[0] : undefined;
  const open = disc ?? (first && keyOf(first));
  const play = useCallback(
    (id: string) =>
      playTracks(
        found.tracks,
        Math.max(
          0,
          found.tracks.findIndex((track) => track.id === id),
        ),
      ),
    [playTracks, found.tracks],
  );
  const isPlaying = (record: Disc) => {
    if (!current) return false;
    if (record.kind === "artist") return record.id === artistOf(current);
    return record.id === (record.kind === "album" ? albumIdOf(current) : current.id);
  };

  return shelves.map(({ id, title, discs }) => {
    if (discs.length === 0) return null;
    const turned = discs.find((record) => keyOf(record) === open);
    return (
      <LetterShelf
        key={id}
        letter={id}
        title={title}
        discs={discs}
        open={turned?.id ?? null}
        closing={null}
        playingDisc={discs.find(isPlaying)?.id ?? null}
        playing={player.playing}
        onTurn={(turnedId) => {
          const record = discs.find((r) => r.id === turnedId);
          // Turned to be looked at: by the second tap the song is ready to start.
          const song = record?.kind === "track" && found.tracks.find((t) => t.id === record.id);
          if (song) player.warm(song);
          setSearch({ disc: record && keyOf(record) });
        }}
        onPick={play}
        {...(id !== "named" && discs.length > 1
          ? {
              onAll: () => {
                window.scrollTo({ top: 0 });
                setSearch({ folder: id }, true);
              },
            }
          : {})}
      />
    );
  });
}

function OpenFolder({
  folder,
  title,
  found,
  discs,
  onClose,
}: {
  folder: Folder;
  title: string;
  found: Found;
  discs: Disc[];
  onClose: () => void;
}) {
  const player = usePlayer();
  const { tracks } = found;
  return (
    <section aria-label={`${title}: ${FOLDERS[folder]}`} className="mt-3">
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 className="min-w-0 truncate text-2xl font-bold uppercase">
          {title} · {FOLDERS[folder]}
        </h2>
        <Button variant="ghost" size="sm" onClick={onClose}>
          <X /> Chiudi
        </Button>
      </div>
      {tracks.length > 0 && (
        <button
          type="button"
          className="radio-card"
          onClick={() =>
            player.playTracks(tracks, Math.floor(Math.random() * tracks.length), { shuffle: true })
          }
        >
          <span className="radio-card-icon">
            <Radio aria-hidden />
          </span>
          <span className="min-w-0 text-left">
            <span className="block truncate text-lg font-semibold">Modalità Radio</span>
            <span className="block truncate text-xs text-muted-foreground">
              {countLabel(tracks.length)} in ordine casuale
            </span>
          </span>
          <Play aria-hidden className="size-5 fill-current text-primary" />
        </button>
      )}
      {folder === "tracks" ? (
        <TrackList tracks={tracks} />
      ) : (
        <ul className="artist-tiles">
          {discs.map((disc) => (
            <li key={disc.id}>
              <Link
                {...(disc.kind === "album"
                  ? { to: "/albums/$album", params: { album: disc.id } }
                  : { to: "/artists/$artist", params: { artist: disc.id } })}
                className="artist-tile"
              >
                <Cover coverId={disc.coverId} seed={disc.name} className="artist-tile-art" />
                <span className="artist-tile-name">{disc.name}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
