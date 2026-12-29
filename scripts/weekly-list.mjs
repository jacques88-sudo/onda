/**
 * Helps to make the list of the week that "Scopri" shows (public/scopri.json).
 *
 *   node scripts/weekly-list.mjs artists <library.csv> [tastes] [listened]
 *     artists of the library to start from, drawn at random; tastes are genres or first
 *     folders, such as "Rock,Italiani"; listened is what the listener plays these days, such
 *     as "Litfiba (12), Björk (3)", and weighs as much as the library
 *   node scripts/weekly-list.mjs write <library.csv> <proposed.txt> <songs.json> <monday>
 *     checks the songs, [{ "artist", "title", "ties" }], and writes the list; ties say why a song
 *     is there: [{ "artist": of the library, "text": "Canta con ..." }], without text for
 *     artists that sound alike. Not needed for artists already in the library.
 *
 * The library and the songs already proposed stay outside this repository, which is public.
 */
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";

const [what, library, history, chosen, monday] = process.argv.slice(2);
const LEFT_OUT = /natale|disney|bambini/i;
const OTHER = /karaoke|tribute|made famous|instrumental|strumentale|sped up|slowed|\blive\b|remix/i;

const norm = (s) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\([^)]*\)|\[[^\]]*\]/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
/** The same as songKey in src/lib/discover.ts. */
const keyOf = (artist, title) =>
  `${norm(artist)}|${norm(title.replace(/\s[-–]\s.*$/, "").replace(/\s(feat\.?|ft\.?)\s.*$/i, ""))}`;

function readCsv(file) {
  const text = readFileSync(file, "utf8").replace(/^\uFEFF/, "");
  const lines = [[""]];
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    const line = lines.at(-1);
    if (quoted && c === '"' && text[i + 1] === '"') line[line.length - 1] += text[++i];
    else if (c === '"') quoted = !quoted;
    else if (!quoted && c === ",") line.push("");
    else if (!quoted && c === "\n") lines.push([""]);
    else if (c !== "\r" || quoted) line[line.length - 1] += c;
  }
  const [head, ...rest] = lines.filter((l) => l.length > 1);
  return rest.map((l) => Object.fromEntries(head.map((name, i) => [name, l[i] ?? ""])));
}

const tracks = readCsv(library);
if (tracks.length === 0 || !tracks[0].artista) throw new Error("the library cannot be read");

if (what === "artists") {
  const tastes = (history ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const wanted = (t) =>
    tastes.length === 0 ||
    [t.genere, t.cartella.split(/[\\/]/)[0]].some((name) => tastes.includes(name.toLowerCase()));
  const counts = new Map();
  for (const t of tracks)
    if (wanted(t) && !LEFT_OUT.test(t.genere))
      counts.set(t.artista, (counts.get(t.artista) ?? 0) + 1);
  const listens = new Map(
    [...(chosen ?? "").matchAll(/\s*(.+?) \((\d+)\)[,.]?/g)].map((m) => [norm(m[1]), Number(m[2])]),
  );
  const heard = (name) => Math.sqrt(listens.get(norm(name)) ?? 0);
  const sum = (of) => [...counts].reduce((all, entry) => all + of(entry), 0);
  const played = sum(([name]) => heard(name));
  const total = [...listens.values()].reduce((a, b) => a + b, 0);
  const pull =
    played > 0 ? (Math.min(1, total / 40) * sum(([, count]) => Math.sqrt(count))) / played : 0;
  const drawn = [...counts]
    .map(([name, count]) => ({
      name,
      count,
      at: Math.random() ** (1 / (Math.sqrt(count) + pull * heard(name))),
    }))
    .sort((a, b) => b.at - a.at)
    .slice(0, 45);
  for (const { name, count } of drawn) console.log(`${name} (${count})`);
} else if (what === "write") {
  const day = new Date(`${monday}T12:00:00Z`);
  if (day.getUTCDay() !== 1) throw new Error(`${monday} is not a Monday`);
  const songs = JSON.parse(readFileSync(chosen, "utf8"));
  const owned = new Set(tracks.map((t) => keyOf(t.artista, t.titolo)));
  const titles = new Map(tracks.map((t) => [keyOf("", t.titolo), t.artista]));
  const had = new Set(tracks.map((t) => norm(t.artista)));
  const proposed = new Set(existsSync(history) ? readFileSync(history, "utf8").split("\n") : []);
  const seen = new Set();
  const wrong = [];
  for (const { artist, title, sure, ties } of songs) {
    const key = keyOf(artist ?? "", title ?? "");
    const say = (why) => wrong.push(`${artist} - ${title}: ${why}`);
    if (!artist || !title) say("without a name");
    else if (owned.has(key)) say("already in the library");
    // The listener wants no other versions of what they have: say "sure" if it is another song.
    else if (!sure && titles.has(keyOf("", title)))
      say(`the same title as one by ${titles.get(keyOf("", title))}`);
    else if (proposed.has(key)) say("already proposed");
    else if (OTHER.test(title)) say("another version");
    else if (seen.has(norm(artist))) say("artist already in the list");
    else if (!had.has(norm(artist)) && !(ties ?? []).some((tie) => had.has(norm(tie.artist ?? ""))))
      say("without a reason: no tie to an artist of the library");
    seen.add(norm(artist ?? ""));
  }
  const familiar = songs.filter((s) => had.has(norm(s.artist ?? ""))).length;
  if (songs.length !== 30) wrong.push(`${songs.length} songs, and not 30`);
  if (familiar > 5) wrong.push(`${familiar} artists already in the library, at most 5`);
  if (wrong.length > 0) {
    console.error(wrong.join("\n"));
    process.exit(1);
  }
  const list = {
    week: monday,
    songs: songs.map(({ artist, title, ties }) => ({ artist, title, ties })),
  };
  writeFileSync(
    new URL("../public/scopri.json", import.meta.url),
    `${JSON.stringify(list, null, 2)}\n`,
  );
  appendFileSync(history, songs.map((s) => `${keyOf(s.artist, s.title)}\n`).join(""));
  console.log(`30 songs for the week of ${monday}`);
} else throw new Error("artists or write?");
