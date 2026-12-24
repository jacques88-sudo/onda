import { deezer, getJson, jsonp } from "@/lib/catalogue";
import { MUSIC_WORDS, norm, rows, str } from "@/lib/lookup";

/** A picture found online, for the listener to choose among many. */
export interface FoundPicture {
  url: string;
  title: string;
  artist: string;
  from: "Deezer" | "Apple" | "Wikipedia";
}

const words = (text: string) => norm(text).split(" ").filter(Boolean);

/** Puts the covers that say what was looked for first, each picture once. */
export function sortCovers(found: readonly FoundPicture[], term: string): FoundPicture[] {
  const wanted = new Set(words(term));
  const score = (picture: FoundPicture) => {
    const said = new Set(words(`${picture.artist} ${picture.title}`));
    const shared = [...said].filter((word) => wanted.has(word)).length;
    return shared / Math.max(1, wanted.size) + shared / Math.max(1, said.size);
  };
  const seen = new Set<string>();
  const scored = found.map((picture) => ({ picture, score: score(picture) }));
  // When some answer well, those that share a word by chance only get in the way.
  const best = Math.max(0, ...scored.map((s) => s.score));
  return scored
    .filter((s) => s.score >= best / 3)
    .sort((a, b) => b.score - a.score)
    .map(({ picture }) => picture)
    .filter(({ url }) => !seen.has(url) && seen.add(url));
}

/** Covers of the records that answer to some words; an error only when nobody answers. */
export async function searchCovers(term: string): Promise<FoundPicture[]> {
  const q = encodeURIComponent(term);
  const [first, second] = await Promise.allSettled([
    deezer(`search/album?limit=15&q=${q}`),
    jsonp(`https://itunes.apple.com/search?country=IT&media=music&entity=album&limit=15&term=${q}`),
  ]);
  if (first.status === "rejected" && second.status === "rejected") {
    throw new Error("covers unavailable");
  }
  const found: FoundPicture[] = [];
  if (first.status === "fulfilled") {
    for (const r of rows(first.value, "data")) {
      const url = str(r["cover_xl"]) || str(r["cover_big"]);
      // Without a cover Deezer serves a grey one, whose address has an empty name.
      if (!url.startsWith("https://") || url.includes("/cover//")) continue;
      const artist = r["artist"] as Record<string, unknown> | undefined;
      found.push({ url, title: str(r["title"]), artist: str(artist?.["name"]), from: "Deezer" });
    }
  }
  if (second.status === "fulfilled") {
    for (const r of rows(second.value, "results")) {
      const small = str(r["artworkUrl100"]);
      if (!small.startsWith("https://")) continue;
      found.push({
        url: small.replace(/100x100bb/, "1000x1000bb"),
        title: str(r["collectionName"]),
        artist: str(r["artistName"]),
        from: "Apple",
      });
    }
  }
  return sortCovers(found, term);
}

/** Photos among the pages of Wikipedia: first those about a musician with this very name. */
export async function searchPhotos(name: string): Promise<FoundPicture[]> {
  const ask = async (language: string, kind: string) => {
    const query = encodeURIComponent(`${name} ${kind}`);
    const answer = (await getJson(
      `https://${language}.wikipedia.org/w/api.php?origin=*&action=query&format=json&generator=search` +
        `&gsrlimit=8&gsrsearch=${query}&prop=pageimages&piprop=thumbnail&pithumbsize=960`,
    )) as { query?: { pages?: Record<string, Record<string, unknown>> } };
    return Object.values(answer.query?.pages ?? {})
      .sort((a, b) => Number(a["index"]) - Number(b["index"]))
      .flatMap((page): FoundPicture[] => {
        const thumbnail = page["thumbnail"] as Record<string, unknown> | undefined;
        const url = str(thumbnail?.["source"]);
        const title = str(page["title"]);
        const said = new Set(words(title));
        // Only pages about this name: the search also finds who merely mentions it.
        const about = words(name).length > 0 && words(name).every((word) => said.has(word));
        return url.startsWith("https://") && about
          ? [{ url, title, artist: name, from: "Wikipedia" }]
          : [];
      });
  };
  const answers = await Promise.allSettled([ask("it", "musica"), ask("en", "music")]);
  if (answers.every((a) => a.status === "rejected")) throw new Error("photos unavailable");
  const seen = new Set<string>();
  const rank = ({ title }: FoundPicture) =>
    (norm(title) === norm(name) ? 1 : 0) + (MUSIC_WORDS.test(title) ? 1 : 0);
  return answers
    .flatMap((a) => (a.status === "fulfilled" ? a.value : []))
    .sort((a, b) => rank(b) - rank(a))
    .filter(({ url }) => !seen.has(url) && seen.add(url));
}
