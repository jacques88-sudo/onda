import type { Listens, Suggestion } from "@/lib/discover";
import { norm } from "@/lib/lookup";
import type { Track } from "@/lib/music";

/** What the library says of its artists, by normalised name. */
export interface Known {
  artists: Map<string, { name: string; count: number }>;
  /** Songs of the library with a guest. */
  guests: { guest: string; artist: string; title: string }[];
}

const GUEST = /[([\s](?:feat|ft)\.?\s+([^)\]]+)/i;

export function knownArtists(tracks: readonly Track[]): Known {
  const known: Known = { artists: new Map(), guests: [] };
  for (const { artist, title } of tracks) {
    const key = norm(artist);
    if (!key) continue;
    const entry = known.artists.get(key) ?? { name: artist.trim(), count: 0 };
    entry.count++;
    known.artists.set(key, entry);
    const guest = GUEST.exec(title);
    if (guest)
      known.guests.push({
        guest: ` ${norm(guest[1]!)} `,
        artist: artist.trim(),
        title: title.slice(0, guest.index).trim(),
      });
  }
  return known;
}

/** Why a song is in "Scopri", said of artists that are in the library and of nobody else. */
export function whyHere(song: Suggestion, known: Known, listens: Listens): string {
  const key = norm(song.artist);
  const own = known.artists.get(key);
  if (own)
    return own.count === 1
      ? `Hai già un brano di ${own.name}`
      : `Hai già ${own.count} brani di ${own.name}`;

  const guest = key && known.guests.find((g) => g.guest.includes(` ${key} `));
  if (guest) return `È con ${guest.artist} in “${guest.title}”, che hai già`;

  const have = (artist: string) => known.artists.get(norm(artist));
  const ties = (song.ties ?? []).filter((tie) => have(tie.artist));
  const told = ties.find((tie) => tie.text);
  if (told) return told.text!;

  const close = ties.length > 0 ? ties.map((tie) => tie.artist) : [song.because];
  const names = close.flatMap((artist) => have(artist)?.name ?? []).slice(0, 2);
  if (names.length === 2) return `Somiglia a ${names[0]} e ${names[1]}, che hai già`;
  const only = names[0];
  if (!only) return "Di un artista nuovo per te";
  const count = have(only)!.count;
  if (listens.has(norm(only))) return `Somiglia a ${only}, che ascolti in questo periodo`;
  return `Somiglia a ${only}, di cui hai ${count === 1 ? "un brano" : `${count} brani`}`;
}
