import { deezer, getJson, jsonp } from "@/lib/catalogue";

export interface ArtistResult {
  name: string;
  image: Blob | null;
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

async function getImage(url: string): Promise<Blob | null> {
  const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) return null;
  const blob = await res.blob();
  return blob.type.startsWith("image/") && blob.size > 0 && blob.size <= 2_000_000 ? blob : null;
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

async function findArtist(name: string): Promise<ArtistResult | null> {
  const [catalogue, wiki] = await Promise.allSettled([
    deezer(`search/artist?limit=5&q=${encodeURIComponent(name)}`),
    getJson(
      "https://it.wikipedia.org/w/api.php?origin=*&action=query&list=search&format=json&srlimit=8&srsearch=" +
        encodeURIComponent(`intitle:"${name.replace(/"/g, " ")}"`),
    ),
  ]);
  if (catalogue.status === "rejected" && wiki.status === "rejected") {
    throw new Error("artist lookup unavailable");
  }

  let image: Blob | null = null;
  let fans: number | null = null;
  let found = name;
  let matched = false;
  if (catalogue.status === "fulfilled") {
    const hit = rows(catalogue.value, "data").find((r) => norm(str(r["name"])) === norm(name));
    if (hit) {
      matched = true;
      found = str(hit["name"]) || name;
      fans = typeof hit["nb_fan"] === "number" ? hit["nb_fan"] : null;
      const picture = str(hit["picture_xl"]) || str(hit["picture_big"]);
      // Deezer serves a grey placeholder when it has no photo; its URL has an empty hash.
      if (picture && !picture.includes("/artist//"))
        image = await getImage(picture).catch(() => null);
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

  return matched ? { name: found, image, bio, url, fans } : null;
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

export async function lookupArtist(name: string): Promise<Lookup<"artist", ArtistResult>> {
  try {
    return { ok: true, artist: await findArtist(name) };
  } catch {
    return { ok: false, artist: null };
  }
}
