import { describe, expect, it } from "vitest";
import { genresOf, listGenres, matchesGenre, parseGenreInput, UNKNOWN_GENRE, type Track } from "@/lib/music";

const track = (genres?: string[]): Track => ({
  id: "test", title: "Brano", artist: "Artista", album: "Album",
  duration_seconds: 60, track_no: null, year: null, cover_id: null,
  cover_checked: true, mime_type: "audio/mpeg", size_bytes: 100,
  liked: false, created_at: 0, ...(genres !== undefined ? { genres } : {}),
});

describe("Scelta del genere musicale", () => {
  it("permette di assegnare più generi manuali e ritrovarli nel filtro", () => {
    const edited = track(parseGenreInput(" Rock ; Pop/Rock; rock; ; R&B "));
    expect(edited.genres).toEqual(["Rock", "Pop/Rock", "R&B"]);
    expect(listGenres([edited])).toEqual(["Pop/Rock", "R&B", "Rock"]);
    expect(matchesGenre(edited, "Pop/Rock")).toBe(true);
    expect(matchesGenre(edited, "Jazz")).toBe(false);
  });
  it("permette di togliere il genere manualmente", () => {
    const edited = track(parseGenreInput(" ; "));
    expect(edited.genres).toEqual([]);
    expect(matchesGenre(edited, UNKNOWN_GENRE)).toBe(true);
    expect(matchesGenre(edited, "Rock")).toBe(false);
  });
  it("mostra tutti i brani quando non si sceglie un genere", () => {
    expect(matchesGenre(track(["Rock"]), "")).toBe(true);
    expect(matchesGenre(track(), "")).toBe(true);
  });
  it("filtra ogni genere del brano senza distinguere maiuscole e minuscole", () => {
    expect(matchesGenre(track([" Rock ", "Pop"]), "rock")).toBe(true);
    expect(matchesGenre(track(["Rock", "Pop"]), "Pop")).toBe(true);
    expect(matchesGenre(track(["Rock"]), "Jazz")).toBe(false);
  });
  it("permette di ritrovare anche i file senza genere", () => {
    expect(genresOf(track())).toEqual([UNKNOWN_GENRE]);
    expect(genresOf(track([" "]))).toEqual([UNKNOWN_GENRE]);
    expect(matchesGenre(track(), UNKNOWN_GENRE)).toBe(true);
    expect(matchesGenre(track(["Jazz"]), UNKNOWN_GENRE)).toBe(false);
  });
  it("propone i generi presenti nella libreria senza duplicati", () => {
    expect(listGenres([track(["Rock", "Jazz"]), track(["rock"]), track(["Pop"])]))
      .toEqual(["Jazz", "Pop", "Rock"]);
  });
});
