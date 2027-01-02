// Onda, as published, speaks to the clock that is open on this computer.
import { execFileSync } from "node:child_process";

import { chromium } from "playwright-core";
import { preview } from "vite";

import { fill, library } from "../e2e/library.mjs";

const SITE = "https://jacques88-sudo.github.io";
const root = new URL("..", import.meta.url).pathname;
const server = await preview({ root, preview: { port: 0, host: "127.0.0.1" }, logLevel: "error" });
const here = `http://127.0.0.1:${server.httpServer.address().port}`;
const browser = await chromium.launch({
  headless: false,
  ...(process.platform === "darwin"
    ? { channel: "chrome" }
    : { executablePath: "/opt/pw-browsers/chromium" }),
});
const context = await browser.newContext({
  serviceWorkers: "block",
  viewport: { width: 1300, height: 800 },
  userAgent:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/148.0.0.0 Safari/537.36",
});
if (process.argv[2] !== "deny")
  await context.grantPermissions(["local-network-access"], { origin: SITE });
// The page has its true address, the files are the ones just built.
await context.route(`${SITE}/**`, async (route) => {
  const { pathname } = new URL(route.request().url());
  const answer = await fetch(here + pathname);
  await route.fulfill({
    status: answer.status,
    contentType: answer.headers.get("content-type") ?? "",
    body: Buffer.from(await answer.arrayBuffer()),
  });
});
const out = (name) => new URL(`out/${name}`, import.meta.url).pathname;
const picture = (name) =>
  process.platform === "darwin" && execFileSync("screencapture", ["-x", out(name)]);
const page = await context.newPage();
page.on("console", (line) => line.type() === "error" && console.log("page:", line.text()));
page.on("request", (r) => {
  if (r.url().includes(":47615"))
    console.log(r.method(), r.url(), r.url().endsWith("/news") ? r.postData()?.slice(0, 120) : "");
});
await page.goto(`${SITE}/onda/`);
await page.getByText("Bentornato").waitFor({ timeout: 10_000 });
await page.evaluate(fill, library(Date.now()));
await page.evaluate(
  () =>
    new Promise((done) => {
      const open = indexedDB.open("onda");
      open.onsuccess = () => {
        const change = open.result.transaction("tracks", "readwrite");
        const tracks = change.objectStore("tracks");
        tracks.getAll().onsuccess = ({ target }) => {
          const [a, b] = target.result;
          const { cover_id } = target.result.find((track) => track.cover_id) ?? { cover_id: null };
          tracks.put({
            ...a,
            artist: "Craig David",
            title: "7 Days",
            duration_seconds: 235,
            cover_id,
          });
          tracks.put({ ...b, artist: "Ascanio", title: "Margot", duration_seconds: 150 });
        };
        change.oncomplete = () => {
          open.result.close();
          done();
        };
      };
    }),
);
await page.goto(`${SITE}/onda/clock`);
await page.getByRole("button", { name: "Sulla scrivania" }).click();
await page.getByText(/scrivania è collegato|Non trovo l'orologio/).waitFor({ timeout: 10_000 });
console.log(
  await page.getByRole("status").allInnerTexts(),
  await page.locator("[data-sonner-toast]").innerText(),
);
await page.waitForTimeout(3000);
await page.screenshot({ path: out("8-page.png") });
picture("7-onda.png");

// Then some music: the clock follows it, and goes back when it stops.
await page.getByRole("link", { name: "Chiudi l'orologio" }).click();
await page.getByRole("link", { name: "Tutti i brani" }).click();
await page.locator("main li button").filter({ hasText: /\S/ }).first().click();
await page.waitForTimeout(2500);
picture("9-playing.png");
// The keys of the clock, pressed by the hand that try.sh made, where it left the clock.
if (process.platform === "darwin") {
  const press = (x) => execFileSync("/tmp/hand", [x, 666, x, 666].map(String));
  const sounds = (wanted) =>
    page.waitForFunction(
      (on) => [...document.querySelectorAll("audio")].some((audio) => !audio.paused) === on,
      wanted,
      { timeout: 8000 },
    );
  const title = () => page.evaluate(() => navigator.mediaSession.metadata?.title);
  const hide =
    'tell application "System Events" to set visible of (every process whose name is "Google Chrome" or name is "TextEdit") to false';
  execFileSync("osascript", ["-e", hide]);
  await page.waitForTimeout(1500);
  await sounds(true);
  press(462);
  await sounds(false);
  console.log("OK the clock pauses Onda");
  await page.waitForTimeout(3000);
  picture("10-paused.png");
  press(462);
  await sounds(true);
  console.log("OK and lets it go on");
  const before = await title();
  press(574);
  await page.waitForFunction((old) => navigator.mediaSession.metadata?.title !== old, before, {
    timeout: 8000,
  });
  console.log("OK and goes to the next", before, await title());
  await page.waitForTimeout(3000);
  picture("11-next.png");
  press(518);
  await sounds(false);
  console.log("OK and stops it");
} else await page.getByRole("button", { name: "Pausa" }).first().click();
await page.waitForTimeout(3500);
picture("12-stopped.png");
await browser.close();
await server.close();
process.exit(0);
