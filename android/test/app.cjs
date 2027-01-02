/**
 * Drives the app on an emulated phone, as the listener would. Each part starts from an empty
 * phone: "first" installs and listens, "again" and "offline" open the app a second time,
 * "published" tries the app as it is given out.
 */
const { _android } = require("playwright-core");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");

const [part, music, out] = process.argv.slice(2);
const APP = "io.github.jacques88sudo.onda";
const site = path.resolve("dist");
const run = { maxBuffer: 1 << 26, encoding: "utf8", timeout: 60000 };
const sh = (command) => execFileSync("adb", ["shell", command], run);
const adb = (...args) => execFileSync("adb", args, run);
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const log = (...parts) => console.log(...parts);

setTimeout(
  () => {
    log("STUCK");
    shot(`stuck-${part}`);
    process.exit(1);
  },
  Number(process.env.LIMIT ?? 480) * 1000 - 20000,
);

let failed = 0;
/** What Shazam's "Condividi" sends. */
const SHARE = `-a android.intent.action.SEND -t text/plain --es android.intent.extra.TEXT "'Ho usato Shazam per scoprire Sinnerman di Nina Simone. https://www.shazam.com/track/1'"`;

function check(name, ok, detail = "") {
  if (!ok) failed++;
  log(ok ? "OK  " : "FAIL", name, detail);
}

const TYPES = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webmanifest": "application/manifest+json",
};
/** A computer with two songs that the phone lacks and one it has, as Navidrome tells them. */
const NEW = [
  "Stranieri/N/Nina/Disco: uno/01 Nuova #1 & più.mp3",
  "Italiani/M/Mia/Due/02 Altra.flac",
];
let refusing = false;
let broken = false;
function mac(url, answer) {
  const say = (what) => {
    answer.writeHead(200, { "content-type": "application/json" });
    answer.end(JSON.stringify({ "subsonic-response": { status: "ok", ...what } }));
  };
  const known = url.searchParams.get("u") === "jack" && /^\w{32}$/.test(url.searchParams.get("t"));
  if (!known || refusing) return say({ status: "failed", error: { code: 40 } });
  const files = fs
    .readdirSync(music, { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile())
    .map((f) => path.join(f.parentPath ?? f.path, f.name))
    .sort();
  const songs = [
    ...NEW.map((to, i) => ({ to, from: files[i === 0 ? 0 : 4], title: `Nuova ${i + 1}` })),
    { to: path.relative(music, files[1]), from: files[1], title: "Già qui" },
  ];
  if (url.pathname.endsWith("/search3"))
    return say({
      searchResult3: {
        song: songs.map(({ to, from, title }, i) => ({
          id: `s${i}`,
          title,
          artist: "Nina",
          album: "Uno",
          duration: 500 + i,
          size: fs.statSync(from).size,
          path: `/Volumes/TOSHIBA EXT/Music/${to}`,
          created: "2026-12-29T10:00:00Z",
        })),
      },
    });
  const song = songs[Number(url.searchParams.get("id")?.slice(1))];
  if (!url.pathname.endsWith("/download") || !song) return say({ status: "failed" });
  const bytes = fs.readFileSync(song.from);
  answer.writeHead(200, { "content-type": "audio/mpeg", "content-length": bytes.length });
  if (!broken) return answer.end(bytes);
  // The road is lost half way.
  answer.write(bytes.subarray(0, bytes.length >> 1), () => answer.destroy());
}
const server = http.createServer((request, answer) => {
  if (request.url.startsWith("/rest/")) return mac(new URL(request.url, "http://mac"), answer);
  const url = decodeURIComponent(request.url.split("?")[0]);
  if (url.includes("__onda")) log("LEAK", url);
  let file = path.join(site, url.replace(/^\/onda/, "") || "/");
  if (file.endsWith("/")) file += "index.html";
  const found = fs.existsSync(file) && fs.statSync(file).isFile();
  answer.writeHead(found ? 200 : 404, {
    "content-type": TYPES[path.extname(file)] ?? (found ? "application/octet-stream" : "text/html"),
  });
  answer.end(fs.readFileSync(found ? file : path.join(site, "404.html")));
});

const shot = (name) => {
  // A picture is only to look at: missing one proves nothing about the app.
  try {
    sh(`screencap -p /data/local/tmp/s.png`);
    adb("pull", "/data/local/tmp/s.png", `${out}/${name}.png`);
  } catch (error) {
    log("no picture", name, error.message.slice(0, 200));
  }
};
function screen() {
  for (let i = 0; i < 4; i++) {
    try {
      // When it fails it says so quietly, and the picture of before would be read again.
      sh("rm -f /data/local/tmp/ui.xml; uiautomator dump /data/local/tmp/ui.xml");
      return sh("cat /data/local/tmp/ui.xml");
    } catch {
      // The screen was still moving.
    }
  }
  return "";
}
/** Taps what carries this text or id on the phone's own windows. */
async function tap(pattern, tries = 40) {
  for (let i = 0; i < tries; i++) {
    const nodes = screen().match(/<node [^>]*>/g) ?? [];
    // The simulated phone may be slow by itself: its own warnings are sent away.
    const slow = nodes.find((n) => /isn.t responding/.test(n));
    const own = slow && /Onda/.test(slow);
    const wanted = slow && !own ? /text="Wait"/ : pattern;
    const node = nodes.find((n) => wanted.test(n));
    const box = node?.match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/);
    if (box) {
      const [x1, y1, x2, y2] = box.slice(1).map(Number);
      sh(`input tap ${(x1 + x2) >> 1} ${(y1 + y2) >> 1}`);
      if (wanted !== pattern) {
        log("slow phone", slow);
        continue;
      }
      return true;
    }
    await wait(1000);
  }
  return false;
}

