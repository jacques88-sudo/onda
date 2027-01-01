/**
 * Opens every page of the built app in a real browser, as wide as a phone, and says where
 * something breaks: script errors, missing files, pages wider than the screen, text too faint
 * to read, buttons without a name or too small for a finger.
 *
 *     npm run build && npm run test:pages            every page
 *     npm run test:pages -- playlist                 only those with "playlist" in the name
 *     SHOTS=folder npm run test:pages                also saves a picture of each one
 *
 * Uses the Chrome of this computer. Nothing leaves the computer: every other address is refused, as with no network.
 */
import { existsSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { chromium } from "playwright-core";
import { preview } from "vite";

import { fill, library } from "./library.mjs";

const axe = createRequire(import.meta.url).resolve("axe-core/axe.min.js");
const only = process.argv[2] ?? "";
const shots = process.env.SHOTS;
if (shots) mkdirSync(shots, { recursive: true });

const album = encodeURIComponent("Notte 1971|banda del molo");
const PAGES = [
  ["home", "/"],
  ["scaffale", "/albums"],
  ["scaffale-disco", `/albums?disc=${album}`],
  ["scaffale-scritta", `/albums?disc=${album}`, tap(/^scritta sul dorso/i)],
  ["scaffale-filtro", "/albums?genre=Rock"],
  ["scaffale-filtro-disco", "/albums?genre=Rock", (page) => page.locator(".spine").first().click()],
  ["scaffale-parola", "/albums?q=luna"],
  [
    "scaffale-parola-brano",
    "/albums?q=luna",
    (page) => page.locator("#scaffale-tracks .spine").first().click(),
  ],
  ["scaffale-generi", "/albums?browse=genre"],
  ["scaffale-genere", "/albums?browse=genre", (page) => page.locator(".spine").first().click()],
  ["scaffale-tutti", "/albums?genre=Rock&folder=albums"],
  // The choices are remembered: the whole library is put back, then the covers stay in front.
  ["scaffale-italiani", "/albums", tap(/^italiani/i)],
  ["scaffale-italiani-niente", "/albums?q=zzz"],
  ["scaffale-tutto", "/albums", tap(/^italiani/i)],
  ["scaffale-copertine", "/albums?browse=menu", tap(/^copertine/i)],
  ["scaffale-filtro-copertine", "/albums?genre=Rock"],
  ["scaffale-ricerca", "/albums?q=luna"],
  ["scaffale-generi-copertine", "/albums?browse=genre"],
  ["album", `/albums/${album}`],
  [
    "album-modifica",
    `/albums/${album}`,
    tap(/^altre azioni per/i),
    (page) => page.getByRole("menuitem", { name: /modifica informazioni/i }).click(),
  ],
  ["artisti", "/artists"],
  ["artista", "/artists/Farfalle"],
  ["album-copertina", `/albums/${album}`, tap(/^cambia copertina/i)],
  ["artista-foto", "/artists/Farfalle", tap(/^cambia foto/i)],
  ["brani", "/local"],
  ["preferiti", "/favorites"],
  ["scopri", "/discover"],
  ["playlist", "/playlists"],
  ["playlist-una", "/playlists/p1"],
  ["playlist-vuota", "/playlists/p3"],
  ["playlist-recenti", "/playlists/auto/recent"],
  ["statistiche", "/stats"],
  ["orologio", "/clock"],
  ["pulizia", "/cleanup"],
  ["impostazioni", "/settings"],
  ["inesistente", "/non-esiste"],
  ["lettore", "/local", openPlayer],
  ["lettore-coda", "/local", openPlayer, tap(/mostra la coda/i)],
  ["lettore-testo", "/local", openPlayer, tap(/^testo/i)],
  ["lettore-suono", "/local", openPlayer, tap(/^suono/i)],
  ["lettore-timer", "/local", openPlayer, tap(/^timer/i)],
  ["menu-brano", "/local", tap(/^altre azioni/i)],
  [
    "brano-copertina",
    "/local",
    tap(/^altre azioni/i),
    (page) => page.getByRole("menuitem", { name: /cambia copertina/i }).click(),
    (page) => page.waitForTimeout(500),
  ],
  ["filtri", "/albums", tap(/^filtri/i)],
  ["novita", "/discover", (page) => page.getByText("Novità", { exact: true }).click()],
  ["artisti-cuore", "/discover?tab=news", tap(/^scegli gli artisti/i)],
  ["da-avere", "/discover?tab=wanted"],
  ["dal-mac", "/discover?tab=mac"],
  ["su-spotify", "/discover", tap(/^playlist su spotify/i)],
  ["ascolta-tutti", "/discover", tap(/^ascolta tutti/i)],
  [
    "chiave-youtube",
    "/discover",
    tap(/^ascolta tutti/i),
    tap(/vuoi i brani interi/i),
    (page) => page.getByLabel("La tua chiave").waitFor(),
  ],
  ["scopri-generi", "/discover", tap(/^generi/i)],
  ["cartella", "/playlists/folder/f1"],
  ["cartella-scelta", "/playlists/folder/f1", tap(/scegli le playlist/i)],
  ["playlist-nuova", "/playlists", tap(/^nuova$/i)],
  ["playlist-regole", "/playlists", tap(/nuova playlist intelligente/i)],
  ["playlist-aggiungi", "/playlists/p1", tap(/aggiungi brani/i)],
];

/** Touches a button and gives what it opens the time to arrive. */
function tap(name) {
  return async (page) => {
    await page.getByRole("button", { name }).first().click();
    await page.waitForTimeout(500);
  };
}

/** Starts a song and opens the player. */
async function openPlayer(page) {
  await page.locator("main li button").filter({ hasText: /\S/ }).first().click();
  await page
    .getByRole("button", { name: /apri il lettore/i })
    .first()
    .click();
  await page.waitForTimeout(700);
}

const server = await preview({ preview: { port: 0, host: "127.0.0.1" }, logLevel: "error" });
const { port } = server.httpServer.address();
const base = `http://127.0.0.1:${port}${server.config.base}`;
const local = "/opt/pw-browsers/chromium";
const browser = await chromium.launch(
  existsSync(local) ? { executablePath: local } : { channel: "chrome" },
);

async function device({ colorScheme, width, full, desk = false, look }) {
  const context = await browser.newContext({
    viewport: { width, height: 780 },
    isMobile: !desk,
    hasTouch: !desk,
    colorScheme,
    locale: "it-IT",
    reducedMotion: "reduce",
    serviceWorkers: "block",
  });
  await context.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.href.startsWith(base)) return route.continue();
    // A song of the catalogue, which takes its time: enough to look at the list being listened to.
    if (url.pathname.startsWith("/track/"))
      return new Promise((done) => setTimeout(done, 5000)).then(() =>
        route.abort().catch(() => undefined),
      );
    return route.abort();
  });
  if (full) {
    const page = await context.newPage();
    await page.goto(base);
    await page.getByText("Bentornato").waitFor();
    await page.evaluate(fill, { ...library(Date.now()), look });
    await page.close();
  }
  return context;
}

