import { deezer } from "@/lib/catalogue";
import { OTHER_VERSION, songKey, type Suggestion, type WantedSource } from "@/lib/discover";
import { norm, rows, str } from "@/lib/lookup";
import type { Track } from "@/lib/music";

/**
 * "Da avere": songs met elsewhere (Shazam, Spotify, a list somebody sent) that the listener
 * would like to have. Those already in the library are left out by themselves.
 */
export interface Found {
  title: string;
  /** Empty when a line does not say who sings. */
  artist: string;
  album: string;
  /** Set for a song asked for in place of a version in the library: see Suggestion. */
  despite?: Record<string, number>;
}

/* ---------- songs the listener already has ---------- */

/** Without brackets, "- 2011 Remaster" and "feat."; names in other alphabets stay as they are. */
const plain = (text: string) => songKey("", text).slice(1) || text.trim().toLowerCase();
const holds = (text: string, part: string) => part !== "" && ` ${text} `.includes(` ${part} `);
/** "Radio Edit" and "Original Mix" are the song itself; "Somebody's Edit" is a remix. */
const SAME_SONG =
  /^(radio|single|album|original|extended|video|short|full|club|dance|pop|stereo|mono|basic|main|ultimate|chr|inch|\d+)$/;
const isRemix = (title: string) =>
  /remix|bootleg|rework/i.test(title) ||
  [...title.matchAll(/(?:[([]|\s-\s)([^()[\]]*)\b(?:edit|mix)\b/gi)].some(([, by]) =>
    norm(by ?? "")
      .split(" ")
      .some((word) => word !== "" && !SAME_SONG.test(word)),
  );

type Named = Pick<Found, "artist" | "title">;

/** The tracks of the library that are a song, even when one of its several singers is missing. */
export function versionsIn(tracks: readonly Track[]): (song: Named) => Track[] {
  const byTitle = new Map<string, { artist: string; remix: boolean; track: Track }[]>();
  for (const track of tracks) {
    const key = plain(track.title);
    const list = byTitle.get(key) ?? [];
    list.push({ artist: plain(track.artist), remix: isRemix(track.title), track });
    byTitle.set(key, list);
  }
  const all = (title: string, artist: string) => {
    const singer = plain(artist);
    return (byTitle.get(plain(title)) ?? [])
      .filter(
        (t) => t.remix === isRemix(title) && (holds(singer, t.artist) || holds(t.artist, singer)),
      )
      .map((t) => t.track);
  };
  // A list may say "title - artist" as well as "artist - title".
  return ({ title, artist }) =>
    artist === "" ? [] : [...new Set([...all(title, artist), ...all(artist, title)])];
}

/** Seconds of difference between two readings of the same recording. */
const SAME_LENGTH = 2;

/** Tells whether a song is in the library, leaving out the versions it is meant to replace. */
export function ownedCheck(
  tracks: readonly Track[],
): (song: Named & Pick<Suggestion, "despite">) => boolean {
  const versions = versionsIn(tracks);
  return (song) =>
    versions(song).some((track) => {
      const before = song.despite?.[track.id];
      // The right file put in the place of the wrong one is still the same track.
      return before === undefined || Math.abs(track.duration_seconds - before) > SAME_LENGTH;
    });
}

/** The song as asked for although these versions of it are in the library. */
export const insteadOf = (song: Found, versions: readonly Track[]): Found =>
  versions.length === 0
    ? song
    : { ...song, despite: Object.fromEntries(versions.map((t) => [t.id, t.duration_seconds])) };

/* ---------- reading what the listener hands over ---------- */

const LINK = /https?:\/\/\S+/gi;
/** "Ho usato Shazam per scoprire Valerie di Amy Winehouse. https://…" */
const SHAZAM = /shazam\S*\s.*?(?:discover|scoprire|find|trovare)\s+(.+?)\s+(?:by|di)\s+(.+)$/i;
const tidy = (text: string) =>
  text
    .replace(/\s+/g, " ")
    .replace(/^["“«]+|["”»]+$/g, "")
    .trim();

/** Reads the sentence Shazam shares; null when it is something else. */
export function readShazam(text: string): Found | null {
  const said = SHAZAM.exec(text.replace(LINK, " ").trim());
  if (!said) return null;
  return {
    title: tidy(said[1] ?? ""),
    artist: tidy((said[2] ?? "").replace(/[.:!\s]+$/, "")),
    album: "",
  };
}

/** The list as other services read it: a song on each line. */
export const asLines = (songs: readonly { artist: string; title: string }[]) =>
  songs.map(({ artist, title }) => tidy([artist, title].filter(Boolean).join(" - "))).join("\n");

/** Reads one line: "artist - title", a sentence from Shazam, or just some words. */
export function readLine(line: string): Found | null {
  const said = readShazam(line);
  if (said) return said;
  const text = line.replace(LINK, " ").trim();
  const entry = tidy(text.replace(/^\s*(?:\d{1,3}[.)]\s+|[-•*]\s+)/, ""));
  if (norm(entry).length < 2 && entry.length < 2) return null;
  const parts = entry.split(/\s+[-–—]\s+|\t+/);
  if (parts.length < 2) return { title: entry, artist: "", album: "" };
  return { artist: tidy(parts[0] ?? ""), title: tidy(parts.slice(1).join(" - ")), album: "" };
}

export const linksOf = (text: string) => text.match(LINK) ?? [];

/** One song on each line; links are read apart. */
export const readLines = (text: string): Found[] =>
  text.split(/\r?\n/).flatMap((line) => readLine(line) ?? []);

/** Splits a table, minding the commas inside quotes. */
export function readTable(text: string): string[][] {
  const first = text.slice(0, 2000);
  const count = (c: string) => first.split(c).length;
  const cut = [",", ";", "\t"].sort((a, b) => count(b) - count(a))[0] ?? ",";
  const table: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const endRow = () => {
    row.push(cell);
    if (row.some((c) => c.trim())) table.push(row);
    row = [];
    cell = "";
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i] ?? "";
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') {
        cell += c;
        i++;
      } else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === cut) {
      row.push(cell);
      cell = "";
    } else if (c === "\n") endRow();
    else if (c !== "\r") cell += c;
  }
  endRow();
  return table;
}

