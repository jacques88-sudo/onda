// Prova con le risposte vere di internet. Solo nel ramo di prova.
import { mkdirSync, writeFileSync, existsSync } from "node:fs";
import { chromium } from "playwright-core";
import { preview } from "vite";
import { fill, library } from "./library.mjs";
const out = process.env.SHOTS ?? "out";
mkdirSync(out, { recursive: true });
const lines = [];
const log = (...a) => { console.log(...a); lines.push(a.join(" ")); writeFileSync(`${out}/esito.txt`, lines.join("\n")); };
const server = await preview({ preview: { port: 0, host: "127.0.0.1" }, logLevel: "error" });
const base = `http://127.0.0.1:${server.httpServer.address().port}${server.config.base}`;
const local = "/opt/pw-browsers/chromium";
const browser = await chromium.launch(existsSync(local) ? { executablePath: local } : { channel: "chrome" });
const context = await browser.newContext({ viewport: { width: 412, height: 890 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, colorScheme: "dark", locale: "it-IT", serviceWorkers: "block" });
const page = await context.newPage();
page.setDefaultTimeout(30000);
page.on("pageerror", (e) => log("ERRORE", e.message));
page.on("console", (m) => m.type() === "error" && log("console", m.text().slice(0, 200)));
await page.goto(base);
await page.getByText("Bentornato").waitFor();
const lib = library(Date.now());
lib.tracks[0] = { ...lib.tracks[0], title: "Prova A", artist: "Meg", album: "Psychodelice", cover_id: "c1" };
lib.tracks[1] = { ...lib.tracks[1], title: "Prova B", artist: "Meg", album: "Psychodelice", cover_id: "c1", genres: ["Pop"] };
await page.evaluate(fill, lib);
await page.evaluate(async () => {
  const db = await new Promise((r) => { const a = indexedDB.open("onda"); a.onsuccess = () => r(a.result); });
  const tx = db.transaction("artists", "readwrite");
  tx.objectStore("artists").put({ key: "meg", name: "Meg", image_id: "c2", bio: "", url: null, fans: 23, fetched_at: 1 });
  await new Promise((r) => (tx.oncomplete = r)); db.close();
});
const read = (store, key) => page.evaluate(async ([store, key]) => {
  const db = await new Promise((r) => { const a = indexedDB.open("onda"); a.onsuccess = () => r(a.result); });
  const v = await new Promise((r) => { const a = db.transaction(store).objectStore(store).get(key); a.onsuccess = () => r(a.result); });
  db.close(); return v instanceof Blob ? `immagine ${v.size}` : v;
}, [store, key]);
const step = async (name, work) => { try { await work(); } catch (e) { log("NON RIUSCITO", name, e.message.split("\n")[0]); } await page.screenshot({ path: `${out}/${name}.png` }); };
const ask = (path) => page.evaluate((path) => new Promise((done) => { window.cb1 = done; const s = document.createElement("script"); s.src = `https://api.deezer.com/${path}${path.includes("?") ? "&" : "?"}output=jsonp&callback=cb1`; document.head.append(s); }), path);
await step("0-dati", async () => {
  const q = await ask(`search/album?q=${encodeURIComponent('artist:"Meg" album:"Psychodelice"')}`);
  log("dischi:", JSON.stringify((q.data ?? []).map((r) => [r.title, r.artist?.name, r.artist?.id])));
  const al = await ask("artist/71255/albums?limit=60");
  log("71255:", (al.data ?? []).map((r) => `${r.title} ${r.release_date}`).join(" | "));
});
await step("1-artista", async () => {
  await page.goto(`${base}artists/Meg`);
  await page.waitForFunction(() => !/ 23 fan|^23 fan/m.test(document.body.innerText) && /fan su Deezer/.test(document.body.innerText));
  await page.waitForTimeout(2500);
  log("da solo:", JSON.stringify(await read("artists", "meg")).slice(0, 400));
});
await step("2-scelta", async () => {
  await page.getByRole("button", { name: /cambia foto/i }).click();
  await page.getByRole("list", { name: "Artisti" }).waitFor();
  await page.waitForTimeout(5000);
  log("artisti:", (await page.getByRole("list", { name: "Artisti" }).innerText()).replace(/\n/g, " | "));
  log("foto:", (await page.getByRole("list", { name: "Foto" }).innerText()).replace(/\n/g, " | "));
});
await step("3-foto", async () => {
  await page.getByRole("list", { name: "Foto" }).scrollIntoViewIfNeeded();
  await page.getByText("Cambia solo la foto").scrollIntoViewIfNeeded();
  await page.waitForTimeout(3000);
});
await step("4-artista-scelto", async () => {
  await page.getByRole("list", { name: "Artisti" }).locator("button[aria-pressed=false]").first().click();
  await page.getByText("Artista corretto").waitFor();
  await page.waitForTimeout(1000);
  const a = await read("artists", "meg");
  log("scelto:", JSON.stringify(a).slice(0, 300), a.image_id && (await read("covers", a.image_id)));
});
await step("5-foto-wikipedia", async () => {
  await page.getByRole("button", { name: /cambia foto/i }).click();
  const w = page.getByRole("list", { name: "Foto" }).getByRole("button", { name: /Wikipedia/ });
  if (!(await w.count())) { await w.first().waitFor({ timeout: 8000 }).catch(() => 0); }
  if (!(await w.count())) return log("nessuna foto su Wikipedia");
  await w.first().click();
  await page.getByText("Foto cambiata").waitFor();
  await page.waitForTimeout(800);
  log("foto wikipedia salvata");
});
await step("6-copertine", async () => {
  await page.goto(`${base}albums/${encodeURIComponent("Psychodelice|meg")}`);
  await page.getByRole("button", { name: /cambia copertina/i }).click();
  await page.getByRole("list", { name: "Copertine" }).getByText(/Deezer|Apple/).first().waitFor();
  await page.waitForTimeout(6000);
  log("copertine:", (await page.getByRole("list", { name: "Copertine" }).innerText()).replace(/\n/g, " | "));
});
for (const from of ["Deezer", "Apple"]) await step(`7-copertina-${from}`, async () => {
  if (!(await page.getByRole("dialog").count())) await page.getByRole("button", { name: /cambia copertina/i }).click();
  await page.getByRole("dialog").getByRole("button", { name: new RegExp(from) }).first().click();
  await page.waitForTimeout(500);
  await page.getByRole("dialog").waitFor({ state: "detached" });
  await page.waitForTimeout(1000);
  const t = await read("tracks", "t0"), u = await read("tracks", "t1");
  log(from, t.cover_id?.slice(0, 8), t.cover_id === u.cover_id, await read("covers", t.cover_id), JSON.stringify(t.edited));
});
await step("8-un-brano", async () => {
  await page.getByRole("button", { name: /^altre azioni/i }).first().click();
  await page.getByRole("menuitem", { name: /cambia copertina/i }).click();
  await page.getByRole("checkbox").click();
  await page.waitForTimeout(3000);
});
await step("9-nessuna", async () => {
  await page.getByRole("button", { name: "Nessuna copertina" }).click();
  await page.getByText("Copertina tolta").waitFor();
  log("tolta:", (await read("tracks", "t0")).cover_id, (await read("tracks", "t1")).cover_id?.slice(0, 8));
});
log("fine");
await browser.close(); process.exit(0);
