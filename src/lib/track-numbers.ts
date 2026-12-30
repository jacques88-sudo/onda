import { deezer } from "@/lib/catalogue";
import type { Listed, Track } from "@/lib/db";
import { OTHER_VERSION, songKey } from "@/lib/discover";
import { norm, rows, str } from "@/lib/lookup";
import { plainAlbum } from "@/lib/wanted";

/**
 * The place of each song on its record. Songs that arrive one by one often say nothing, or say
 * "1" as in the single they were taken from: the catalogue knows the whole record.
 */
type Song = Pick<Track, "id" | "title" | "artist" | "album" | "listed">;

const plain = (title: string) => songKey("", title).slice(1) || title.trim().toLowerCase();
/** Changes when the song is corrected: what was found for the old names counts no more. */
const nameOf = (song: Song) => [song.title, song.artist, song.album].map((t) => t.trim()).join("|");

/** Records opened for each album, and how long a "not there" is believed. */
const RECORDS = 5;
const AGAIN = 30 * 86_400_000;

export const isListed = (song: Song, now = Date.now()): boolean =>
  song.listed?.for === nameOf(song) && (song.listed.no !== null || now - song.listed.at < AGAIN);

interface Place {
  title: string;
  artist: string;
  no: number;
  disc: number;
}

const readPlaces = (answer: unknown): Place[] =>
  rows(answer, "data").flatMap((row) => {
    const no = row["track_position"];
    const disc = row["disk_number"];
    return typeof no === "number" && no > 0
      ? [
          {
            title: str(row["title"]),
            artist: norm(str((row["artist"] as Record<string, unknown> | undefined)?.["name"])),
            no,
            disc: typeof disc === "number" && disc > 0 ? disc : 1,
          },
        ]
      : [];
  });

/** Where a song is on a record. Another version of it is never taken for the song itself. */
function placeOf(song: Song, places: readonly Place[]): Place | undefined {
  const same = places.filter(
    (p) =>
      plain(p.title) === plain(song.title) &&
      OTHER_VERSION.test(p.title) === OTHER_VERSION.test(song.title),
  );
  return same.find((p) => norm(p.title) === norm(song.title)) ?? same[0];
}

/** Looks for a record in the catalogue and tells the place of the songs that are on it. */
export async function findPlaces(
  songs: readonly Song[],
  ask: (path: string) => Promise<unknown> = deezer,
  now = Date.now(),
): Promise<Map<string, Listed>> {
  const first = songs[0];
  const found = new Map<string, Place>();
  const album = norm(plainAlbum(first?.album ?? ""));
  const artists = new Set(songs.map((s) => norm(s.artist)).filter(Boolean));
  if (first && album) {
    const by = artists.size === 1 ? first.artist : "";
    const query = `${by} ${plainAlbum(first.album)}`.trim();
    const records = rows(await ask(`search/album?limit=25&q=${encodeURIComponent(query)}`), "data")
      .flatMap((row) => {
        const title = str(row["title"]);
        const author = norm(str((row["artist"] as Record<string, unknown> | undefined)?.["name"]));
        if (typeof row["id"] !== "number" || norm(plainAlbum(title)) !== album) return [];
        // A record by somebody else counts only for songs of many singers.
        if (artists.size === 1 && !artists.has(author)) return [];
        // The record as it came out first, before those with songs added later.
        const extra = norm(title.replace(/[()[\]]/g, " ")) !== norm(first.album);
        return [{ id: row["id"], extra, size: Number(row["nb_tracks"]) || 999 }];
      })
      .sort((a, b) => Number(a.extra) - Number(b.extra) || a.size - b.size);
    let best = 0;
    for (const { id } of records.slice(0, RECORDS)) {
      const places = readPlaces(await ask(`album/${id}/tracks?limit=200`));
      const here = songs.flatMap((song) => {
        // On a record of many singers the singer must be the right one.
        const place = placeOf(
          song,
          artists.size === 1 ? places : places.filter((p) => p.artist === norm(song.artist)),
        );
        return place ? [[song.id, place] as const] : [];
      });
      // One record for all of them: numbers of two different editions would not go together.
      if (here.length <= best) continue;
      best = here.length;
      found.clear();
      for (const [song, place] of here) found.set(song, place);
      if (best === songs.length) break;
    }
  }
  return new Map(
    songs.map((song) => {
      const place = found.get(song.id);
      return [
        song.id,
        { for: nameOf(song), no: place?.no ?? null, disc: place?.disc ?? 1, at: now },
      ];
    }),
  );
}
