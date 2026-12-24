import { deezer, getJson, jsonp } from "@/lib/catalogue";
import { artistKey, getArtistInfo } from "@/lib/db";

export interface ArtistResult {
  name: string;
  image: Blob | null;
  /** True when there is a photo but it could not be read just now. */
  imageMissed: boolean;
  /** Who it is in the Deezer catalogue; 0 when it is not there. */
  deezerId: number;
  bio: string;
  url: string | null;
  fans: number | null;
}

export const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\([^)]*\)|\[[^\]]*\]/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

const loosely = (a: string, b: string) => {
  const x = norm(a);
  const y = norm(b);
  return x.length > 0 && y.length > 0 && (x.includes(y) || y.includes(x));
};

export async function getImage(url: string): Promise<Blob | null> {
  const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) return null;
  const blob = await res.blob();
  return blob.type.startsWith("image/") && blob.size > 0 && blob.size <= 8_000_000 ? blob : null;
}

const MUSIC_WORDS =
  /cantant|cantautor|musicist|musical|band\b|rapper|compositor|\bduo\b|disc jockey|\bdj\b|produttor|chitarrist|pianist|orchestra|\btrio\b|violinist|batterist/i;

export const str = (v: unknown) => (typeof v === "string" ? v : "");
export const rows = (v: unknown, key: string): Record<string, unknown>[] => {
  if (typeof v !== "object" || v === null) return [];
  const list = (v as Record<string, unknown>)[key];
  return Array.isArray(list) ? (list as Record<string, unknown>[]) : [];
};

async function findCover(input: {
  artist: string;
  album: string;
  title: string;
}): Promise<Blob | null> {
  const byAlbum = input.album.length > 0;
  const wanted = byAlbum ? input.album : input.title;
  const term = `${input.artist} ${wanted}`.trim();
  if (!term) return null;
  const url =
    "https://itunes.apple.com/search?country=IT&media=music&limit=8" +
    `&entity=${byAlbum ? "album" : "song"}&term=${encodeURIComponent(term)}`;
  const results = rows(await jsonp(url), "results");
  const match = results.find((r) => {
    const name = str(byAlbum ? r["collectionName"] : r["trackName"]);
    const artistOk = !input.artist || loosely(str(r["artistName"]), input.artist);
    return loosely(name, wanted) && artistOk;
  });
  const art = str(match?.["artworkUrl100"]);
  if (!art) return null;
  return getImage(art.replace(/100x100bb/, "600x600bb"));
}

/** An artist as the Deezer catalogue knows it. */
export interface CatalogueArtist {
  id: number;
  name: string;
  fans: number | null;
  /** Empty when there is no photo. */
  picture: string;
}

const readArtists = (answer: unknown): CatalogueArtist[] =>
  rows(answer, "data").flatMap((r) => {
    const picture = str(r["picture_xl"]) || str(r["picture_big"]);
    return typeof r["id"] === "number" && str(r["name"])
      ? [
          {
            id: r["id"],
            name: str(r["name"]),
            fans: typeof r["nb_fan"] === "number" ? r["nb_fan"] : null,
            // Deezer serves a grey placeholder when it has no photo; its URL has an empty hash.
            picture:
              picture.startsWith("https://") && !picture.includes("/artist//") ? picture : "",
          },
        ]
      : [];
  });

type Ask = (path: string) => Promise<unknown>;

export const searchArtists = async (name: string, ask: Ask = deezer) =>
  readArtists(await ask(`search/artist?limit=25&q=${encodeURIComponent(name)}`));

/** Records looked for to tell an artist from its namesakes. */
const PROOFS = 3;

/**
 * The artist of the catalogue with this name. Many share one: the right one is who made the
 * records of the library, or else the one with more fans.
 */
