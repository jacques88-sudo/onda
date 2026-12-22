import { addTrack, putCover, type FileInfo, type Track } from "@/lib/db";
import type { duplicateIndex } from "@/lib/music";

type KnownTracks = ReturnType<typeof duplicateIndex<Track>>;

const AUDIO_EXT = ["mp3", "m4a", "aac", "flac", "wav", "ogg", "oga", "opus", "weba", "webm", "mp4"];

const MIME_BY_EXT: Record<string, string> = {
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  mp4: "audio/mp4",
  aac: "audio/aac",
  flac: "audio/flac",
  wav: "audio/wav",
  ogg: "audio/ogg",
  oga: "audio/ogg",
  opus: "audio/ogg",
  weba: "audio/webm",
  webm: "audio/webm",
};

export class ImportError extends Error {}

function extensionOf(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot >= 0 ? name.slice(dot + 1).toLowerCase() : "";
}

function titleFromFilename(name: string): string {
  const dot = name.lastIndexOf(".");
  const base = (dot > 0 ? name.slice(0, dot) : name).replace(/_/g, " ").trim();
  return base.replace(/^\d{1,3}\s*[-.)]\s*/, "") || base || "Senza titolo";
}

export const hasAudioName = (name: string) => AUDIO_EXT.includes(extensionOf(name));

export function isAudioFile(file: File): boolean {
  return file.type.startsWith("audio/") || hasAudioName(file.name);
}

function probeDuration(file: Blob): Promise<number> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const audio = new Audio();
    let settled = false;
    const done = (value: number) => {
      if (settled) return;
      settled = true;
      URL.revokeObjectURL(url);
      resolve(Number.isFinite(value) ? value : 0);
    };
    audio.preload = "metadata";
    audio.onloadedmetadata = () => done(audio.duration);
    audio.onerror = () => done(0);
    setTimeout(() => done(0), 8000);
    audio.src = url;
  });
}

/** Shrinks a picture to a square-ish JPEG no larger than 640 px. */
export async function toCoverJpeg(source: Blob): Promise<Blob | null> {
  try {
    const bitmap = await createImageBitmap(source);
    const scale = Math.min(1, 640 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    return await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
  } catch {
    return null;
  }
}

const clean = (v: string | undefined, max = 300) => (v ?? "").trim().slice(0, max);

export interface ReadTrack {
  info: Omit<FileInfo, "cover_id">;
  picture: Blob | null;
}

let reader: Promise<typeof import("music-metadata")> | undefined;
function loadReader() {
  reader ??= import("music-metadata").catch((error: unknown) => {
    reader = undefined;
    throw error;
  });
  return reader;
}

/** Reads what the tags of an audio file say, falling back to its name. Saves nothing. */
export async function readAudioFile(file: File): Promise<ReadTrack> {
  const ext = extensionOf(file.name);
  const info: ReadTrack["info"] = {
    title: titleFromFilename(file.name),
    artist: "",
    album: "",
    genres: [],
    duration_seconds: 0,
    track_no: null,
    year: null,
    mime_type: file.type.startsWith("audio/") ? file.type : (MIME_BY_EXT[ext] ?? "audio/mpeg"),
    size_bytes: file.size,
  };
  let picture: Blob | null = null;
  // Outside the "try": without the reader every file would look like it had no tags.
  const { parseBlob } = await loadReader();
  try {
    const { common, format } = await parseBlob(file, {
      // "AC/DC" is one name, not two artists.
      id3v23Separator: "",
    });
    info.title = clean(common.title) || info.title;
    info.artist = clean(common.artist ?? common.albumArtist);
    info.album = clean(common.album);
    info.genres = (common.genres ?? []).map((genre) => clean(genre)).filter(Boolean);
    info.duration_seconds = format.duration ?? 0;
    info.track_no = common.trackNumber ?? null;
    info.year = common.year ?? null;
    const embedded = common.picture?.[0];
    if (embedded) picture = new Blob([embedded.data as BlobPart], { type: embedded.format });
  } catch {
    // Files without readable tags are still kept, named after the file.
  }
  if (!info.duration_seconds) info.duration_seconds = await probeDuration(file);
  return { info, picture };
}

export async function saveCover(picture: Blob | null): Promise<string | null> {
  const jpeg = picture && (await toCoverJpeg(picture));
  return jpeg ? putCover(jpeg) : null;
}

export function newTrack(info: FileInfo, createdAt = Date.now()): Track {
  return {
    ...info,
    id: crypto.randomUUID(),
    cover_checked: info.cover_id !== null,
    liked: false,
    created_at: createdAt,
  };
}

/**
 * Reads the tags of one audio file and saves a copy of it in the app. Returns null,
 * saving nothing, when the same recording is already in the library.
 */
export async function importTrack(file: File, known?: KnownTracks): Promise<Track | null> {
  if (!isAudioFile(file)) throw new ImportError("non è un file audio");
  if (file.size === 0) throw new ImportError("il file è vuoto");

  const { info, picture } = await readAudioFile(file);
  if (known?.find(info)) return null;
  const track = newTrack({ ...info, cover_id: await saveCover(picture) });
  try {
    await addTrack(track, file.slice(0, file.size, track.mime_type));
  } catch (error) {
    const full = error instanceof DOMException && error.name === "QuotaExceededError";
    throw new ImportError(full ? "spazio sul dispositivo esaurito" : "salvataggio non riuscito");
  }
  known?.add(track);
  return track;
}