const TITLE = /^(title|track name|track|song|titolo|brano|nome brano)$/i;
const ARTIST = /^(artist|artists|artist name|artist name\(s\)|artista|artisti)$/i;
const ALBUM = /^(album|album name)$/i;

/** A table with a title and an artist column, as Shazam and the Spotify exporters write. */
function readCsv(text: string): Found[] {
  const table = readTable(text);
  // Shazam puts a line with its name above the headings.
  for (const [n, row] of table.slice(0, 5).entries()) {
    const at = (name: RegExp) => row.findIndex((cell) => name.test(cell.trim()));
    const [title, artist, album] = [at(TITLE), at(ARTIST), at(ALBUM)];
    if (title < 0 || artist < 0) continue;
    return table.slice(n + 1).flatMap((cells): Found[] => {
      const song = {
        title: tidy(cells[title] ?? ""),
        artist: tidy(cells[artist] ?? ""),
        album: tidy(cells[album] ?? ""),
      };
      return song.title ? [song] : [];
    });
  }
  return [];
}

/** The files Spotify gives when asked for one's data: saved songs and playlists. */
function readJson(value: unknown): Found[] {
  if (Array.isArray(value)) return (value as unknown[]).flatMap(readJson);
  if (typeof value !== "object" || value === null) return [];
  const entry = value as Record<string, unknown>;
  const title = str(entry["trackName"]) || str(entry["track"]);
  const artist = str(entry["artistName"]) || str(entry["artist"]);
  if (title && artist) {
    // The listening history holds everything ever heard: it is not a list of wishes.
    if ("msPlayed" in entry) return [];
    return [{ title, artist, album: str(entry["albumName"]) || str(entry["album"]) }];
  }
  return Object.values(entry).flatMap(readJson);
}

function readText(name: string, text: string): Found[] {
  if (/\.json$/i.test(name)) {
    try {
      return readJson(JSON.parse(text));
    } catch {
      return [];
    }
  }
  const table = readCsv(text);
  return table.length > 0 || /\.csv$/i.test(name) ? table : readLines(text);
}

/** Reads a list from a file: a table, a text, or what Spotify sends (even still zipped). */
export async function readListFile(file: File): Promise<Found[]> {
  if (!/\.zip$/i.test(file.name)) return readText(file.name, await file.text());
  const zip = await import("@zip.js/zip.js");
  zip.configure({ useWebWorkers: false });
  const reader = new zip.ZipReader(new zip.BlobReader(file));
  try {
    const songs: Found[] = [];
    for (const entry of await reader.getEntries()) {
      const name = entry.filename.slice(entry.filename.lastIndexOf("/") + 1);
      if (entry.directory || !/^(YourLibrary|Playlist).*\.json$|\.csv$/i.test(name)) continue;
      songs.push(...readText(name, await entry.getData(new zip.TextWriter())));
    }
    return songs;
  } finally {
    await reader.close().catch(() => undefined);
  }
}

/* ---------- shared links ---------- */

export function sourceOf(text: string): WantedSource {
  return /shazam/i.test(text) ? "shazam" : /spotify/i.test(text) ? "spotify" : "list";
}

