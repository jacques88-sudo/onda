/**
 * Two devices with the same account, in a real browser: the built app, an invented library and an
 * invented server that answers as Supabase does. Nothing leaves the computer.
 *
 *     npm run build && npm run test:account
 */
import assert from "node:assert/strict";
import { existsSync, mkdirSync } from "node:fs";
import { chromium } from "playwright-core";
import { preview } from "vite";

import { fill, library } from "./library.mjs";

const shots = process.env.SHOTS;
if (shots) mkdirSync(shots, { recursive: true });

const server = await preview({ preview: { port: 0, host: "127.0.0.1" }, logLevel: "error" });
const { port } = server.httpServer.address();
const base = `http://127.0.0.1:${port}${server.config.base}`;
const local = "/opt/pw-browsers/chromium";
const browser = await chromium.launch(
  existsSync(local) ? { executablePath: local } : { channel: "chrome" },
);

/* ---------- the invented server ---------- */

let unreachable = false;
const rows = new Map();
const users = new Map();
const b64 = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
function session(email) {
  const user = { id: `id-${email}`, aud: "authenticated", role: "authenticated", email };
  const expires_at = Math.floor(Date.now() / 1000) + 3600;
  const access_token = `${b64({ alg: "HS256" })}.${b64({ sub: user.id, exp: expires_at })}.${b64("x")}`;
  return {
    access_token,
    refresh_token: "again",
    token_type: "bearer",
    expires_in: 3600,
    expires_at,
    user,
  };
}
const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "*",
  "access-control-allow-methods": "*",
  "access-control-expose-headers": "*",
};

async function answer(route) {
  // The browser does not cut the answers invented here by itself.
  if (unreachable) return route.abort("internetdisconnected");
  const request = route.request();
  const url = new URL(request.url());
  const reply = (status, body) =>
    route.fulfill({
      status,
      headers: { ...CORS, "content-type": "application/json" },
      body: body === undefined ? "" : JSON.stringify(body),
    });
  if (request.method() === "OPTIONS") return reply(204);
  if (url.pathname === "/auth/v1/signup") {
    const { email, password } = request.postDataJSON();
    if (email !== "io@esempio.it")
      return reply(500, {
        code: 500,
        error_code: "unexpected_failure",
        msg: "Database error saving new user",
      });
    users.set(email, password);
    // The message to confirm has yet to be opened: no session.
    return reply(200, session(email).user);
  }
  if (url.pathname === "/auth/v1/token") {
    const { email, password } = request.postDataJSON();
    if (users.get(email) !== password)
      return reply(400, { code: 400, error_code: "invalid_credentials", msg: "Invalid" });
    return reply(200, session(email));
  }
  if (url.pathname === "/auth/v1/logout") return reply(204);
  if (url.pathname === "/rest/v1/shared_parts") {
    const token = request.headers()["authorization"].split(".")[1];
    const { sub } = JSON.parse(Buffer.from(token, "base64url").toString());
    const mine = rows.get(sub) ?? new Map();
    rows.set(sub, mine);
    const ask = url.searchParams;
    if (request.method() === "GET") {
      const only = ask.get("part")?.match(/[a-z]+(?=[,)])/g);
      const names = ask
        .get("select")
        .split(",")
        .map((n) => n.trim());
      return reply(
        200,
        [...mine.values()]
          .filter((r) => !only || only.includes(r.part))
          .map((r) => Object.fromEntries(names.map((n) => [n, r[n]]))),
      );
    }
    const row = request.postDataJSON();
    if (request.method() === "POST") {
      if (mine.has(row.part)) return reply(409, { code: "23505", message: "duplicate" });
      mine.set(row.part, row);
      return reply(201);
    }
    const old = mine.get(ask.get("part").slice(3));
    if (!old || `eq.${old.version}` !== ask.get("version")) return reply(200, []);
    mine.set(row.part, row);
    return reply(200, [{ version: row.version }]);
  }
  return route.abort();
}

/* ---------- the two devices ---------- */

async function device(edit) {
  const context = await browser.newContext({
    viewport: { width: 400, height: 850 },
    deviceScaleFactor: 2,
    colorScheme: "dark",
    locale: "it-IT",
    reducedMotion: "reduce",
    serviceWorkers: "block",
  });
  await context.route("**/*", (route) =>
    route.request().url().startsWith(base) ? route.continue() : answer(route),
  );
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  page.on("pageerror", (error) => assert.fail(error));
  await page.goto(base);
  await page.getByText("Bentornato").waitFor();
  await page.evaluate(fill, edit(library(Date.now())));
  await page.goto(`${base}settings`);
  return page;
}
/** The same songs, with the ids and the order of another device, and nothing chosen by hand. */
const other = (lib) => ({
  tracks: lib.tracks.map((t) => ({ ...t, id: `m-${t.id}`, liked: false })).reverse(),
  playlists: [],
  plays: [],
  history: [],
  discover: { ...lib.discover, saved: [] },
});