const session = () => {
  const text = sh("dumpsys media_session");
  const at = text.indexOf(`package=${APP}`);
  const part = at < 0 ? "" : text.slice(at, at + 1800);
  return {
    state: part.match(/state=(?:PlaybackState \{state=)?(\w+)/)?.[1] ?? "none",
    about: part.match(/description=(.*)/)?.[1] ?? "",
  };
};
const playing = () => /PLAYING|^3$/.test(session().state);

/** Closed and opened again: no request, and the music is still there. */
async function again(page, tracks) {
  await wait(5000);
  const ui = screen();
  shot(`8-${part}`);
  const count = (await tracks(page)).length;
  const asks = /permission_allow/.test(ui) || (await page.getByText("Tocca qui per").count()) > 0;
  check("opens again without asking", !asks && count === 40, String(count));
  await page.locator('a[href$="/playlists"]:visible').first().click();
  await page
    .locator("main a:visible", { hasText: /^Natale/ })
    .first()
    .click();
  await page
    .getByRole("button", { name: "Riproduci", exact: true })
    .filter({ visible: true })
    .first()
    .click();
  await wait(3000);
  check("plays", playing());
  shot(`9-${part}`);
  sh("cmd media_session dispatch pause");

  // A song arrives from the computer while Onda is open.
  sh("input keyevent 3");
  await wait(30000);
  const from = sh("find /sdcard/Music -name '*.mp3' | head -1").trim();
  // Put where Android does not notice it by itself, as may happen by cable.
  const real = from.replace("/sdcard", "/data/media/0");
  const added = real.replace(/[^/]*$/, "Nuovo.mp3");
  sh(`su 0 cp "${real}" "${added}" && su 0 chown media_rw:media_rw "${added}"`);
  sh(`am start -W -n ${APP}/.MainActivity`);
  let now = 0;
  for (let i = 0; i < 30 && now !== 41; i++) {
    await wait(1000);
    now = (await tracks(page)).length;
  }
  check("notices a new song when seen again", now === 41, `${now} ${from}`);

  // What "Aggiorna" does when a new version of the site comes in the middle of a song.
  sh("cmd media_session dispatch play");
  await wait(5000);
  check("plays before changing version", playing());
  await page.evaluate(() => {
    sessionStorage.setItem("onda-goes-on", "1");
    location.reload();
  });
  await wait(12000);
  check("goes on after changing version", playing());
}

/** Many songs with the screen off, then everything that can stop them on a journey. */
async function long(page, tracks) {
  await page.getByText("Scaffale", { exact: true }).last().waitFor({ timeout: 60000 });
  for (let i = 0; i < 90 && (await tracks(page)).length < 40; i++) await wait(1000);
  await page.evaluate(() => {
    const play = HTMLMediaElement.prototype.play;
    window.decks = new Set();
    HTMLMediaElement.prototype.play = function () {
      window.decks.add(this);
      return play.call(this);
    };
  });
  const diary = () => page.evaluate(() => localStorage.getItem("onda-diary") ?? "[]");
  const until = async (test, seconds) => {
    for (let i = 0; i < seconds; i++) {
      if (await test()) return true;
      await wait(1000);
    }
    return false;
  };
  // Every song, one after the other.
  await page.evaluate(() => {
    history.pushState({}, "", "/onda/playlists/auto/added");
    dispatchEvent(new PopStateEvent("popstate"));
  });
  await page
    .getByRole("button", { name: "Riproduci", exact: true })
    .filter({ visible: true })
    .first()
    .click();
  await wait(4000);
  sh("input keyevent 223");
  const heard = [];
  let silent = 0;
  const end = Date.now() + 150000;
  while (Date.now() < end) {
    const { about } = session();
    if (heard.at(-1) !== about) heard.push(about);
    if (!playing()) silent++;
    await wait(1000);
  }
  check(
    "plays on, song after song, with the screen off",
    heard.length > 5 && !silent,
    `${heard.length} songs, silent ${silent}`,
  );

  const moves = async () => {
    const at = () =>
      page.evaluate(() => [...window.decks].find((a) => !a.paused)?.currentTime ?? -1);
    const first = await at();
    await wait(1500);
    const second = await at();
    return playing() && first >= 0 && second > first;
  };
  await page.evaluate(() => {
    const a = [...window.decks].find((d) => !d.paused);
    a.src = "/onda/__onda/file/none.mp3";
  });
  await wait(2000);
  check("starts again after broken sound", await until(moves, 20), await diary());

  await page.evaluate(() => [...window.decks].find((d) => !d.paused).pause());
  await wait(1500);
  check("stops when paused from outside", !playing());
  // Restarted a moment ago already: the next time comes a minute after that.
  check("goes on if nothing else is heard", await until(moves, 80), await diary());

  const car = (what) => page.evaluate((w) => window.OndaNative.pretend(w, "Auto"), what);
  await car("found");
  await wait(3000);
  await car("lost");
  await car("unplugged");
  await wait(12000);
  check("stays quiet with the car off", !playing(), session().state);
  await car("found");
  check("goes on when the car is back", await until(moves, 15), await diary());
  sh("cmd media_session dispatch pause");
  await wait(2000);
  await car("lost");
  await car("found");
  await wait(5000);
  check("stays paused if the listener paused it", !playing(), session().state);
  sh("cmd media_session dispatch play");
  await wait(4000);

  // Android takes the page away.
  const client = await page.context().newCDPSession(page);
  client.send("Page.crash").catch(() => undefined);
  await wait(3000);
  check("goes on after the page is lost", await until(() => playing(), 40), session().about);
  await wait(4000);
  check("and keeps going", playing(), session().about);
  sh("input keyevent 224");
  sh("wm dismiss-keyguard");
  await wait(1500);
  shot("11-after");
}

/**
 * The music stopped for more than ten minutes, with the phone in a pocket: by then Android has
 * taken from Onda the right to be heard. "pocket" goes on with the button, "return" with the car.
 */
async function pocket(page, tracks) {
  await page.getByText("Scaffale", { exact: true }).last().waitFor({ timeout: 60000 });
  for (let i = 0; i < 90 && (await tracks(page)).length < 40; i++) await wait(1000);
  await page.evaluate(() => {
    history.pushState({}, "", "/onda/playlists/auto/added");
    dispatchEvent(new PopStateEvent("popstate"));
  });
  const button = page.getByRole("button", { name: "Riproduci", exact: true });
  await button.filter({ visible: true }).first().click();
  await wait(4000);
  const front = () => /isForeground=true/.test(sh(`dumpsys activity services ${APP}`));
  const pretend = (what) => page.evaluate((w) => window.OndaNative.pretend(w, "Auto"), what);
  await pretend("found");
  await wait(3000);
  sh("input keyevent 3");
  await wait(1000);
  sh("input keyevent 223");
  // Long enough for the next song to have begun with the screen off.
  await wait(30000);
  check("plays", playing() && front(), `${sh("getprop ro.build.version.sdk").trim()} ${front()}`);
  if (part === "return") {
    await pretend("lost");
    await pretend("unplugged");
  } else sh("cmd media_session dispatch pause");
  await wait(3000);
  check("stops", !playing());
  for (let i = 0; i < 11; i++) {
    await wait(59000);
    log("minute", i + 1, "in the foreground:", front());
  }
  if (part === "return") {
    sh(`cmd deviceidle tempwhitelist -d 10000 ${APP}`);
    const near = `am broadcast -n ${APP}/.CarReceiver -a pretend --es pretend Auto`;
    sh(near);
    await wait(5000);
    sh(`${near} --ez sound true`);
  } else sh("cmd media_session dispatch play");
  let after = 0;
  while (after < 25 && !playing()) {
    await wait(1000);
    after++;
  }
  check("goes on after a long time", playing(), `${after} s`);
  const heard = [];
  for (let i = 0; i < 40; i++) {
    heard.push(playing());
    await wait(1000);
  }
  check(
    "and keeps going, song after song",
    heard.every(Boolean),
    `${heard.filter(Boolean).length}/40`,
  );
  check("in the foreground", front());
  log(await page.evaluate(() => localStorage.getItem("onda-diary")));
  log(sh("dumpsys audio | grep -iE 'harden|DENIED' | tail -20 || true").trim());
}

/** Short pauses with the screen off, as with a loudspeaker: Onda must be heard every time. */
async function speaker(page, tracks, reopen, limits) {
  await page.getByText("Scaffale", { exact: true }).last().waitFor({ timeout: 60000 });
  for (let i = 0; i < 90 && (await tracks(page)).length < 40; i++) await wait(1000);
  // From Android 17 on, whoever is out of sight and not in the foreground is not heard.
  log("hardening", sh("cmd audio set-enable-hardening enable 2>&1 || true").trim().slice(0, 100));
  // What the battery settings of a real phone may do to Onda.
  if (limits === "restricted") sh(`cmd appops set ${APP} RUN_ANY_IN_BACKGROUND ignore`);
  if (limits === "saver") sh("dumpsys battery unplug; cmd power set-mode 1");
  const front = () => /isForeground=true/.test(sh(`dumpsys activity services ${APP}`));
  const button = (name) =>
    page.getByRole("button", { name, exact: true }).filter({ visible: true }).first();
  const steady = async (name, seconds = 8) => {
    let after = 0;
    while (after < 20 && !playing()) {
      await wait(1000);
      after++;
    }
    const heard = [];
    for (let i = 0; i < seconds; i++) {
      heard.push(playing());
      await wait(1000);
    }
    check(name, heard.every(Boolean), `after ${after} s, in the foreground: ${front()}`);
  };
  const pretend = (what) => page.evaluate((w) => window.OndaNative.pretend(w, "Cassa"), what);
  await page.evaluate(() => {
    history.pushState({}, "", "/onda/playlists/auto/added");
    dispatchEvent(new PopStateEvent("popstate"));
  });
  await button("Riproduci").click();
  await wait(3000);
  sh("cmd media_session dispatch pause");
  await wait(2000);

  // Opened again, and put away without touching anything.
  page = await reopen();
  await page.getByText("Scaffale", { exact: true }).last().waitFor({ timeout: 60000 });
  await wait(6000);
  if (limits === "restricted") {
    // Nothing can be heard like this with the screen off: Onda has to say so.
    const notice = page.getByText("Il telefono limita Onda").filter({ visible: true });
    check("says that the phone limits it", (await notice.count()) === 1);
    shot("20-limited");
    await button("Apri le impostazioni").click();
    await wait(4000);
    shot("21-settings");
    check("opens the settings", /settings/i.test(sh("dumpsys window | grep mCurrentFocus")));
    sh(`cmd appops set ${APP} RUN_ANY_IN_BACKGROUND allow`);
    sh(`am start -W -n ${APP}/.MainActivity`);
    await wait(4000);
    check("and is quiet once it is allowed", (await notice.count()) === 0);
  }
  sh("input keyevent 3");
  await wait(1000);
  sh("input keyevent 223");
  await wait(15000);
  sh("cmd media_session dispatch play");
  await steady("the button, before any song");
  sh("cmd media_session dispatch pause");
  await wait(20000);
  sh("cmd media_session dispatch play");
  await steady("the button, after a short pause");

  await pretend("found");
  await wait(2000);
  await pretend("lost");
  await pretend("unplugged");
  await wait(20000);
  check("quiet without the loudspeaker", !playing());
  await pretend("found");
  await steady("the loudspeaker is back");

  // Started from the window, and the screen goes off soon after.
  sh("cmd media_session dispatch pause");
  sh("input keyevent 224");
  sh("wm dismiss-keyguard");
  sh(`am start -W -n ${APP}/.MainActivity`);
  await wait(4000);
  sh("cmd media_session dispatch play");
  await wait(9000);
  sh("input keyevent 223");
  await steady("goes on when the screen goes off", 25);
  log(await page.evaluate(() => localStorage.getItem("onda-diary")));
  log(sh("dumpsys audio | grep -iE 'harden|DENIED' | tail -20 || true").trim());
}

/** The car goes away and comes back, also after Android has closed Onda. */
async function car(page, tracks) {
  await page.getByText("Scaffale", { exact: true }).last().waitFor({ timeout: 60000 });
  for (let i = 0; i < 90 && (await tracks(page)).length < 40; i++) await wait(1000);
  const until = async (test, seconds) => {
    for (let i = 0; i < seconds; i++) {
      if (test()) return `${i} s`;
      await wait(1000);
    }
    return "";
  };
  const go = (to) =>
    page.evaluate((where) => {
      history.pushState({}, "", where);
      dispatchEvent(new PopStateEvent("popstate"));
    }, to);
  await go("/onda/settings");
  await page.getByRole("button", { name: "Attiva", exact: true }).click();
  check("asks to meet the car", await tap(/permission_allow_button"/));
  const active = page.getByText("Attivo", { exact: true });
  check(
    "knows it can",
    await active.waitFor({ timeout: 10000 }).then(
      () => true,
      () => false,
    ),
  );
  const version = await page.getByText("Versione dell'app").innerText();
  check("tells its version", /1\.2\.\d+/.test(version), version.replace(/\n/g, " "));
  shot("12-car");
  await go("/onda/playlists/auto/added");
  await page
    .getByRole("button", { name: "Riproduci", exact: true })
    .filter({ visible: true })
    .first()
    .click();
  await wait(4000);
  const pretend = (what) => page.evaluate((w) => window.OndaNative.pretend(w, "Auto"), what);
  await pretend("found");
  await wait(3000);
  // Some cars press pause, and only then go away.
  await pretend("pause");
  await wait(3000);
  check("the car pauses", !playing());
  await pretend("lost");
  await wait(3000);
  await pretend("found");
  check("goes on after the pause of the car", await until(playing, 40));

  const pid = () => sh(`pidof ${APP} || true`).trim();
  const kill = async () => {
    sh("input keyevent 3");
    await wait(2000);
    sh("input keyevent 223");
    await wait(2000);
    const before = pid();
    sh(`run-as ${APP} kill -9 ${before}`);
    await wait(4000);
    check("is closed", pid() === "", `${before} -> ${pid()}`);
  };
  await wait(7000);
  await pretend("lost");
  await pretend("unplugged");
  await wait(3000);
  const song = session().about;
  await kill();
  // What Android grants to who hears of a Bluetooth device.
  sh(`cmd deviceidle tempwhitelist -d 30000 ${APP}`);
  const near = `am broadcast -n ${APP}/.CarReceiver -a pretend --es pretend Auto`;
  sh(near);
  check("the car opens Onda", await until(() => pid() !== "", 10));
  await wait(3000);
  check("quiet until the sound is there", !playing());
  sh(`${near} --ez sound true`);
  const back = await until(playing, 60);
  check("goes on by itself after being closed", back, `${song} -> ${session().about}`);
  check("with the same song", session().about === song);
  await wait(4000);
  check("and keeps going", playing());
  const service = sh(`dumpsys activity services ${APP}`);
  check("stays in the foreground", /isForeground=true/.test(service));

  sh("cmd media_session dispatch pause");
  await wait(3000);
  check("pauses", !playing());
  await kill();
  sh("cmd media_session dispatch play");
  check("the play button opens Onda", await until(playing, 45), session().about);
  await wait(3000);

  sh("input keyevent 224");
  sh("wm dismiss-keyguard");
  const audible = [];
  sh(`am start -W -n ${APP}/.MainActivity`);
  for (let i = 0; i < 6; i++) {
    audible.push(playing());
    await wait(1000);
  }
  check("the window joins the music", audible.every(Boolean), audible.join(" "));
  shot("13-joined");
  sh("cmd media_session dispatch pause");
  await wait(3000);
  sh("input swipe 500 1500 500 900 300");
  await wait(1500);
  // The page tells what it shows only some time after the first question.
  const shown = await until(() => /Scaffale/.test(screen()), 10);
  check("and shows Onda", shown, shown || screen().slice(0, 1500));
  shot("14-later");
}

/** The song on the home screen, and a sound of its own for each device. */
async function widget(page, tracks) {
  await page.getByText("Scaffale", { exact: true }).last().waitFor({ timeout: 60000 });
  for (let i = 0; i < 90 && (await tracks(page)).length < 40; i++) await wait(1000);
  const until = async (test, seconds) => {
    for (let i = 0; i < seconds; i++) {
      if (await test()) return `${i} s`;
      await wait(1000);
    }
    return "";
  };
  const go = (to) =>
    page.evaluate((where) => {
      history.pushState({}, "", where);
      dispatchEvent(new PopStateEvent("popstate"));
    }, to);

  // Two devices, each with its own equalizer.
  log("output", await page.evaluate(() => window.OndaNative.output()));
  await go("/onda/settings");
  const shown = (text) => page.getByText(text, { exact: true }).count();
  check(
    "knows the loudspeaker of the phone",
    await until(() => shown("Altoparlante del telefono"), 10),
  );
  const connect = (name) => page.evaluate((n) => window.OndaNative.pretend("output", n), name);
  const eq = page.locator("#eq-on");
  await connect("Auto");
  check("knows the car", await until(() => shown("Auto"), 10));
  await eq.click();
  await page.getByRole("button", { name: "Bassi potenti" }).click();
  await wait(500);
  shot("40-car-sound");
  await connect("Cassa");
  check("another device is as before", await until(async () => !(await eq.isChecked()), 10));
  await connect("Auto");
  check("the car has its sound again", await until(() => eq.isChecked(), 10));
  await connect("");
  await wait(500);

  await page.getByRole("button", { name: "Metti il widget" }).click();
  check("offers the widget", await tap(/text="(Add to home screen|Add automatically|Add)"/i, 20));
  await wait(3000);
  await go("/onda/");
  await page.getByRole("button", { name: "Festa", exact: true }).click();
  check("a mood plays", await until(playing, 20), session().about);
  await wait(3000);
  sh("input keyevent 3");
  await wait(3000);
  shot("41-widget");
  const title = session().about.split(",")[0];
  const there = await until(
    () => screen().replaceAll("&amp;", "&").includes(`text="${title}"`),
    20,
  );
  check("the widget shows the song", there, `${title}`);
  check("pauses", (await tap(/content-desc="Pausa"/, 5)) && (await until(() => !playing(), 10)));
  check("plays", (await tap(/content-desc="Riproduci"/, 10)) && (await until(playing, 10)));
  // Made taller, as by hand: it has a big cover then.
  const box = screen().match(/content-desc="Successivo"[^>]*bounds="\[\d+,(\d+)\]\[\d+,(\d+)\]"/);
  const middle = box ? (Number(box[1]) + Number(box[2])) >> 1 : 370;
  sh(`input swipe 300 ${middle} 300 ${middle} 1200`);
  await wait(1500);
  sh(`input swipe 540 ${middle + 136} 540 ${middle + 480} 1000`);
  await wait(1500);
  sh("input tap 540 1500");
  await wait(2000);
  shot("41-widget-tall");
  const before = session().about;
  check(
    "goes to the next song",
    (await tap(/content-desc="Successivo"/, 10)) &&
      (await until(() => playing() && session().about !== before, 10)),
  );
  await wait(3000);
  const last = session().about;
  sh(`run-as ${APP} kill -9 ${sh(`pidof ${APP}`).trim()}`);
  await wait(5000);
  shot("42-closed");
  // It may still show "Pausa": Android does not tell a widget that its app was closed.
  check("a touch opens Onda again", await tap(/content-desc="(Pausa|Riproduci)"/, 10));
  check("and the music goes on", await until(playing, 60), `${last} -> ${session().about}`);
  shot("43-again");
}

/**
 * A call in the middle of the music: "call" is short, with all a car may do meanwhile; "talk"
 * lasts so long that Android has taken the foreground away from Onda.
 */
async function call(page, tracks) {
  await page.getByText("Scaffale", { exact: true }).last().waitFor({ timeout: 60000 });
  for (let i = 0; i < 90 && (await tracks(page)).length < 40; i++) await wait(1000);
  log("hardening", sh("cmd audio set-enable-hardening enable 2>&1 || true").trim().slice(0, 100));
  const until = async (test, seconds) => {
    for (let i = 0; i < seconds; i++) {
      if (test()) return `${i} s`;
      await wait(1000);
    }
    return "";
  };
  const pretend = (what) => page.evaluate((w) => window.OndaNative.pretend(w, "Auto"), what);
  const phone = (...what) => log("phone", ...what, adb("emu", "gsm", ...what, "5551234").trim());
  const mode = () => sh("dumpsys audio | grep -iE '^ *(- )?(mode|actual mode)' | head -3").trim();
  const steady = async (name, seconds = 6) => {
    const after = await until(playing, 25);
    await wait(seconds * 1000);
    check(name, after && playing(), after);
  };
  await page.evaluate(() => {
    history.pushState({}, "", "/onda/playlists/auto/added");
    dispatchEvent(new PopStateEvent("popstate"));
  });
  await page.evaluate(() => {
    const play = HTMLMediaElement.prototype.play;
    window.decks = new Set();
    HTMLMediaElement.prototype.play = function () {
      window.decks.add(this);
      return play.call(this);
    };
  });
  const button = page.getByRole("button", { name: "Riproduci", exact: true });
  await button.filter({ visible: true }).first().click();
  await wait(4000);
  await pretend("found");
  await wait(2000);
  sh("input keyevent 3");
  await wait(1000);
  sh("input keyevent 223");
  await wait(3000);
  check("plays", playing());
  /** Rings, is answered, lasts and ends. */
  const talk = async (name, seconds, meanwhile = () => undefined) => {
    phone("call");
    check(
      `${name}: the phone rings and the music stops`,
      await until(() => !playing(), 15),
      mode(),
    );
    await meanwhile("ringing");
    await wait(3000);
    phone("accept");
    await wait(3000);
    log("mode", mode());
    await meanwhile("talking");
    for (let left = seconds; left > 0; left -= 50) await wait(Math.min(left, 50) * 1000);
    check(`${name}: quiet during the call`, !playing());
    phone("cancel");
  };
  if (part === "talk") {
    await talk("long", 11.5 * 60);
    await steady("goes on after a long call", 20);
  } else {
    await talk("alone", 45);
    await steady("goes on after the call");
    await talk("car", 40, (when) => when === "ringing" && pretend("pause"));
    await steady("goes on though the car pressed pause");
    // Android does not give the sound back, as may happen on a real phone.
    await talk("deaf", 40, (when) =>
      page.evaluate((w) => w === "ringing" && window.decks.forEach((a) => a.pause()), when),
    );
    await steady("goes on by itself if Android does not");
    const alone = /chiamata finita/.test(
      await page.evaluate(() => localStorage.getItem("onda-diary")),
    );
    log("Onda did it:", alone);
    // The car presses pause, and only then the phone rings.
    await pretend("pause");
    await talk("late", 10);
    await steady("goes on though the car pressed pause before");
    await talk("away", 10, (when) => when === "talking" && pretend("lost"));
    await wait(12000);
    check("stays quiet once out of the car", !playing());
    await pretend("found");
    await steady("goes on back in the car");
    sh("cmd media_session dispatch pause");
    await wait(8000);
    await talk("paused", 5);
    await wait(12000);
    check("stays paused if the listener paused it before", !playing());
    sh("cmd media_session dispatch play");
    await steady("plays again");
    await pretend("pause");
    await wait(15000);
    check("stays paused if it is the car that pauses, without a call", !playing());
  }
  log(await page.evaluate(() => localStorage.getItem("onda-diary")));
}

/** Two songs that say the time, which only the part about the clock adds to the music. */
function sayTheTime() {
  const make = (artist, title, seconds, color) => {
    const dir = path.join(music, "Stranieri", artist[0], artist, title);
    fs.mkdirSync(dir, { recursive: true });
    const ff = (...args) => execFileSync("ffmpeg", ["-v", "error", "-y", ...args]);
    ff("-f", "lavfi", "-i", `color=s=500x500:c=${color}`, "-frames:v", "1", "/tmp/said.jpg");
    ff(
      ...["-f", "lavfi", "-i", `sine=duration=${seconds}`, "-i", "/tmp/said.jpg"],
      ...["-map", "0", "-map", "1", "-c:v", "copy", "-disposition:v", "attached_pic"],
      ...["-metadata", `title=${title}`, "-metadata", `artist=${artist}`],
      ...["-metadata", `album=${title}`, "-b:a", "32k", path.join(dir, "01.mp3")],
    );
  };
  make("Craig David", "7 Days", 235, "0x2050e0");
  make("Ascanio", "Margot", 150, "0x20a040");
}

/** The clock on the home screen: its cover changes at the minute a song says. */
async function clock(page, tracks, detach) {
  await page.getByText("Scaffale", { exact: true }).last().waitFor({ timeout: 60000 });
  for (let i = 0; i < 90 && (await tracks(page)).length < 42; i++) await wait(1000);
  const says = async (text, seconds) => {
    for (let i = 0; i < seconds; i++) {
      if (screen().includes(text)) return `${i} s`;
      await wait(1000);
    }
    return "";
  };
  // The hour of a phone with no network stays where it is put.
  sh("settings put global auto_time 0; settings put global auto_time_zone 0");
  const set = (time) => log("time", sh(`su 0 toybox date ${time}`).trim());
  set("010115102027.00");
  await page.evaluate(() => {
    history.pushState({}, "", "/onda/settings");
    dispatchEvent(new PopStateEvent("popstate"));
  });
  await page.getByRole("button", { name: "Metti l'orologio" }).click();
  await wait(2000);
  shot("70-clock-offer");
  check("offers the clock", await tap(/text="(Add to home screen|Add automatically|Add)"/i, 20));
  await wait(3000);
  sh("input keyevent 3");
  check("shows the next song", await says("Prossima, alle 15:15", 30));
  shot("71-clock-next");
  const kept = sh(`run-as ${APP} ls files/clock`).trim();
  check("keeps its covers", (kept.match(/\.jpg/g) ?? []).length === 2, kept.replace(/\s+/g, " "));

  const sounding = () =>
    (sh("dumpsys audio | grep 'AudioPlaybackConfiguration' || true").match(/state:started/g) ?? [])
      .length;
  // The music of Onda takes its place, and gives it back.
  sh(`am start -W -n ${APP}/.MainActivity`);
  await page.evaluate(() => {
    history.pushState({}, "", "/onda/local");
    dispatchEvent(new PopStateEvent("popstate"));
  });
  const song = page.locator("main li button").filter({ hasText: /Brano 2/ });
  await song.first().click();
  for (let i = 0; i < 15 && !playing(); i++) await wait(1000);
  await wait(3000);
  sh("input keyevent 3");
  const heard = session().about.split(",")[0];
  const named = /^Brano/.test(heard) && (await says(heard.replaceAll("&", "&amp;"), 20));
  check("shows the song being heard", named, heard);
  shot("71-clock-music");
  const press = (name) => tap(new RegExp(`content-desc="${name}"`), 10);
  check("pauses", (await press("Pausa")) && (await says("In pausa", 10)) && !playing());
  shot("71-clock-paused");
  await press("Riproduci");
  check("plays", (await says("In ascolto", 10)) && playing());
  const first = session().about;
  await press("Successivo");
  for (let i = 0; i < 10 && session().about === first; i++) await wait(1000);
  check("goes to the next song", session().about !== first && playing(), session().about);
  await press("Stop");
  check("goes back to the hour", (await says("Prossima, alle 15:15", 10)) && !playing());

  // The page of the clock, which keeps the screen on and sings by itself.
  sh(`am start -W -n ${APP}/.MainActivity`);
  await page.getByRole("link", { name: "Apri l'orologio" }).click();
  await page.getByRole("button", { name: "Accendi" }).click();
  await wait(1500);
  shot("71-clock-page");
  const before = sounding();
  set("010115142027.52");
  await page.getByRole("heading", { name: /Quarter past three/ }).waitFor({ timeout: 20000 });
  await wait(3000);
  check("sings the hour", sounding() > before, `${before} then ${sounding()}`);
  shot("71-clock-sings");
  await page.getByRole("link", { name: "Chiudi l'orologio" }).click();
  await page.getByText("Bentornato").waitFor({ timeout: 20000 });
  // The WebView keeps an output open for ten seconds after its last sound. Of a piece left
  // playing it would do so later, because the piece itself has more than that to go.
  let late = 0;
  for (; late < 12 && sounding() > before; late++) await wait(1000);
  check("is silent once closed", sounding() === before, `${late} s`);

  // A page being inspected keeps the screen on by itself, so the test lets it go first.
  const held = () => sh("dumpsys window windows | grep -E 'Window #|KEEP_SCREEN_ON' || true");
  const bright = () => new RegExp(`${APP}/[^\\n]*\\n[^\\n]*KEEP_SCREEN_ON`).test(held());
  await page.getByRole("link", { name: "Apri l'orologio" }).click();
  await page.getByRole("button", { name: "Spegni" }).waitFor({ timeout: 20000 });
  await detach();
  await wait(3000);
  check("keeps the screen on", bright());
  sh("input keyevent 4");
  await wait(3000);
  check("lets the screen go off", !bright(), held());
  set("010115112027.00");
  await wait(2000);
  sh("input keyevent 3");

  // Closed by Android, as it will be most of the time: the alarm is enough.
  sh(`run-as ${APP} kill -9 ${sh(`pidof ${APP}`).trim()}`);
  set("010115142027.45");
  await wait(18000);
  check("says the time when it strikes", await says("Quarter past three", 12), sh("date").trim());
  shot("72-clock-now");
  await wait(45000);
  check("then the one after", await says("Prossima, alle 16:00", 25), sh("date").trim());
  shot("73-clock-after");

  // Made small, as by hand.
  const ui = screen();
  const box = ui.match(/text="Ascanio"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/);
  if (box) {
    const bottom = Number(box[4]);
    const middle = (Number(box[1]) + Number(box[3])) >> 1;
    sh(`input swipe ${middle} ${bottom - 200} ${middle} ${bottom - 200} 1200`);
    await wait(1500);
    shot("74-clock-held");
    // The handle is on the lower edge of the widget, below the keys.
    const parts = [...ui.matchAll(/package="io\.github[^>]*bounds="\[\d+,\d+\]\[\d+,(\d+)\]"/g)];
    const edge = Math.max(...parts.map((part) => Number(part[1])));
    log("edge", edge, "names", bottom);
    sh(`input swipe ${middle} ${edge} ${middle} ${edge - 654} 1500`);
    await wait(1500);
    sh("input tap 540 1500");
    await wait(2000);
  }
  shot("75-clock-small");
  const small = screen();
  // The hands read their time aloud.
  const hands = /package="io\.github[^"]*" content-desc="15:\d\d"/.test(small);
  check("small, it is only the record", hands && !small.includes("Margot"), hands ? "" : small);
}

/** The clock over the locked screen, while there is music. */
async function lock(page, tracks) {
  await page.getByText("Scaffale", { exact: true }).last().waitFor({ timeout: 60000 });
  for (let i = 0; i < 90 && (await tracks(page)).length < 40; i++) await wait(1000);
  const until = async (test, seconds) => {
    for (let i = 0; i < seconds; i++) {
      if (await test()) return `${i} s`;
      await wait(1000);
    }
    return "";
  };
  const go = (to) =>
    page.evaluate((where) => {
      history.pushState({}, "", where);
      dispatchEvent(new PopStateEvent("popstate"));
    }, to);
  const top = () =>
    sh("dumpsys activity activities | grep -E 'topResumedActivity|ResumedActivity' || true");
  const there = () => /LockClock/.test(top());
  const locked = () =>
    /mDreamingLockscreen=true|isKeyguardShowing=true|mKeyguardShowing=true/.test(
      sh("dumpsys window | grep -E 'mDreamingLockscreen|eyguardShowing' || true"),
    );
  const sleep = async () => {
    sh("input keyevent 223");
    await wait(3000);
  };
  const wake = async () => {
    sh("input keyevent 224");
    await wait(2500);
  };
  sh("locksettings set-pin 1234");
  await go("/onda/settings");
  await page.getByLabel("Mostra l'orologio").click();
  check("asks for the permission", await tap(/permission_allow_button"/, 15));
  const ready = () => page.getByLabel("Mostra l'orologio").getAttribute("aria-checked");
  check("is on", await until(async () => (await ready()) === "true", 10));
  shot("80-lock-settings");

  await sleep();
  await wake();
  check("without music the phone has its own", !there() && locked(), top());
  shot("81-lock-own");
  sh("input keyevent 82");
  await wait(1000);
  sh("input text 1234");
  sh("input keyevent 66");
  await wait(2000);

  sh(`am start -W -n ${APP}/.MainActivity`);
  await go("/onda/local");
  await page
    .locator("main li button")
    .filter({ hasText: /Brano 2/ })
    .first()
    .click();
  check("plays", await until(playing, 15));
  await sleep();
  check(
    "leaves the screen off",
    !/mWakefulness=Awake/.test(sh("dumpsys power | grep mWakefulness=")),
  );
  await wake();
  check("comes over the locked screen", there() && locked(), top());
  // A black screen is a small file: the clock has to be drawn, not only be there.
  const drawn = () => {
    sh("screencap -p /data/local/tmp/s.png");
    return Number(sh("stat -c %s /data/local/tmp/s.png")) > 200000;
  };
  const since = Date.now();
  check("is drawn", await until(drawn, 15), `${2500 + Date.now() - since} ms after the screen`);
  shot("82-lock-clock");
  const ui = screen();
  const song = session().about.split(",")[0];
  check("says the song", ui.replaceAll("&amp;", "&").includes(song), song);
  await sleep();
  await wake();
  check("is still there the next time", there() && playing() && drawn(), top());
  check("pauses", (await tap(/content-desc="Pausa"/, 5)) && (await until(() => !playing(), 10)));
  await wait(1500);
  shot("83-lock-paused");
  check("plays again", (await tap(/content-desc="Riproduci"/, 5)) && (await until(playing, 10)));
  const before = session().about;
  check(
    "goes to the next song",
    (await tap(/content-desc="Successivo"/, 5)) &&
      (await until(() => playing() && session().about !== before, 10)),
  );
  sh("input swipe 540 1500 540 500 200");
  await wait(2000);
  shot("84-lock-code");
  sh("input text 1234");
  sh("input keyevent 66");
  check("a finger up and the code open the phone", await until(() => !locked() && !there(), 10));
  await wait(1500);
  shot("85-lock-open");

  await sleep();
  await wake();
  check("comes back", there(), top());
  check("stops", (await tap(/content-desc="Stop"/, 5)) && (await until(() => !playing(), 10)));
  check("and gives the screen back", await until(() => !there() && locked(), 10), top());
  shot("86-lock-stopped");
}

/** Playlists with an icon of their own on the home screen: a touch opens Onda and plays them. */
async function icon(page, tracks) {
  await page.getByText("Scaffale", { exact: true }).last().waitFor({ timeout: 60000 });
  for (let i = 0; i < 90 && (await tracks(page)).length < 40; i++) await wait(1000);
  const until = async (test, seconds) => {
    for (let i = 0; i < seconds; i++) {
      if (await test()) return `${i} s`;
      await wait(1000);
    }
    return "";
  };
  const go = (to) =>
    page.evaluate((where) => {
      history.pushState({}, "", where);
      dispatchEvent(new PopStateEvent("popstate"));
    }, to);
  const heading = () => page.getByRole("heading", { level: 1 }).first().innerText();
  const add = async (name, how) => {
    await page.getByRole("button", { name: "Icona sul telefono" }).click();
    shot(`50-${name}-menu`);
    await page.getByRole("menuitem", { name: how }).click();
    await wait(2000);
    shot(`50-${name}-asks`);
    check(
      `offers the icon of ${name}`,
      await tap(/text="(Add to home screen|Add automatically|Add)"/i, 20),
    );
    await wait(3000);
  };

  await page.locator('a[href$="/playlists"]:visible').first().click();
  await page
    .locator("main a:visible", { hasText: /^Natale/ })
    .first()
    .click();
  await add("Natale", "Parte dal primo brano");
  await go("/onda/playlists/auto/added");
  const recent = "Aggiunti di recente";
  const arrived = await until(async () => (await heading()) === recent, 10);
  check("opens the other playlist", arrived, page.url());
  await add(recent, "Parte in ordine casuale");
  await go("/onda/");
  sh("input keyevent 3");
  await wait(6000);
  shot("51-home");
  const natale = /text="Natale"/;

  check("touches it with Onda open", await tap(natale, 10));
  check("plays", await until(playing, 20), session().about);
  check("shows the playlist", (await heading()) === "Natale", page.url());
  await wait(2000);
  shot("52-open");
  const first = session().about;

  // Another one, in the middle of the music.
  sh("input keyevent 3");
  await wait(2000);
  check("touches the other", await tap(new RegExp(`text="${recent}"`), 10));
  check("shows the other", await until(async () => (await heading()) === recent, 10), page.url());
  // Its order is casual: now and then it begins with the very song that was playing.
  const shuffled = () =>
    page.evaluate(
      () =>
        new Promise((resolve) => {
          const open = indexedDB.open("onda");
          open.onsuccess = () => {
            const get = open.result.transaction("settings").objectStore("settings").getAll();
            get.onsuccess = () => resolve(JSON.stringify(get.result));
          };
        }),
    );
  check(
    "plays the whole of it, in casual order",
    await until(async () => playing() && /"shuffle":true/.test(await shuffled()), 20),
    session().about,
  );

  // Opened again from the usual icon, it must not start the playlist over.
  sh("cmd media_session dispatch pause");
  await wait(2000);
  sh("input keyevent 3");
  sh(
    `am start -W -a android.intent.action.MAIN -c android.intent.category.LAUNCHER -n ${APP}/.MainActivity`,
  );
  await wait(5000);
  check("stays quiet when opened as usual", !playing(), session().state);

  // Closed by Android: the icon opens it from nothing.
  sh("input keyevent 3");
  await wait(2000);
  sh(`run-as ${APP} kill -9 ${sh(`pidof ${APP}`).trim()}`);
  await wait(4000);
  check("touches it with Onda closed", await tap(natale, 10));
  check("plays from nothing", await until(playing, 60), session().about);
  check(
    "the first song of that playlist",
    session().about === first,
    `${first} -> ${session().about}`,
  );
  await wait(3000);
  check("and keeps going", playing());
  shot("53-closed");
}

/** Opened for the first time, over and over: it must always answer at once. */
async function starts() {
  const times = [];
  const end = Date.now() + 200000;
  while (Date.now() < end) {
    await wait(4000);
    sh(`pm clear ${APP}`);
    await wait(1000);
    const from = Date.now();
    sh(`am start -W -n ${APP}/.MainActivity`);
    times.push(Date.now() - from);
    await wait(1500);
    sh("input tap 500 300");
    sh("input keyevent 24");
    const ui = screen();
    if (/isn.t responding/.test(ui)) {
      // Just started, the phone may say it of its own apps.
      const who = ui.match(/text="([^"]*isn.t responding[^"]*)"/)?.[1] ?? "";
      if (/Onda/.test(who)) {
        shot("30-slow");
        check("answers", false, `after ${times.length} times`);
        break;
      }
      log("slow phone", who);
      await tap(/text="Wait"/);
    }
  }
  check("opens many times", times.length > 5, times.join(" "));
}

/** Songs taken from the listener's computer end up in Music/Onda, whole or not at all. */
async function fromMac(page, tracks) {
  await page.getByText("Scaffale", { exact: true }).last().waitFor({ timeout: 60000 });
  for (let i = 0; i < 90 && (await tracks(page)).length < 40; i++) await wait(1000);
  const go = (to) =>
    page.evaluate((where) => {
      history.pushState({}, "", where);
      dispatchEvent(new PopStateEvent("popstate"));
    }, to);
  const seen = (what, timeout = 15000) =>
    what.waitFor({ timeout }).then(
      () => true,
      () => false,
    );
  const found = () => sh("find /sdcard/Music/Onda -type f 2>/dev/null | sort || true").trim();
  const enter = async () => {
    await page.getByLabel("Indirizzo del Mac").fill("http://localhost:8123/");
    await page.getByLabel("Nome di Navidrome").fill("jack");
    await page.getByLabel("Password di Navidrome").fill("segreta");
    await page.getByRole("button", { name: "Collega", exact: true }).click();
  };
  await go("/onda/settings");
  refusing = true;
  await enter();
  check("says when the password is wrong", await seen(page.getByText(/password non sono giusti/)));
  refusing = false;
  await enter();
  const link = page.getByRole("link", { name: "Vedi i brani" });
  check("joins the computer", await seen(link));
  shot("60-joined");
  await link.click();
  check("knows what is missing", await seen(page.getByText("Da scaricare (2)")));
  shot("61-list");

  const take = (title) => page.getByRole("button", { name: `Scarica ${title}` });
  broken = true;
  await take("Nuova 1").click();
  check("says when a song does not arrive", await seen(page.getByText(/Non è arrivato/)));
  check("leaves nothing half done", found() === "", found());
  broken = false;
  await page.getByRole("button", { name: /^Scarica 2 brani/ }).click();
  check("has them all", await seen(page.getByText("Da scaricare (0)"), 40000));
  shot("62-taken");
  const files = found().split("\n");
  check(
    "keeps the folders of the computer",
    files.length === 2 &&
      /Onda\/Italiani\/M\/Mia\/Due\/02 Altra\.flac$/.test(files[0]) &&
      /Onda\/Stranieri\/N\/Nina\/Disco_ uno\/01 Nuova #1 & più\.mp3$/.test(files[1]),
    files.join(" | "),
  );
  const all = await tracks(page);
  const mine = all.filter((t) => t.path.startsWith("Onda/"));
  check("puts them in the library", all.length === 42 && mine.length === 2, String(all.length));
  await go("/onda/settings");
  await page.getByRole("button", { name: "Scollega" }).click();
  check("forgets the computer", await seen(page.getByLabel("Indirizzo del Mac")));
  check("and keeps the songs", found().split("\n").length === 2);
}

/** Copies the music on the phone, as from a computer. */
async function fill() {
  // Just after starting, the phone is not always ready to take files.
  for (let tries = 0; ; tries++) {
    try {
      sh("ls /sdcard/Music || mkdir -p /sdcard/Music");
      adb("push", music, "/sdcard/");
      sh("content call --uri content://media --method scan_volume --arg external_primary");
      break;
    } catch (error) {
      log("not ready", error.message.slice(0, 120));
      if (tries === 10) throw error;
      await wait(5000);
    }
  }
  await wait(3000);
  log("files", sh("find /sdcard/Music -name '*.mp3' -o -name '*.flac' | wc -l").trim());
}

/** The app as it is given out, with the published site. */
async function published() {
  await fill();
  adb("install", "android/app/build/outputs/apk/release/try.apk");
  sh(`am start -W -n ${APP}/.MainActivity`);
  check("published: asks for the music", await tap(/permission_allow_button"/));
  let shown = false;
  for (let i = 0; i < 40 && !shown; i++) {
    await wait(3000);
    shown = /Artista \d/.test(screen());
  }
  shot("10-published");
  check("published: shows the library", shown);
}

(async () => {
  fs.mkdirSync(out, { recursive: true });
  if (part === "published") return published();
  server.listen(8123);
  adb("reverse", "tcp:8123", "tcp:8123");
  if (part === "clock") sayTheTime();
  await fill();
  adb("install", "-r", "android/app/build/outputs/apk/debug/app-debug.apk");
  adb("logcat", "-c");
  if (part !== "first") sh(`pm grant ${APP} android.permission.READ_MEDIA_AUDIO`);
  let [device] = await _android.devices();
  log("webview", sh("dumpsys webviewupdate | grep -i 'current webview'").trim());

  const start = async (how = "") => {
    sh(`am start -W ${how} -n ${APP}/.MainActivity`);
    const view = await device.webView({ pkg: APP });
    const page = await view.page();
    page.on("pageerror", (error) => log("PAGE ERROR", error.message));
    page.on("console", (m) => m.type() === "error" && log("CONSOLE", m.text().slice(0, 200)));
    return page;
  };
  const tracks = (page) =>
    page.evaluate(
      () =>
        new Promise((resolve) => {
          const open = indexedDB.open("onda");
          open.onsuccess = () => {
            const all = open.result.transaction("tracks").objectStore("tracks").getAll();
            all.onsuccess = () => resolve(all.result);
          };
        }),
    );

  const reopen = async () => {
    sh(`am force-stop ${APP}`);
    await device.close().catch(() => undefined);
    [device] = await _android.devices();
    return start();
  };
  if (part === "starts") return starts();
  let page = await start();
  if (part === "long") return long(page, tracks);
  if (part === "car") return car(page, tracks);
  if (part === "widget") return widget(page, tracks);
  if (part === "lock") return lock(page, tracks);
  if (part === "mac") return fromMac(page, tracks);
  if (part === "icon") return icon(page, tracks);
  if (part === "clock") return clock(page, tracks, () => device.close());
  if (part === "speaker") return speaker(page, tracks, reopen);
  if (part === "restricted" || part === "saver") return speaker(page, tracks, reopen, part);
  if (part === "call" || part === "talk") return call(page, tracks);
  if (part === "pocket" || part === "return") return pocket(page, tracks);
  if (part !== "first") {
    // The first time, left alone to read the music.
    await page.getByText("Scaffale", { exact: true }).last().waitFor({ timeout: 60000 });
    await wait(5000);
    for (let i = 0; i < 90 && (await tracks(page)).length < 40; i++) await wait(1000);
    const saved = await page.evaluate(() =>
      Promise.race([
        navigator.serviceWorker.ready.then(async () => {
          const names = await caches.keys();
          const sizes = names.map(async (n) => (await (await caches.open(n)).keys()).length);
          return `${names} ${await Promise.all(sizes)}`;
        }),
        new Promise((resolve) => setTimeout(resolve, 40000, "")),
      ]),
    );
    check("keeps the site on the phone", saved !== "", saved);
    await wait(3000);
    sh(`am force-stop ${APP}`);
    await device.close().catch(() => undefined);
    if (part === "offline") {
      server.close();
      server.closeAllConnections();
      adb("reverse", "--remove-all");
    }
    [device] = await _android.devices();
    if (part === "offline") return again(await start(), tracks);
    // This time another app opens it, with "Condividi".
    page = await start(SHARE);
    const song = page.getByText("Sinnerman", { exact: true }).first();
    const got = await song.waitFor({ timeout: 20000 }).then(
      () => true,
      () => false,
    );
    check("opens on a shared song", got, page.url());
    return again(page, tracks);
  }
  await wait(5000);
  shot("1-permission");
  check("asks for the music by itself", await tap(/permission_allow_button"/));
  await wait(1000);
  check("asks nothing else", !/permission_allow/.test(screen()));
  let songs = [];
  for (let i = 0; i < 90 && songs.length < 40; i++) {
    await wait(1000);
    songs = await tracks(page);
  }
  const one = songs.find((t) => t.title.startsWith("Brano 3.5"));
  check("reads every song", songs.length === 40, String(songs.length));
  check(
    "reads the tags",
    one?.artist === "Artista 3" && one?.cover_id && Math.round(one?.duration_seconds) === 25,
    JSON.stringify(one),
  );
  await wait(2500);
  shot("2-home");

  const bytes = await page.evaluate(async (song) => {
    const url = `/onda/__onda/file/${song.path.split("/").map(encodeURIComponent).join("/")}`;
    const whole = new Uint8Array(await (await fetch(url)).arrayBuffer());
    const part = new Uint8Array(await (await fetch(`${url}?from=1000&to=5000`)).arrayBuffer());
    const range = await fetch(url, { headers: { Range: "bytes=1000-4999" } });
    const some = new Uint8Array(await range.arrayBuffer());
    const same = (a) => a.length === 4000 && a.every((b, i) => b === whole[1000 + i]);
    const out = await fetch("/onda/__onda/file/..%2F..%2FDownload%2Fx").then((r) => r.status);
    return {
      whole: whole.length,
      size: song.size_bytes,
      part: same(part),
      range: same(some),
      got: some.length,
      at: whole.findIndex(
        (_, i) => some.length > 20 && some.subarray(0, 20).every((b, n) => b === whole[i + n]),
      ),
      told: range.headers.get("content-range"),
      length: range.headers.get("content-length"),
      status: range.status,
      out,
    };
  }, one);
  check(
    "serves files",
    bytes.whole === bytes.size && bytes.part && bytes.range && bytes.out !== 200,
    JSON.stringify(bytes),
  );

  // Plays from the page, as a tap does.
  await page.evaluate(() => {
    const play = HTMLMediaElement.prototype.play;
    window.decks = new Set();
    HTMLMediaElement.prototype.play = function () {
      window.decks.add(this);
      return play.call(this);
    };
  });
  const audio = () =>
    page.evaluate(() =>
      [...window.decks]
        .filter((a) => !a.paused)
        .map((a) => ({
          at: a.currentTime,
          of: a.duration,
          src: decodeURIComponent(a.src).split("/").pop(),
        })),
    );
  await page.locator('a[href$="/playlists"]:visible').first().click();
  await page
    .locator("main a:visible", { hasText: /^Natale/ })
    .first()
    .click();
  const t0 = Date.now();
  await page
    .getByRole("button", { name: "Riproduci", exact: true })
    .filter({ visible: true })
    .first()
    .click();
  let now = [];
  while (Date.now() - t0 < 8000 && !(now[0]?.at > 0)) now = await audio();
  check("plays", now[0]?.at > 0 && now[0]?.of > 20, `${Date.now() - t0} ms ${JSON.stringify(now)}`);
  await wait(2500);
  check("tells Android", playing(), JSON.stringify(session()));
  const service = sh(`dumpsys activity services ${APP}`);
  check(
    "stays in the foreground",
    /isForeground=true/.test(service),
    service.match(/isForeground=.*/)?.[0],
  );
  log("focus", sh("dumpsys audio | grep -A6 -i 'audio focus stack'").trim());
  shot("3-playing");
  sh("cmd statusbar expand-notifications");
  await wait(2000);
  shot("4-controls");
  sh("cmd statusbar collapse");

  // The screen goes off: one song ends and the next begins.
  const before = session().about;
  sh("input keyevent 223");
  await wait(30000);
  log("screen", sh("dumpsys power | grep mWakefulness=").trim());
  check(
    "plays on with the screen off",
    playing() && session().about !== before,
    `${before} -> ${session().about}`,
  );
  const press = async (code) => {
    log("press", code, sh(`cmd media_session dispatch ${code}`).trim());
    await wait(2500);
  };
  log("buttons go to", sh("dumpsys media_session | grep -i 'button session'").trim());
  const third = session().about;
  await press("next");
  check("next from the car", playing() && session().about !== third, session().about);
  await press("pause");
  check("pause from the car", !playing(), session().state);
  await wait(8000);
  await press("play");
  check("play from the car, screen off", playing(), JSON.stringify(session()));
  sh("input keyevent 224");
  sh("wm dismiss-keyguard");
  await wait(1500);
  shot("5-back");

  // Moving inside a song.
  const seek = await page.evaluate(async () => {
    const a = [...window.decks].find((d) => !d.paused);
    a.currentTime = 15;
    await new Promise((r) => setTimeout(r, 1500));
    return a.currentTime;
  });
  check("seeks", seek > 15 && seek < 18, String(seek));
  sh("input keyevent 4");
  await wait(1000);
  sh("input keyevent 3");
  await wait(3000);
  check("plays behind other apps", playing());

  // "Condividi" of another app, while this one is open.
  sh(`am start ${SHARE} -n ${APP}/.MainActivity`);
  await wait(4000);
  check(
    "receives a shared song",
    (await page.getByText("Sinnerman", { exact: true }).count()) > 0 && playing(),
    page.url(),
  );
  shot("5-shared");

  // Taking the playlists along.
  page = await start();
  await press("pause");
  await page.evaluate(() => {
    location.href = "/onda/settings";
  });
  await wait(3000);
  await page.getByText("Solo playlist, preferiti e informazioni").click();
  await wait(6000);
  const saved = sh("ls -l /sdcard/Download").trim();
  check("saves the backup among the downloads", /onda-informazioni.*zip/.test(saved), saved);
  await page.getByText("Ripristina da un backup").click();
  await wait(4000);
  shot("6-choose");
  check("chooses a file", await tap(/text="onda-informazioni/, 5));
  let restored = false;
  for (let i = 0; i < 15 && !restored; i++) {
    await wait(1000);
    restored = (await page.getByText("Ripristino completato").count()) > 0;
  }
  shot("7-restored");
  check("brings the backup back", restored);
})()
  .catch((error) => {
    failed++;
    log("STOPPED", error.stack);
    try {
      shot(`stopped-${part}`);
    } catch {
      // Nothing to see.
    }
  })
  .finally(() => {
    fs.writeFileSync(`${out}/logcat-${part}.txt`, adb("logcat", "-d", "-t", "12000"));
    // Where the app was, if Android found it slow to answer.
    const slow = sh("dumpsys activity lastanr");
    if (slow.includes(APP)) {
      log("ANR", slow.slice(0, 600));
      failed++;
      fs.writeFileSync(
        `${out}/anr-${part}.txt`,
        `${slow}\n${sh("dumpsys dropbox --print data_app_anr | head -c 400000")}`,
      );
    }
    log(failed ? `${failed} FAILED` : "ALL GOOD");
    process.exit(failed ? 1 : 0);
  });
