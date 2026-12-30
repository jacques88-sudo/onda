import { describe, expect, it } from "vitest";

import { likelyOnPhone, MacError, onPhone, placeOf, readSongs, wholeAddress } from "@/lib/mac";
import { shelfOf, type Track } from "@/lib/music";

const answer = (song: object[]) => ({
  "subsonic-response": { status: "ok", searchResult3: { song } },
});
const one = {
  id: "a1",
  title: "Azzurro",
  artist: "Paolo Conte",
  album: "Azzurro",
  duration: 200,
  size: 5000,
  path: "/Volumes/DISCO/Music/Italiani/P/Paolo Conte/Azzurro/01 Azzurro.mp3",
};
const track = (more: Partial<Track>) =>
  ({ title: "x", artist: "y", album: "z", duration_seconds: 1, size_bytes: 1, ...more }) as Track;

describe("i brani sul Mac", () => {
  it("vanno nelle stesse cartelle che hanno sul Mac", () => {
    expect(placeOf(one.path)).toBe("Italiani/P/Paolo Conte/Azzurro/01 Azzurro.mp3");
    expect(placeOf("Paolo Conte/Azzurro/01 - Azzurro.mp3")).toBe(
      "Paolo Conte/Azzurro/01 - Azzurro.mp3",
    );
    expect(placeOf("/V/Music/A/Music/x.mp3")).toBe("A/Music/x.mp3");
  });
  it("non escono mai da quelle cartelle", () => {
    expect(placeOf("/V/Music/../../x: y?.mp3")).toBe("x_ y_.mp3");
  });
  it("scrive gli accenti in un modo solo", () => {
    expect(placeOf("Perche\u0301.mp3")).toBe("Perch\u00e9.mp3");
  });
  it("riconosce un no da un'assenza", () => {
    const why = (said: unknown) => {
      try {
        readSongs(said);
      } catch (error) {
        return (error as MacError).why;
      }
      return "";
    };
    expect(why({ "subsonic-response": { status: "failed" } })).toBe("refused");
    expect(why("<html>")).toBe("away");
    expect(readSongs({ "subsonic-response": { status: "ok", searchResult3: {} } })).toEqual([]);
  });
  it("sa quali ci sono già, anche spostati o presi dal Mac", () => {
    const [song] = readSongs(answer([one]));
    if (!song) throw new Error("no song");
    expect(onPhone([])(song)).toBe(false);
    expect(onPhone([track({ path: placeOf(one.path) })])(song)).toBe(true);
    expect(onPhone([track({ path: `Onda/${placeOf(one.path)}` })])(song)).toBe(true);
    expect(onPhone([track({ size_bytes: 5000, duration_seconds: 200 })])(song)).toBe(false);
    expect(onPhone([track({ ...one, path: "altrove.mp3", duration_seconds: 201 })])(song)).toBe(
      true,
    );
    expect(onPhone([track({ ...one, path: "altrove.mp3", duration_seconds: 260 })])(song)).toBe(
      false,
    );
  });
  it("avvisa se un brano sembra già sul telefono, scritto in un altro modo", () => {
    const [song] = readSongs(answer([one]));
    if (!song) throw new Error("no song");
    const untidy = { title: "Paolo Conte - Azzurro (Official Video)", artist: "", album: "" };
    expect(onPhone([track({ ...untidy, duration_seconds: 200.4 })])(song)).toBe(false);
    expect(likelyOnPhone([track({ ...untidy, duration_seconds: 200.4 })])(song)).toBe(untidy.title);
    expect(likelyOnPhone([track({ ...untidy, duration_seconds: 230 })])(song)).toBe("");
    expect(likelyOnPhone([track({ title: "Azzurro", duration_seconds: 200 })])(song)).toBe("");
  });
  it("restano tra gli italiani o gli stranieri", () => {
    expect(shelfOf(track({ path: "Onda/Italiani/P/x.mp3" }))).toBe("Italiani");
    expect(shelfOf(track({ path: "Stranieri/P/x.mp3" }))).toBe("Stranieri");
  });
  it("completa l'indirizzo", () => {
    expect(wholeAddress("mac.example.ts.net")).toBe("http://mac.example.ts.net:4533");
    expect(wholeAddress("mac.example.ts.net:80/")).toBe("http://mac.example.ts.net:80");
    expect(wholeAddress("https://mac.example/")).toBe("https://mac.example");
  });
});