const updated = (page) => page.getByText(/Aggiornato alle/).waitFor();
async function update(page) {
  await page.goto(`${base}settings`);
  await updated(page);
  await page.getByRole("button", { name: "Aggiorna adesso" }).click();
  await page.getByRole("button", { name: "Aggiorna adesso", disabled: false }).waitFor();
  await updated(page);
}
async function enter(page, button, email = "io@esempio.it") {
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill("una-password");
  await page.getByRole("button", { name: button }).click();
}
const read = (page, store) =>
  page.evaluate(
    (name) =>
      new Promise((resolve) => {
        const ask = indexedDB.open("onda");
        ask.onsuccess = () => {
          const all = ask.result.transaction(name).objectStore(name).getAll();
          all.onsuccess = () => resolve(all.result);
        };
      }),
    store,
  );
const total = (plays) => plays.reduce((sum, p) => sum + p.count, 0);

const phone = await device((lib) => lib);
const mac = await device(other);
if (shots)
  await phone
    .getByRole("region", { name: "Il tuo account" })
    .screenshot({ path: `${shots}/account-entra.png` });

await enter(phone, "Crea account", "altri@esempio.it");
await phone.getByText("non è ancora autorizzata").waitFor();
await enter(phone, "Crea account");
await updated(phone);
if (shots)
  await phone
    .getByRole("region", { name: "Il tuo account" })
    .screenshot({ path: `${shots}/account-dentro.png` });
const heard = total(await read(phone, "plays"));

await enter(mac, "Entra");
await updated(mac);
const [here, there] = await Promise.all([read(phone, "tracks"), read(mac, "tracks")]);
const liked = (tracks) => tracks.flatMap((t) => (t.liked ? [t.id.replace("m-", "")] : [])).sort();
assert.deepEqual(liked(there), liked(here));
assert.ok(liked(there).length > 5);
assert.equal(total(await read(mac, "plays")), heard);
await mac.goto(`${base}playlists`);
await mac.getByText("In macchina", { exact: true }).waitFor();
await mac.getByText("Per i viaggi in macchina").waitFor();
await mac.goto(`${base}discover?tab=wanted`);
await mac.getByText("Aurora Bassi Senior").first().waitFor();

// A heart taken off on the computer reaches the phone, without closing the page there.
await mac.goto(`${base}playlists/p1`);
await mac.getByRole("heading", { name: "In macchina" }).waitFor();
await mac.goto(`${base}favorites`);
await mac
  .getByRole("button", { name: /^altre azioni/i })
  .first()
  .click();
await mac.getByRole("menuitem", { name: /togli dai preferiti/i }).click();
await mac.waitForTimeout(6000);
await update(phone);
assert.equal(liked(await read(phone, "tracks")).length, liked(here).length - 1);
assert.equal(total(await read(phone, "plays")), heard);

// The picture chosen on the phone is on the computer too.
await phone.getByTestId("profile-photo").setInputFiles({
  name: "io.png",
  mimeType: "image/png",
  buffer: await phone.screenshot(),
});
await phone.getByRole("button", { name: "Cambia foto" }).waitFor();
await update(phone);
await update(mac);
await mac.getByRole("button", { name: "Cambia foto" }).waitFor();
assert.ok((await mac.locator('img[src^="data:image/jpeg"]').count()) >= 2);
if (shots) await phone.screenshot({ path: `${shots}/account-foto.png` });

// Without a connection everything goes on, and what was done leaves later.
unreachable = true;
await phone.context().setOffline(true);
await phone.getByRole("button", { name: "Aggiorna adesso" }).click();
await phone.getByText("Senza internet").waitFor();
unreachable = false;
await phone.context().setOffline(false);
await updated(phone);

// Leaving takes nothing away.
await phone.getByRole("button", { name: "Esci" }).click();
await phone.getByLabel("Email").waitFor();
assert.equal((await read(phone, "playlists")).length, 3);

await browser.close();
await server.close();
console.log("Tutto a posto: i due dispositivi hanno le stesse cose.");