/** What the page of a song says about it, on Shazam or Spotify. */
export function readPage(html: string): Found | null {
  const page = new DOMParser().parseFromString(html, "text/html");
  const meta = (name: string) =>
    tidy(page.querySelector(`meta[property="${name}"]`)?.getAttribute("content") ?? "");
  const name = meta("og:title") || tidy(page.title);
  if (!name) return null;
  // "Song - song and lyrics by Artist | Spotify"
  const by = /^(.+?) - .*?(?:\bby|\bdi) (.+?) \| Spotify$/i.exec(tidy(page.title));
  if (by) return { title: by[1] ?? "", artist: by[2] ?? "", album: "" };
  // "Artist · Album · Song · 2017"
  const said = meta("og:description").split(/\s+·\s+/);
  const singer = said.length > 1 ? said.find((part) => plain(part) !== plain(name)) : undefined;
  if (singer)
    return { title: name, artist: tidy(singer.replace(/^.*(?:Spotify\.)\s*/i, "")), album: "" };
  // "Song - Artist: Song Lyrics, Music Videos & Concerts"
  const cut = /^(.+) - (.+?)(?::.*|\s*\|.*)?$/.exec(name);
  return cut ? { title: cut[1] ?? "", artist: cut[2] ?? "", album: "" } : null;
}

/* ---------- the list ---------- */

export interface Added {
  saved: Suggestion[];
  added: number;
  owned: number;
  /** Already in the list, or written twice. */
  known: number;
}

/** Puts new songs on top of the list, leaving out those already there or in the library. */
export function addWanted(
  saved: readonly Suggestion[],
  songs: readonly Found[],
  isOwned: (song: Found) => boolean,
  from: WantedSource,
): Added {
  const keys = new Set(saved.map((s) => songKey(s.artist, s.title)));
  let id = Math.min(0, ...saved.map((s) => s.id));
  const result: Added = { saved: [], added: 0, owned: 0, known: 0 };
  /** Songs already in the list, now asked for in place of a version in the library. */
  const asked = new Map<string, Suggestion["despite"]>();
  for (const song of songs) {
    const key = songKey(song.artist, song.title);
    if (isOwned(song)) result.owned++;
    // Names in other alphabets leave nothing to compare: better twice than lost.
    else if (key !== "|" && keys.has(key)) {
      result.known++;
      if (song.despite) asked.set(key, song.despite);
    } else {
      keys.add(key);
      result.added++;
      result.saved.push({
        // Below zero until the catalogue tells the real one.
        id: --id,
        title: song.title,
        artist: song.artist,
        album: plainAlbum(song.album),
        cover: "",
        seconds: 0,
        because: "",
        fresh: true,
        from,
        // As written until the original is found; asked for on that very album, it stays there.
        ...(song.album ? { placed: true } : {}),
        ...(song.album && song.despite ? { original: true } : {}),
        ...(song.despite ? { despite: song.despite } : {}),
      });
    }
  }
  for (const song of saved) {
    const despite = asked.get(songKey(song.artist, song.title));
    result.saved.push(despite ? { ...song, despite } : song);
  }
  return result;
}

export const toLookUp = (saved: readonly Suggestion[]) =>
  saved.filter((s) => s.id < 0 && s.looked !== true);

/**
 * Finds a song in the catalogue: picture, taste, and who sings when the line did not tell.
 * What it does not recognise stays as it was written.
 */
export async function lookUpWanted(
  song: Suggestion,
  ask: (path: string) => Promise<unknown> = deezer,
): Promise<Suggestion> {
  const words = `${song.artist} ${song.title}`.trim();
  const text = norm(words.replace(/[()[\]]/g, " "));
  if (!text) return { ...song, looked: true };
  const found = rows(await ask(`search?limit=15&q=${encodeURIComponent(text)}`), "data");
  const total = text.split(" ").length;
  let best: { left: number; row: Record<string, unknown>; artist: string } | null = null;
  for (const row of found) {
    const artist = str((row["artist"] as Record<string, unknown> | undefined)?.["name"]);
    const title = str(row["title"]);
    if (typeof row["id"] !== "number" || !artist || !title) continue;
    if (OTHER_VERSION.test(title) && !OTHER_VERSION.test(words)) continue;
    if (!holds(text, norm(artist)) || !holds(text, plain(title))) continue;
    const said = new Set(`${norm(artist)} ${plain(title)}`.split(" "));
    const left = text.split(" ").filter((word) => !said.has(word)).length;
    const exact = [song.title, song.artist].some((t) => t && plain(t) === plain(title));
    if (!exact && left > total * 0.4) continue;
    if (!best || left < best.left) best = { left, row, artist };
  }
  if (!best) return { ...song, looked: true };
  const title = str(best.row["title"]);
  const album = (best.row["album"] ?? {}) as Record<string, unknown>;
  return {
    ...song,
    id: best.row["id"] as number,
    // The same song written shorter is easier to read than "… - 2010 Remastered Version".
    title:
      plain(song.title) === plain(title) && title.length > song.title.length ? song.title : title,
    artist: best.artist,
    album: (song.placed && song.album) || str(album["title"]) || song.album,
    cover: str(album["cover_medium"]),
    seconds: typeof best.row["duration"] === "number" ? best.row["duration"] : 0,
    looked: true,
  };
}

