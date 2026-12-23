import { describe, expect, it } from "vitest";

import { readHeard, readings, recognise } from "@/lib/heard";

const card = (title: string, text: string, big = "") => ({ title, text, big, sub: "", ticker: "" });
const catalogue = async () => ({
  data: [{ id: 7, title: "Creep", artist: { name: "Radiohead" }, album: { title: "Pablo Honey" } }],
});

describe("notifiche di Shazam", () => {
  it("riconosce il brano in qualunque modo sia scritto", async () => {
    for (const shown of [
      card("Creep", "Radiohead"),
      card("Radiohead", "Creep"),
      card("Shazam", "Creep di Radiohead"),
      card("Shazam", "In riproduzione: Creep di Radiohead"),
      card("Now playing", "Creep by Radiohead"),
      card("Creep · Radiohead", "Tieni premuto per il testo"),
      card("", "", "Creep\nRadiohead"),
    ]) {
      expect(await recognise(shown, catalogue), JSON.stringify(shown)).toMatchObject({
        title: "Creep",
        artist: "Radiohead",
      });
    }
  });

  it("riconosce la notifica vista sul telefono", async () => {
    const song = { title: "Christmas Time (Don't Let the Bells End)", artist: "The Darkness" };
    const found = await recognise(card(song.title, song.artist), async () => ({
      data: [{ id: 9, title: song.title, artist: { name: song.artist }, album: { title: "x" } }],
    }));
    expect(found).toMatchObject(song);
  });

  it("si fida del titolo quando il catalogo ha il brano sotto un altro nome", async () => {
    const asked = async (path: string) => ({
      data: path.startsWith("search/artist")
        ? [{ id: 1, name: "Amy Winehouse" }]
        : [{ id: 2, title: "Valerie (feat. Amy Winehouse)", artist: { name: "Mark Ronson" } }],
    });
    expect(await recognise(card("Valerie", "Mark Nessuno & Amy Winehouse"), asked)).toMatchObject({
      title: "Valerie",
    });
  });

  it("lascia stare gli avvisi senza brano", async () => {
    expect(readings(card("Shazam", "Tocca per scoprire cosa suona"))).toEqual([]);
    expect(readings(card("Auto Shazam è attivo", "Tocca per disattivare"))).toEqual([]);
    expect(await recognise(card("Novità", "Scopri le classifiche"), catalogue)).toBeNull();
  });

  it("senza catalogo aspetta", async () => {
    const away = () => Promise.reject(new Error("offline"));
    await expect(recognise(card("Creep", "Radiohead"), away)).rejects.toThrow();
  });

  it("legge quello che scrive l'app", () => {
    expect(readHeard('[{"title":" Creep ","text":"Radiohead","at":1}]')).toEqual([
      card("Creep", "Radiohead"),
    ]);
    expect(readHeard("rotto")).toEqual([]);
  });
});
