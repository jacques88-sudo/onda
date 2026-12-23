import { norm, rows, str } from "@/lib/lookup";
import { songKey } from "@/lib/discover";

/**
 * Whole songs, in the player YouTube gives to other sites. Finding the right video takes a free
 * key, which every listener makes for themselves: it stays on the device, never in this code.
 */
export const KEY_SETTING = "youtube-key";
export const VIDEOS_SETTING = "youtube-videos";

/** YouTube allows what it answers to be kept for thirty days. */
const KEPT = 29 * 86_400_000;

export interface KnownVideo {
  /** Empty when YouTube had nothing fitting. */
  id: string;
  at: number;
}
export type KnownVideos = Record<string, KnownVideo>;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** What was found lately, without what is too old to be kept. */
export function normalizeVideos(value: unknown, now = Date.now()): KnownVideos {
  if (!isRecord(value)) return {};
  return Object.fromEntries(
    Object.entries(value).flatMap(([key, video]) => {
      if (!isRecord(video) || typeof video["at"] !== "number") return [];
      const age = now - video["at"];
      return age >= 0 && age < KEPT ? [[key, { id: str(video["id"]), at: video["at"] }]] : [];
    }),
  );
}

/** Why YouTube did not answer: the key is wrong, or its hundred searches of the day are over. */
export class YouTubeError extends Error {
  constructor(readonly reason: "key" | "quota" | "network") {
    super(reason);
  }
}

async function ask(path: string, params: Record<string, string>, key: string): Promise<unknown> {
  const query = new URLSearchParams({ ...params, key });
  let answer: Response;
  try {
    answer = await fetch(`https://www.googleapis.com/youtube/v3/${path}?${query}`, {
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new YouTubeError("network");
  }
  const body: unknown = await answer.json().catch(() => null);
  if (answer.ok) return body;
  if (answer.status >= 500) throw new YouTubeError("network");
  const error = isRecord(body) && isRecord(body["error"]) ? body["error"] : {};
  const reason = str(rows(error, "errors")[0]?.["reason"]);
  throw new YouTubeError(
    answer.status === 429 || /quota|rateLimit/i.test(reason) ? "quota" : "key",
  );
}

/** Throws when the key does not work. Costs none of the searches of the day. */
export async function checkKey(key: string): Promise<void> {
  await ask("videos", { part: "id", id: "jNQXAC9IVRw" }, key);
}

const OTHER =
  /\b(karaoke|cover|live|dal vivo|remix|instrumental|strumentale|reaction|tutorial|lesson|sped up|slowed|nightcore|8d|1 hour|10 hours)\b/i;

const plain = (text: string) => {
  const box = document.createElement("textarea");
  box.innerHTML = text;
  return box.value;
};

/** Under which name the video of a song is kept. */
export const videoKey = (song: Wanted) => `${song.artist}|${song.title}`.toLowerCase();

interface Wanted {
  artist: string;
  title: string;
}

/** The video that looks most like the song itself, or nothing when none does. */
export function pickVideo(song: Wanted, answer: unknown): string {
  const [, title = ""] = songKey(song.artist, song.title).split("|");
  const artist = norm(song.artist);
  let best = "";
  let most = 0;
  rows(answer, "items").forEach((item, place) => {
    const id = isRecord(item["id"]) ? str(item["id"]["videoId"]) : "";
    const about = isRecord(item["snippet"]) ? item["snippet"] : {};
    const name = plain(str(about["title"]));
    const channel = norm(plain(str(about["channelTitle"])));
    const said = norm(name);
    if (!id || !said.includes(title)) return;
    if (artist && !said.includes(artist) && !channel.includes(artist)) return;
    if (OTHER.test(name) && !OTHER.test(song.title)) return;
    // "Artist - Topic" are the records as the labels hand them over, without scenes in between.
    const points =
      10 - place + (channel.endsWith("topic") ? 6 : 0) + (channel.includes(artist) ? 3 : 0);
    if (points > most) {
      most = points;
      best = id;
    }
  });
  return best;
}

export async function findVideo(song: Wanted, key: string): Promise<string> {
  const answer = await ask(
    "search",
    {
      part: "snippet",
      type: "video",
      videoEmbeddable: "true",
      videoSyndicated: "true",
      maxResults: "8",
      q: `${song.artist} ${song.title}`.trim(),
    },
    key,
  );
  return pickVideo(song, answer);
}

/* ---------- the player ---------- */

interface Player {
  loadVideoById(id: string): void;
  playVideo(): void;
  pauseVideo(): void;
  getPlayerState(): number;
  destroy(): void;
}
interface PlayerEvent {
  data: number;
}
interface YouTubeApi {
  Player: new (
    place: HTMLElement,
    options: {
      videoId: string;
      width: string;
      height: string;
      playerVars: Record<string, string | number>;
      events: {
        onReady: () => void;
        onStateChange: (event: PlayerEvent) => void;
        onError: (event: PlayerEvent) => void;
      };
    },
  ) => Player;
}
export type { Player as YouTubePlayer };

declare global {
  interface Window {
    YT?: YouTubeApi;
    onYouTubeIframeAPIReady?: () => void;
  }
}

export const ENDED = 0;
export const PLAYING = 1;
export const PAUSED = 2;

let loading: Promise<YouTubeApi> | undefined;
/** YouTube's own script, asked for only when a song starts. */
export function youTubeApi(): Promise<YouTubeApi> {
  loading ??= new Promise<YouTubeApi>((resolve, reject) => {
    const script = document.createElement("script");
    const fail = () => {
      loading = undefined;
      script.remove();
      reject(new YouTubeError("network"));
    };
    const timer = setTimeout(fail, 12_000);
    window.onYouTubeIframeAPIReady = () => {
      clearTimeout(timer);
      if (window.YT) resolve(window.YT);
      else fail();
    };
    script.onerror = () => {
      clearTimeout(timer);
      fail();
    };
    script.src = "https://www.youtube.com/iframe_api";
    document.head.append(script);
  });
  return loading;
}