export const COLLECTION =
  /greatest|\bsingles\b|\bsuccessi\b|antologia|opere complete|\bbox\b|\bstory\b|\bhits\b|\bbest of\b|\bthe best\b|\bthe very best\b|essential|collection|anthology|platinum|\bgold\b|raccolta|il meglio|i grandi successi|\blive\b|dal vivo|in concert|soundtrack|love songs|box set|hi-five|playlist|karaoke|remix/i;
const EDITION =
  /\s*[([][^)\]]*(?:remaster|deluxe|expanded|edition|edizione|anniversary|version|bonus)[^)\]]*[)\]]/gi;
/** Records opened for each song to find when they came out. */
const RECORDS = 10;
/** More songs than an album has: everything somebody ever did. */
const TOO_MANY = 30;

/** "Lean Into It [Expanded]" is "Lean Into It". */
export const plainAlbum = (title: string) => title.replace(EDITION, "").trim() || title;

export interface ShopRecord {
  title: string;
  cover: string;
  kind: "album" | "single" | "collection";
  date: string;
}

/**
 * The record a song is on, for the shop. It often answers with a collection: among the records of
 * the same artist that hold the song, the oldest real album wins, then the oldest single.
 */
export async function shopRecord(
  song: Pick<Suggestion, "artist" | "title">,
  ask: (path: string) => Promise<unknown> = deezer,
): Promise<ShopRecord | null> {
  const text = norm(`${song.artist} ${plain(song.title)}`);
  const found = rows(await ask(`search?limit=100&q=${encodeURIComponent(text)}`), "data");
  const albums = new Map<number, string>();
  for (const row of found) {
    const artist = str((row["artist"] as Record<string, unknown> | undefined)?.["name"]);
    const album = row["album"] as Record<string, unknown> | undefined;
    const id = album?.["id"];
    if (norm(artist) !== norm(song.artist) || plain(str(row["title"])) !== plain(song.title))
      continue;
    if (OTHER_VERSION.test(str(row["title"])) && !OTHER_VERSION.test(song.title)) continue;
    if (typeof id === "number") albums.set(id, str(album?.["title"]));
  }
  // The likely ones first: singles are called like the song, collections by their own words.
  const late = (title: string) =>
    COLLECTION.test(title) ? 2 : plain(title) === plain(song.title) ? 1 : 0;
  const ids = [...albums].sort(([, a], [, b]) => late(a) - late(b)).slice(0, RECORDS);
  const RANK = { album: 0, single: 1, collection: 2 };
  let best: ShopRecord | null = null;
  for (const [id] of ids) {
    const record = (await ask(`album/${id}`)) as Record<string, unknown>;
    const title = str(record["title"]);
    const type = str(record["record_type"]);
    const by = str((record["artist"] as Record<string, unknown> | undefined)?.["name"]);
    if (!title) continue;
    const many = Number(record["nb_tracks"]) > TOO_MANY;
    const kind: ShopRecord["kind"] =
      type === "compile" || many || COLLECTION.test(title) || norm(by) !== norm(song.artist)
        ? "collection"
        : type === "album"
          ? "album"
          : "single";
    const date = str(record["release_date"]) || "9999";
    const less = best ? RANK[kind] - RANK[best.kind] : -1;
    if (!best || less < 0 || (less === 0 && date < best.date))
      best = { title: plainAlbum(title), cover: str(record["cover_medium"]), kind, date };
  }
  return best;
}

/** Writes down what the catalogue answered; a song that turns out to be there already goes. */
export function putLookedUp(
  saved: readonly Suggestion[],
  answers: ReadonlyMap<number, Suggestion>,
): Suggestion[] {
  const seen = new Set(saved.filter((s) => !answers.has(s.id)).map((s) => s.id));
  return saved.flatMap((song) => {
    const next = answers.get(song.id);
    if (!next) return [song];
    if (seen.has(next.id)) return [];
    seen.add(next.id);
    return [next];
  });
}