/** Runs in the page: what sticks out of the screen and cannot be reached by scrolling. */
function cutOff() {
  // Not innerWidth: a phone makes that one grow together with a page that is too wide.
  const width = document.documentElement.clientWidth;
  const out = [];
  for (const el of document.querySelectorAll("a, button, input, h1, h2, h3, p, img")) {
    const box = el.getBoundingClientRect();
    if (box.width === 0 || box.right <= width + 1 || box.left >= width) continue;
    let up = el.parentElement;
    while (up && !/auto|scroll/.test(getComputedStyle(up).overflowX)) up = up.parentElement;
    // A row that scrolls sideways is meant to go on; the page itself is not.
    if (
      up &&
      up !== document.body &&
      up !== document.documentElement &&
      up.scrollWidth > up.clientWidth
    )
      continue;
    out.push(
      `esce dallo schermo di ${Math.round(box.right - width)} px: ${el.tagName} ${(el.getAttribute("aria-label") ?? el.textContent ?? "").slice(0, 50)}`,
    );
  }
  return out.slice(0, 5);
}

async function look(context, [name, path, ...acts], label) {
  const page = await context.newPage();
  page.setDefaultTimeout(6000);
  const found = new Set();
  page.on("pageerror", (error) => found.add(`errore: ${error.message.split("\n")[0]}`));
  page.on("response", (r) => {
    if (r.url().startsWith(base) && r.status() >= 400) found.add(`manca: ${r.url()}`);
  });
  try {
    await page.goto(base.replace(/\/$/, "") + path);
    await page.locator("h1, h2").first().waitFor({ timeout: 10_000 });
    await page.waitForTimeout(400);
    for (const act of acts) await act(page);
    for (const what of await page.evaluate(cutOff)) found.add(what);
    await page.addScriptTag({ path: axe });
    const { violations } = await page.evaluate(() =>
      globalThis.axe.run(
        // Letters and spines are as narrow as in a shop; search and covers do the same.
        { exclude: [".letter-rail", ".spine"] },
        {
          runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"],
          // Names such as "Riproduci Titolo" do say what is written, in another order.
          rules: {
            "label-content-name-mismatch": { enabled: false },
            // While a menu is open the rest is hidden on purpose, and closing it gives it back.
            "aria-hidden-focus": { enabled: false },
          },
        },
      ),
    );
    for (const rule of violations)
      for (const node of rule.nodes.slice(0, 4))
        found.add(`${rule.id}: ${node.target.join(" ")} | ${node.any[0]?.message ?? rule.help}`);
    if (shots) await page.screenshot({ path: `${shots}/${label}-${name}.png` });
  } catch (error) {
    found.add(`non si apre: ${error.message.split("\n")[0]}`);
  }
  await page.close();
  return [...found].map((what) => `${label} · ${name}\n    ${what}`);
}