export async function identifyArtist(
  name: string,
  albums: readonly string[] = [],
  ask: Ask = deezer,
): Promise<CatalogueArtist | null> {
  const same = (await searchArtists(name, ask)).filter((a) => norm(a.name) === norm(name));
  if (same.length > 1) {
    const quoted = (text: string) => `"${text.replace(/"/g, " ")}"`;
    const titles = [...new Set(albums)].filter((title) => norm(title));
    for (const title of titles.slice(0, PROOFS)) {
      const query = `artist:${quoted(name)} album:${quoted(title)}`;
      const records = rows(
        await ask(`search/album?limit=10&q=${encodeURIComponent(query)}`),
        "data",
      ).filter((r) => loosely(str(r["title"]), title));
      for (const record of records) {
        const author = record["artist"] as Record<string, unknown> | undefined;
        const found = same.find((a) => a.id === author?.["id"]);
        if (found) return found;
      }
    }
  }
  return same.sort((a, b) => (b.fans ?? 0) - (a.fans ?? 0))[0] ?? null;
}

/** Deezer id of an artist, as chosen by the listener or found before; 0 when it is not there. */
export async function artistIdOf(
  name: string,
  albums: readonly string[] = [],
  ask: Ask = deezer,
): Promise<number> {
  const known = (await getArtistInfo(artistKey(name)).catch(() => undefined))?.deezer_id;
  return known ?? (await identifyArtist(name, albums, ask))?.id ?? 0;
}

async function findArtist(name: string, albums: readonly string[]): Promise<ArtistResult | null> {
  const [catalogue, wiki] = await Promise.allSettled([
    identifyArtist(name, albums),
    getJson(
      "https://it.wikipedia.org/w/api.php?origin=*&action=query&list=search&format=json&srlimit=8&srsearch=" +
        encodeURIComponent(`intitle:"${name.replace(/"/g, " ")}"`),
    ),
  ]);
  if (catalogue.status === "rejected" && wiki.status === "rejected") {
    throw new Error("artist lookup unavailable");
  }

  let image: Blob | null = null;
  let imageMissed = false;
  let deezerId = 0;
  let fans: number | null = null;
  let found = name;
  let matched = false;
  if (catalogue.status === "fulfilled") {
    const hit = catalogue.value;
    if (hit) {
      matched = true;
      found = hit.name;
      fans = hit.fans;
      deezerId = hit.id;
      if (hit.picture) {
        image = await getImage(hit.picture).catch(() => null);
        imageMissed = image === null;
      }
    }
  }

  let bio = "";
  let url: string | null = null;
  if (wiki.status === "fulfilled") {
    const query = (wiki.value as Record<string, unknown>)["query"];
    // Pages named exactly like the artist; "Phoenix (gruppo musicale)" beats plain "Phoenix".
    const exact = rows(query, "search").filter((r) => norm(str(r["title"])) === norm(name));
    const page = exact.find((r) => MUSIC_WORDS.test(str(r["title"]))) ?? exact[0];
    const title = str(page?.["title"]);
    if (title) {
      try {
        const summary = (await getJson(
          `https://it.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`,
        )) as Record<string, unknown>;
        const extract = str(summary["extract"]);
        // Only keep a page that is clearly about music, never a namesake.
        if (summary["type"] === "standard" && MUSIC_WORDS.test(extract)) {
          matched = true;
          bio = extract.slice(0, 1200);
          const urls = summary["content_urls"] as
            Record<string, Record<string, unknown>> | undefined;
          url = str(urls?.["desktop"]?.["page"]) || null;
        }
      } catch {
        // Keep the picture even when the biography cannot be read.
      }
    }
  }

  return matched ? { name: found, image, imageMissed, deezerId, bio, url, fans } : null;
}

type Lookup<K extends string, T> =
  ({ ok: true } & Record<K, T | null>) | ({ ok: false } & Record<K, null>);

export async function lookupCover(track: {
  artist: string;
  album: string;
  title: string;
}): Promise<Lookup<"cover", Blob>> {
  try {
    return { ok: true, cover: await findCover(track) };
  } catch {
    return { ok: false, cover: null };
  }
}

export async function lookupArtist(
  name: string,
  albums: readonly string[] = [],
): Promise<Lookup<"artist", ArtistResult>> {
  try {
    return { ok: true, artist: await findArtist(name, albums) };
  } catch {
    return { ok: false, artist: null };
  }
}
