import { useEffect, useMemo } from "react";

import { hueOf } from "@/components/Cover";
import { useTracks } from "@/hooks/use-library";
import { clockSongs, type ClockSong } from "@/lib/clock";
import { getCover } from "@/lib/db";
import { toCoverJpeg } from "@/lib/import";
import { albumOf, artistOf, type Track } from "@/lib/music";
import { giveClock, hasClockWidget } from "@/lib/native";

/** Side of the covers, as large as the label of the record can be on a phone. */
const SIDE = 480;
const PLAIN = "plain-";

/** The cover of a song, or the colours that stand in for it. */
export const coverName = (track: Track) => track.cover_id ?? `${PLAIN}${hueOf(albumOf(track))}`;

/** What the clock on the home screen shows of each song. */
export const widgetSongs = (songs: readonly ClockSong[]) =>
  songs.map(({ minute, track, words }) => ({
    minute,
    title: track.title,
    artist: artistOf(track),
    words,
    cover: coverName(track),
  }));

/** The colours that stand in for a cover, as in Cover. */
async function plain(hue: number): Promise<Blob | null> {
  const canvas = new OffscreenCanvas(SIDE, SIDE);
  const context = canvas.getContext("2d");
  if (!context) return null;
  const ground = context.createLinearGradient(0, 0, SIDE, SIDE);
  ground.addColorStop(0, `oklch(0.5 0.13 ${hue})`);
  ground.addColorStop(1, `oklch(0.3 0.09 ${(hue + 50) % 360})`);
  context.fillStyle = ground;
  context.fillRect(0, 0, SIDE, SIDE);
  return canvas.convertToBlob({ type: "image/jpeg" });
}

export async function clockPicture(cover: string): Promise<Blob | null> {
  if (cover.startsWith(PLAIN)) return plain(Number(cover.slice(PLAIN.length)));
  const blob = await getCover(cover);
  return blob ? toCoverJpeg(blob, SIDE) : null;
}

/** Kept running by the frame of the app: the clock on the home screen follows the library. */
export function useClockWidget(): void {
  const { tracks, isLoading } = useTracks();
  const songs = useMemo(
    () => (hasClockWidget && !isLoading ? JSON.stringify(widgetSongs(clockSongs(tracks))) : ""),
    [tracks, isLoading],
  );
  useEffect(() => {
    if (!songs) return;
    // While the folder is read the library changes many times.
    const timer = setTimeout(() => {
      giveClock(JSON.parse(songs) as ReturnType<typeof widgetSongs>, clockPicture).catch(
        () => undefined,
      );
    }, 2000);
    return () => clearTimeout(timer);
  }, [songs]);
}
