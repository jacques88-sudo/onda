import { patchTracks, putCover } from "@/lib/db";
import { toCoverJpeg } from "@/lib/import";

/** Saves a picture found online and returns its key, or null when it cannot be read. */
export async function storeOnlineImage(image: Blob): Promise<string | null> {
  const jpeg = await toCoverJpeg(image);
  return jpeg ? putCover(jpeg) : null;
}

export async function applyCover(image: Blob | null, trackIds: string[]): Promise<boolean> {
  const coverId = image ? await storeOnlineImage(image) : null;
  await patchTracks(
    trackIds,
    coverId ? { cover_id: coverId, cover_checked: true } : { cover_checked: true },
  );
  return coverId !== null;
}
