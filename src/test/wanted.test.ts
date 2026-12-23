import { describe, expect, it } from "vitest";

import type { Suggestion } from "@/lib/discover";
import type { Track } from "@/lib/music";
import {
  addWanted,
  asLines,
  lookUpWanted,
  ownedCheck,
  putLookedUp,
  readLine,
  readListFile,
  readPage,
  sourceOf,
  toLookUp,
} from "@/lib/wanted";

const track = (artist: string, title: string) => ({ artist, title }) as Track;
const song = (artist: string, title: string) => ({ artist, title, album: "" });

describe("Da avere", () => {
  it("riconosce i brani che ci sono già", () => {
    const owned = ownedCheck([
      track("Stephen Sanchez", "Until I Found You (feat. Em Beihold)"),
      track("The Beatles", "Oh! Darling - 2009 Remaster"),
      track("Кино", "Группа крови"),
    ]);
    expect(owned(song("Stephen Sanchez & Em Beihold", "Until I Found You"))).toBe(true);
    expect(owned(song("Oh! Darling", "The Beatles"))).toBe(true);
    expect(owned(song("The Beatles", "Oh! Darling (Remix)"))).toBe(false);
    expect(owned(song("Beatles Tribute", "Yesterday"))).toBe(false);
    expect(owned(song("Кино", "Группа крови"))).toBe(true);
    expect(owned(song("Кино", "Звезда"))).toBe(false);
    expect(owned(song("", "Oh! Darling"))).toBe(false);
  });

  it("legge le righe e le frasi di Shazam", () => {
    expect(readLine("1. Nina Simone - Sinnerman")).toMatchObject(song("Nina Simone", "Sinnerman"));
    expect(readLine("99 Luftballons – Nena")).toMatchObject(song("99 Luftballons", "Nena"));
    expect(
      readLine("Ho usato Shazam per scoprire Valerie di Amy Winehouse. https://shz.am/t1"),
    ).toMatchObject(song("Amy Winehouse", "Valerie"));
    expect(readLine("I used Shazam to discover Ven Ven by Lotus Beatz.")).toMatchObject(
      song("Lotus Beatz", "Ven Ven"),
    );
    expect(readLine("https://open.spotify.com/track/abc")).toBeNull();
    expect(readLine("   ")).toBeNull();
  });

  it("legge gli elenchi di Shazam e di Spotify", async () => {
    const shazam =
      'Shazam Library\nIndex,TagTime,Title,Artist,URL,TrackKey\n1,2024-06-13,"Me, Myself & I",Beyoncé,https://x,1\n';
    expect(await readListFile(new File([shazam], "shazamlibrary.csv"))).toEqual([
      song("Beyoncé", "Me, Myself & I"),
    ]);
    const library = { tracks: [{ artist: "Nena", album: "Nena", track: "99 Luftballons" }] };
    const lists = {
      playlists: [
        { name: "A", items: [{ track: { trackName: "Creep", artistName: "Radiohead" } }] },
      ],
    };
    const history = [{ trackName: "X", artistName: "Y", msPlayed: 3 }];
    const read = (value: unknown, name: string) =>
      readListFile(new File([JSON.stringify(value)], name));
    expect(await read(library, "YourLibrary.json")).toMatchObject(
      [song("Nena", "99 Luftballons")].map(({ artist, title }) => ({ artist, title })),
    );
    expect(await read(lists, "Playlist1.json")).toMatchObject([song("Radiohead", "Creep")]);
    expect(await read(history, "StreamingHistory.json")).toEqual([]);
  });

  it("legge la pagina di un brano", () => {
    const spotify =
      '<title>Creep - song and lyrics by Radiohead | Spotify</title><meta property="og:title" content="Creep">';
    expect(readPage(spotify)).toMatchObject(song("Radiohead", "Creep"));
    const described =
      '<title>x</title><meta property="og:title" content="Creep"><meta property="og:description" content="Radiohead · Pablo Honey · Song · 1993">';
    expect(readPage(described)).toMatchObject(song("Radiohead", "Creep"));
    const shazam = "<title>Ven Ven - Lotus Beatz: Song Lyrics, Music Videos & Concerts</title>";
    expect(readPage(shazam)).toMatchObject(song("Lotus Beatz", "Ven Ven"));
    expect(readPage("")).toBeNull();
  });

  it("aggiunge solo i brani nuovi e poi li completa", async () => {
    const owned = ownedCheck([track("Nena", "99 Luftballons")]);
    const first = addWanted(
      [],
      [song("Nena", "99 Luftballons"), song("Creep", "Radiohead"), song("Creep", "Radiohead")],
      owned,
      "list",
    );
    expect(first).toMatchObject({ added: 1, owned: 1, known: 1 });
    const waiting = toLookUp(first.saved);
    expect(waiting).toHaveLength(1);
    const catalogue = {
      data: [
        { id: 1, title: "Creep (Karaoke)", artist: { name: "Radiohead" } },
        {
          id: 7,
          title: "Creep",
          duration: 238,
          artist: { name: "Radiohead" },
          album: { title: "Pablo Honey", cover_medium: "https://c/1" },
        },
      ],
    };
    const done = await lookUpWanted(waiting[0] as Suggestion, async () => catalogue);
    expect(done).toMatchObject({ id: 7, title: "Creep", artist: "Radiohead", looked: true });
    const list = putLookedUp(first.saved, new Map([[waiting[0]?.id ?? 0, done]]));
    expect(toLookUp(list)).toEqual([]);
    // The same song in other words is recognised once the catalogue answers.
    const again = addWanted(list, [song("", "Radiohead Creep")], owned, "list");
    const other = again.saved[0] as Suggestion;
    const same = await lookUpWanted(other, async () => catalogue);
    expect(putLookedUp(again.saved, new Map([[other.id, same]]))).toHaveLength(1);
  });

  it("non scambia un brano per un altro", async () => {
    const [u2] = addWanted([], [song("U2", "One Tree Hill")], () => false, "list").saved;
    const answer = { data: [{ id: 3, title: "One", artist: { name: "U2" }, album: {} }] };
    expect(await lookUpWanted(u2 as Suggestion, async () => answer)).toMatchObject({
      title: "One Tree Hill",
      looked: true,
    });
    expect(sourceOf("https://open.spotify.com/x")).toBe("spotify");
  });

  it("scrive l'elenco come lo rilegge", () => {
    const songs = [song("Nina Simone", "Sinnerman"), song("Talk Talk", "It's My Life")];
    const text = asLines([...songs, song("", "Solo\ntitolo")]);
    expect(text).toBe("Nina Simone - Sinnerman\nTalk Talk - It's My Life\nSolo titolo");
    expect(text.split("\n").slice(0, 2).map(readLine)).toEqual(songs);
  });
});