const wanted = PAGES.filter(([name]) => name.includes(only));
const runs = [
  { label: "chiaro", colorScheme: "light", width: 360, full: true },
  { label: "scuro", colorScheme: "dark", width: 412, full: true },
  { label: "vuota", colorScheme: "dark", width: 360, full: false },
  // The player has a room of its own on the screen of a computer.
  { label: "computer", colorScheme: "light", width: 1280, full: true, desk: true },
  { label: "computer scuro", colorScheme: "dark", width: 1280, full: true, desk: true },
];
// The other looks change only the colours: a few pages show them all.
for (const [theme, art] of [
  ["mare", "waves"],
  ["bosco", "record"],
  ["velluto", "sunset"],
  ["neon", "bars"],
  ["carbone", "none"],
])
  for (const [name, colorScheme] of [
    ["chiaro", "light"],
    ["scuro", "dark"],
  ])
    runs.push({
      label: `${theme} ${name}`,
      colorScheme,
      width: 360,
      full: true,
      look: { theme, art },
    });
const LOOKS = ["home", "scaffale-filtro", "scopri", "playlist", "impostazioni", "lettore"];
const AT_DESK = ["lettore", "lettore-testo", "lettore-suono", "orologio"];
/** Every page on one device. */
async function visit(run) {
  const context = await device(run);
  const out = [];
  for (const page of wanted) {
    // With no songs there is nothing to play.
    if (page[2] && !run.full) continue;
    if (run.look && !LOOKS.includes(page[0])) continue;
    if (run.desk && !AT_DESK.includes(page[0])) continue;
    out.push(...(await look(context, page, run.label)));
  }
  await context.close();
  return out;
}

// More devices together would slow each other down until a page seems not to answer.
const AT_ONCE = 5;
const problems = [];
await Promise.all(
  Array.from({ length: AT_ONCE }, async () => {
    for (let run = runs.shift(); run; run = runs.shift()) problems.push(...(await visit(run)));
  }),
);

await browser.close();
await server.close();
console.log(
  problems.length ? `${problems.length} problemi:\n\n${problems.join("\n")}` : "Tutto a posto.",
);
process.exit(problems.length ? 1 : 0);
