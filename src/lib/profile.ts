/** The picture the listener chose for themselves: small, and written out in full. */
export interface Profile {
  /** A "data:" address, or nothing. */
  photo: string;
}
/** Where it is kept, among the settings. */
export const PROFILE = "profile";

export function normalizeProfile(value: unknown): Profile {
  const photo = (value as Partial<Profile> | null | undefined)?.photo;
  return { photo: typeof photo === "string" && photo.startsWith("data:image/") ? photo : "" };
}

const SIDE = 320;

/** The middle of a picture as a small square, or null when it cannot be read. */
export async function toProfilePhoto(source: Blob): Promise<string | null> {
  try {
    const bitmap = await createImageBitmap(source);
    const side = Math.min(bitmap.width, bitmap.height);
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = SIDE;
    const pen = canvas.getContext("2d")!;
    pen.imageSmoothingQuality = "high";
    // A drawing without a background would turn black.
    pen.fillStyle = "#fff";
    pen.fillRect(0, 0, SIDE, SIDE);
    const [x, y] = [(bitmap.width - side) / 2, (bitmap.height - side) / 2];
    pen.drawImage(bitmap, x, y, side, side, 0, 0, SIDE, SIDE);
    bitmap.close();
    return canvas.toDataURL("image/jpeg", 0.85);
  } catch {
    return null;
  }
}
