import { deezer, RefusedError } from "@/lib/catalogue";
import { OTHER_VERSION, songKey, type Suggestion } from "@/lib/discover";
import { norm, rows, str } from "@/lib/lookup";
import { COLLECTION, plainAlbum, shopRecord } from "@/lib/wanted";

/**
 * The album a song first came out with. MusicBrainz, written by people, tells a real album from a
 * collection, a concert or a single, and when each came out; Deezer, a shop, often does not.
 */
type Ask = (path: string) => Promise<unknown>;

/** The archive cannot be reached, or is too busy to answer. */
export class ArchiveError extends Error {}

/** MusicBrainz takes one question a second from each listener. */
const PAUSE = 1100;
let turn: Promise<unknown> = Promise.resolve();
export function musicBrainz(path: string): Promise<unknown> {
  const run = async () => {
    try {
      const answer = await fetch(`https://musicbrainz.org/ws/2/${path}&fmt=json`, {
        signal: AbortSignal.timeout(12_000),
      });
      if (!answer.ok) throw new ArchiveError(`musicbrainz ${answer.status}`);
      return (await answer.json()) as unknown;
    } catch (error) {
      throw error instanceof ArchiveError ? error : new ArchiveError(String(error));
    } finally {
      await new Promise((done) => setTimeout(done, PAUSE));
    }
  };
  const result = turn.then(run, run);
  turn = result.catch(() => undefined);
  return result;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const plain = (title: string) => songKey("", title).slice(1) || title.trim().toLowerCase();
const holds = (text: string, part: string) => part !== "" && ` ${text} `.includes(` ${part} `);
const alike = (a: string, b: string) => holds(a, b) || holds(b, a);
const creditOf = (value: unknown) =>
  rows(value, "artist-credit")
    .map((c) => str(c["name"]) + str(c["joinphrase"]))
    .join("");

/** The title as asked for: without what is in brackets and what comes after a dash. */
function bare(title: string): string {
  const cut = title
    .replace(/\([^)]*\)|\[[^\]]*\]/g, " ")
    .replace(/\s[-–]\s.*$/, "")
    .replace(/\s(feat\.?|ft\.?)\s.*$/i, "")
    .replace(/\s+/g, " ")
    .trim();
  return cut || title.trim();
}
const quoted = (text: string) => `"${text.replace(/["\\]/g, " ").trim()}"`;
/** "A, B & C" is written by each archive its own way: the first name is enough. */
const firstOf = (artist: string) =>
  artist.split(/\s*(?:,|;|&|\bfeat\.?|\bft\.?|\sx\s)\s*/i)[0]?.trim() || artist;

type Kind = "album" | "soundtrack" | "ep" | "single" | "collection";
export interface OnRecord {
  title: string;
  kind: Kind;
  /** "9999" when nobody wrote it down. */
  date: string;
}

const GATHERED = /compilation|live|remix|dj-mix|demo|karaoke|interview|spokenword|audio/;
const HITS =
  /greatest|\bhits\b|\bbest of\b|\bthe best\b|\bil meglio\b|grandi successi|\bcollection\b|antholog|antologia|raccolta/i;

function kindOf(group: Record<string, unknown>, credit: string): Kind {
  const also = group["secondary-types"];
  const second = (Array.isArray(also) ? also : []).map(str).join(" ").toLowerCase();
  const first = str(group["primary-type"]).toLowerCase();
  if (GATHERED.test(second) || HITS.test(str(group["title"]))) return "collection";
  if (second.includes("soundtrack")) return "soundtrack";
  if (/^various artists$/i.test(credit.trim())) return "collection";
  if (first === "album" || first === "ep" || first === "single") return first;
  return "collection";
}

