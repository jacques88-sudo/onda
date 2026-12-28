import { Link } from "@tanstack/react-router";
import { Play, Radio, SearchX, X } from "lucide-react";
import { useCallback, useMemo } from "react";

import { Cover } from "@/components/Cover";
import { EmptyState } from "@/components/PageParts";
import { usePlayer } from "@/components/player/PlayerProvider";
import { LetterShelf } from "@/components/shelf/LetterShelf";
import type { SetSearch } from "@/components/shelf/SearchBar";
import { SpineRows } from "@/components/shelf/SpineShelves";
import { TrackList } from "@/components/TrackList";
import { Button } from "@/components/ui/button";
import { useArtistImages } from "@/hooks/use-library";
import { artistKey } from "@/lib/db";
import { albumIdOf, artistOf, countLabel, type Track } from "@/lib/music";
import type { SearchResults } from "@/lib/search";
import {
  albumDisc,
  artistDisc,
  FOLDERS,
  letterRows,
  standingAlbum,
  standingArtist,
  standingByLetter,
  standingTrack,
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
  spines,
}: {
  found: Found;
  /** What was looked for, as written on the folders. */
  title: string;
  search: ShelfSearch;
  setSearch: SetSearch;
  /** What a filter finds stands on its side, as the albums do. */
  spines: boolean;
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
        images={images}
        disc={search.disc}
        setSearch={setSearch}
        spines={spines}
        onClose={() => setSearch({ folder: undefined })}
      />
    );
  if (spines)
    return <FoundSpines found={found} images={images} disc={search.disc} setSearch={setSearch} />;
  if (!found.folders)
    return (
      <Records
        shelves={IDS.map((id) => ({ id, title: FOLDERS[id], discs: discs[id] }))}
        found={found}
        disc={search.disc}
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

/** The records on which a song is. */
const keysOf = (track: Track | null) =>
  track ? [`artist:${artistOf(track)}`, `album:${albumIdOf(track)}`, `track:${track.id}`] : [];

/** Artists, albums and songs of a search or a filter, each on a shelf of spines. */
function FoundSpines({
  found,
  images,
  disc,
  setSearch,
}: {
  found: Found;
  images: Record<string, string | null>;
  disc: string | undefined;
  setSearch: SetSearch;
}) {
  const { current } = usePlayer();
  const shelves = useMemo(() => {
    const of = ({ artists, albums, tracks }: SearchResults) => ({
      artists: artists.map((a) => standingArtist(a, images[artistKey(a.name)])),
      albums: albums.map((a) => standingAlbum(a, `album:${a.id}`)),
      tracks: tracks.map((track, i) => standingTrack(track, i, tracks)),
    });
    const all = of(found);
    // Those with the word in their name can be on the shelves above too: only one opens.
    const named = Object.values(of(found.named)).flat();
    return [
      ...IDS.map((id) => ({
        id: id as string,
        title: FOLDERS[id] as string,
        records: all[id],
        ...(all[id].length > 1
          ? {
              onAll: () => {
                window.scrollTo({ top: 0 });
                setSearch({ folder: id, disc: undefined }, true);
              },
            }
          : {}),
      })),
      {
        id: "named",
        title: "Nel titolo",
        records: named.map((record) => ({ ...record, key: `named:${record.key}` })),
      },
    ];
  }, [found, images, setSearch]);
  const playing = keysOf(current);
  return (
    <SpineRows
      shelves={shelves}
      current={[...playing, ...playing.map((key) => `named:${key}`)]}
      disc={disc}
      onTurn={(key) => setSearch({ disc: key ?? undefined })}
    />
  );
}

function folderCount(id: Folder, count: number): string {
  if (id === "tracks") return countLabel(count);
  if (id === "albums") return `${count} album`;
  return count === 1 ? "1 artista" : `${count} artisti`;
}

/** Shelves of single records: the one in front opens or plays. */
function Records({
  shelves,
  found,
  disc,
  setSearch,
}: {
  shelves: { id: Folder | "named"; title: string; discs: Disc[] }[];
  found: SearchResults;
  disc: string | undefined;
  setSearch: SetSearch;
}) {
  const player = usePlayer();
  const { playTracks, current } = player;
  // An artist and their album can share a name: the kind tells the records apart.
  const keyOf = (record: Disc) => `${record.kind}:${record.id}`;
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
    const turned = discs.find((record) => keyOf(record) === disc);
    return (
      <LetterShelf
        key={id}
        letter={id}
        title={title}
        discs={discs}
        open={turned?.id ?? null}
        playingDisc={discs.find(isPlaying)?.id ?? null}
        onTurn={(turnedId) => {
          const record = discs.find((r) => r.id === turnedId);
          // Brought to the front: by the time it is touched the song is ready to start.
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
  images,
  disc,
  setSearch,
  spines,
  onClose,
}: {
  folder: Folder;
  title: string;
  found: Found;
  discs: Disc[];
  images: Record<string, string | null>;
  disc: string | undefined;
  setSearch: SetSearch;
  spines: boolean;
  onClose: () => void;
}) {
  const player = usePlayer();
  const { tracks } = found;
  const shelves = useMemo(() => {
    if (!spines || folder === "tracks") return null;
    const records =
      folder === "albums"
        ? found.albums.map((a) => standingAlbum(a, `album:${a.id}`))
        : found.artists.map((a) => standingArtist(a, images[artistKey(a.name)]));
    return letterRows(standingByLetter(records));
  }, [found, folder, images, spines]);
  return (
    <section aria-label={`${title}: ${FOLDERS[folder]}`} className="mt-3">
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 className="min-w-0 truncate text-2xl font-bold">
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
      ) : shelves ? (
        <SpineRows
          shelves={shelves}
          current={keysOf(player.current)}
          disc={disc}
          onTurn={(key) => setSearch({ disc: key ?? undefined })}
        />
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
                <span className="artist-tile-name">
                  {disc.name}
                  <small>{disc.facts ?? disc.detail}</small>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