/** The records a song is on, each with the date it first came out. */
export function readRecords(answer: unknown, song: Pick<Suggestion, "artist" | "title">) {
  const found = new Map<string, OnRecord>();
  const singer = norm(firstOf(song.artist));
  for (const recording of rows(answer, "recordings")) {
    const title = str(recording["title"]);
    if (plain(title) !== plain(song.title)) continue;
    if (OTHER_VERSION.test(`${title} ${str(recording["disambiguation"])}`)) continue;
    if (!alike(norm(creditOf(recording)), singer)) continue;
    for (const release of rows(recording, "releases")) {
      const group = release["release-group"];
      const status = str(release["status"]);
      if (!isRecord(group) || (status && status !== "Official")) continue;
      const name = str(group["title"]) || str(release["title"]);
      if (!name) continue;
      const id = str(group["id"]) || name;
      const date = str(release["date"]) || "9999";
      const known = found.get(id);
      if (!known) {
        const kind = kindOf({ ...group, title: name }, creditOf(release));
        found.set(id, { title: name, kind, date });
      } else if (date < known.date) known.date = date;
    }
  }
  return [...found.values()];
}

const yearOf = (record: OnRecord) => Number(record.date.slice(0, 4)) || 9999;
/** An album this many years after the single holds it as a memory, not as its own. */
const LATER = 3;

/** The record a song belongs to: its album, or the single when there never was one. */
export function chooseRecord(records: readonly OnRecord[]): OnRecord | null {
  const first = (kind: Kind) =>
    records.filter((r) => r.kind === kind).sort((a, b) => a.date.localeCompare(b.date))[0];
  const single = first("single");
  const near = (record: OnRecord | undefined, years: number) =>
    record && (!single || yearOf(single) === 9999 || yearOf(record) - yearOf(single) <= years)
      ? record
      : undefined;
  return (
    near(first("album"), LATER) ??
    near(first("soundtrack"), 1) ??
    near(first("ep"), 1) ??
    single ??
    first("album") ??
    first("collection") ??
    null
  );
}

/** The picture of an album, when it is not the one the song came with. */
async function coverOf(artist: string, album: string, ask: Ask): Promise<string> {
  const text = `${firstOf(artist)} ${album}`;
  const found = rows(await ask(`search/album?limit=15&q=${encodeURIComponent(text)}`), "data");
  const match = found.find((row) => {
    const by = norm(str((row["artist"] as Record<string, unknown> | undefined)?.["name"]));
    return (
      norm(plainAlbum(str(row["title"]))) === norm(plainAlbum(album)) &&
      alike(by, norm(firstOf(artist)))
    );
  });
  return str(match?.["cover_medium"]);
}

/** Puts a song on the album it came out with, whatever the list or the shop said. */
export async function findOriginal(
  song: Suggestion,
  archive: Ask = musicBrainz,
  ask: Ask = deezer,
): Promise<Suggestion> {
  // A record the shop refuses to open is only one less to choose from.
  const shop: Ask = (path) =>
    ask(path).catch((error: unknown) => {
      if (error instanceof RefusedError) return {};
      throw error;
    });
  const title = bare(song.title);
  const put = (album: string, cover: string): Suggestion => ({
    ...song,
    album,
    cover,
    placed: true,
    original: true,
  });
  let record: OnRecord | null = null;
  for (const artist of new Set([song.artist, firstOf(song.artist)])) {
    const query = `recording:${quoted(title)} AND artist:${quoted(artist)} AND status:official`;
    const answer = await archive(`recording?limit=100&query=${encodeURIComponent(query)}`);
    record = chooseRecord(readRecords(answer, song));
    if (record) break;
  }
  if (!record || record.kind === "single" || record.kind === "collection") {
    // Little known songs: the shop may have the album the archive lacks.
    const written =
      song.album !== "" && !COLLECTION.test(song.album) && plain(song.album) !== plain(song.title);
    const there = await shopRecord(song, shop);
    const better =
      there &&
      there.kind !== "collection" &&
      // A single tells nothing against the album somebody wrote down.
      !(there.kind === "single" && !record && written) &&
      (!record ||
        record.kind === "collection" ||
        (there.kind === "album" &&
          Math.abs(Number(there.date.slice(0, 4)) - yearOf(record)) <= LATER));
    if (better) return put(there.title, there.cover || song.cover);
    if (there && !record && !written)
      record = { title: there.title, kind: there.kind, date: there.date };
  }
  // Nobody knows more than what is written.
  if (!record || (record.kind === "collection" && song.album && !COLLECTION.test(song.album)))
    return put(plainAlbum(song.album), song.cover);
  const same = norm(plainAlbum(song.album)) === norm(record.title);
  const cover = (!same || !song.cover) && (await coverOf(song.artist, record.title, shop));
  return put(record.title, cover || song.cover);
}
