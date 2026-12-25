import "fake-indexeddb/auto";

import { describe, expect, it } from "vitest";

import type { SharedStores, Track } from "@/lib/db";
import { normalizeDiscover, type Suggestion } from "@/lib/discover";
import { newTrack } from "@/lib/import";
import {
  ACCOUNT_SYNC,
  exchange,
  PARTS,
  readState,
  type Incoming,
  type Part,
  type Shared,
} from "@/lib/sync";
import { mergeList, weave } from "@/lib/sync-merge";

/** The account as the server keeps it: text, and a version for each part. */
class Account {
  rows = new Map<Part, { version: number; data: string }>();
  writes = 0;
}

/** A device: its own stores, and the exchange as account.ts does it. */
class Device {
  stores: SharedStores = { tracks: [], playlists: [], plays: [], history: [], settings: {} };
  constructor(
    readonly name: string,
    readonly account: Account,
  ) {}

  add(title: string, more: Partial<Track> = {}): string {
    const track = newTrack(
      {
        title,
        artist: "Rosa Vento",
        album: "Porto",
        genres: [],
        duration_seconds: 100 + title.length * 7,
        track_no: null,
        year: null,
        mime_type: "audio/mpeg",
        size_bytes: 1000 + title.length,
        cover_id: null,
      },
      1,
    );
    const made = { ...track, id: `${this.name}-${title}-${Math.random()}`, ...more };
    this.stores.tracks.push(made);
    return made.id;
  }
  id(title: string) {
    return this.stores.tracks.find((t) => t.title === title)!.id;
  }
  /** As when a file disappears: see deleteTrack. */
  drop(title: string) {
    const id = this.id(title);
    this.stores.tracks = this.stores.tracks.filter((t) => t.id !== id);
    this.stores.plays = this.stores.plays.filter((p) => p.id !== id);
    for (const p of this.stores.playlists) p.trackIds = p.trackIds.filter((t) => t !== id);
  }
  like(title: string, liked = true) {
    this.stores.tracks = this.stores.tracks.map((t) => (t.title === title ? { ...t, liked } : t));
  }
  play(title: string, at: number) {
    const id = this.id(title);
    const old = this.stores.plays.find((p) => p.id === id);
    this.stores.plays = this.stores.plays.filter((p) => p.id !== id);
    this.stores.plays.push({ id, count: (old?.count ?? 0) + 1, last_played: at });
    this.stores.history.push({ track_id: id, at });
  }
  count(title: string) {
    return this.stores.plays.find((p) => p.id === this.id(title))?.count ?? 0;
  }
  playlist(id: string, name: string, titles: string[]) {
    this.stores.playlists.push({
      id,
      name,
      created_at: 1,
      trackIds: titles.map((t) => this.id(t)),
    });
  }
  songs(name: string) {
    const list = this.stores.playlists.find((p) => p.name === name);
    return list?.trackIds.map((id) => this.stores.tracks.find((t) => t.id === id)?.title);
  }
  liked() {
    return this.stores.tracks.flatMap((t) => (t.liked ? [t.title] : [])).sort();
  }
  want(...titles: string[]) {
    const now = normalizeDiscover(this.stores.settings["discover"]);
    const saved = titles.map((title, i): Suggestion => ({
      id: -1 - i - now.saved.length,
      title,
      artist: "Uma",
      album: "",
      cover: "",
      seconds: 0,
      because: "",
      fresh: true,
    }));
    this.stores.settings["discover"] = { ...now, saved: [...saved, ...now.saved] };
  }
  wanted() {
    return normalizeDiscover(this.stores.settings["discover"]).saved;
  }

  /** `cut`: the connection falls after sending, before this device knows it arrived. */
  sync(cut = false) {
    const state = readState(this.stores.settings[ACCOUNT_SYNC], "me");
    const incoming: Incoming = {};
    for (const part of PARTS) {
      const row = this.account.rows.get(part);
      if (state.versions[part] === (row?.version ?? 0)) continue;
      incoming[part] = { version: row?.version ?? 0, data: row ? JSON.parse(row.data) : null };
    }
    const done = exchange(structuredClone(this.stores), state, incoming);
    const { changes, outgoing } = structuredClone(done);
    const put = <T extends { id: string }>(old: T[], next: T[]) => [
      ...old.filter((o) => !next.some((n) => n.id === o.id)),
      ...next,
    ];
    this.stores = {
      tracks: this.stores.tracks.map((t) => changes.tracks.find((n) => n.id === t.id) ?? t),
      playlists: put(this.stores.playlists, changes.playlists).filter(
        (p) => !changes.gonePlaylists.includes(p.id),
      ),
      plays: put(this.stores.plays, changes.plays),
      history: changes.history ?? this.stores.history,
      settings: { ...this.stores.settings, ...changes.settings },
    };
    const now = readState(this.stores.settings[ACCOUNT_SYNC], "me");
    for (const [part, value] of Object.entries(outgoing) as [Part, Shared[Part]][]) {
      const version = (now.versions[part] ?? 0) + 1;
      this.account.rows.set(part, { version, data: JSON.stringify(value) });
      this.account.writes++;
      if (cut) continue;
      now.versions[part] = version;
      Object.assign(now.base, { [part]: value });
    }
    this.stores.settings[ACCOUNT_SYNC] = now;
  }
}

function pair() {
  const account = new Account();
  const phone = new Device("phone", account);
  const mac = new Device("mac", account);
  for (const title of ["Sale", "Notte", "Strada blu", "Vetro rotto"]) phone.add(title);
  // The other way round, as the ids and the order are never the same.
  for (const title of ["Vetro rotto", "Strada blu", "Notte", "Sale"]) mac.add(title);
  return { account, phone, mac };
}
/** Until nobody has anything more to say. */
function settle(account: Account, ...devices: Device[]) {
  for (let i = 0; i < 3; i++) devices.forEach((d) => d.sync());
  const before = account.writes;
  devices.forEach((d) => d.sync());
  expect(account.writes).toBe(before);
}

describe("merging", () => {
  const merge = (base: string, here: string, there: string) =>
    mergeList([...base], [...here], [...there], (x) => x).join("");
  it("follows what was added, removed and moved on either side", () => {
    expect(merge("abc", "abc", "acd")).toBe("acd");
    expect(merge("abc", "ab", "abcd")).toBe("abd");
    expect(merge("abc", "cba", "abcd")).toBe("cdba");
    expect(merge("", "ab", "bc")).toBe("abc");
    expect(merge("abc", "", "abc")).toBe("");
  });
  it("puts what is missing after what it followed", () => {
    expect(weave([..."bd"], [..."abcd"]).join("")).toBe("abcd");
  });
});

describe("two devices of one account", () => {
  it("gives a new device what the first one has", () => {
    const { account, phone, mac } = pair();
    phone.like("Sale");
    phone.playlist("p", "In macchina", ["Strada blu", "Sale"]);
    phone.play("Sale", 10);
    phone.want("Luna");
    phone.stores.settings["loved-artists"] = ["Uma"];
    settle(account, phone, mac);
    expect(mac.liked()).toEqual(["Sale"]);
    expect(mac.songs("In macchina")).toEqual(["Strada blu", "Sale"]);
    expect(mac.count("Sale")).toBe(1);
    expect(mac.wanted().map((s) => s.title)).toEqual(["Luna"]);
    expect(mac.stores.settings["loved-artists"]).toEqual(["Uma"]);
    expect(mac.stores.history).toEqual([{ track_id: mac.id("Sale"), at: 10 }]);
  });

  it("puts together two devices already in use, without doubles", () => {
    const { account, phone, mac } = pair();
    phone.like("Sale");
    mac.like("Notte");
    phone.playlist("p", "In macchina", ["Sale", "Notte"]);
    mac.playlist("m", "in macchina", ["Notte", "Strada blu"]);
    mac.stores.settings["playlist-folders"] = [{ id: "f", name: "Viaggi", playlists: ["m"] }];
    mac.stores.settings["playlist-covers"] = { m: "picture" };
    phone.want("Luna", "Neve");
    mac.want("Neve", "Radio");
    phone.play("Sale", 10);
    mac.play("Sale", 20);
    settle(account, phone, mac);
    for (const device of [phone, mac]) {
      expect(device.liked()).toEqual(["Notte", "Sale"]);
      expect(device.stores.playlists.map((p) => p.id)).toEqual(["p"]);
      expect(new Set(device.stores.playlists[0]!.trackIds).size).toBe(3);
      expect(device.stores.settings["playlist-folders"]).toEqual([
        { id: "f", name: "Viaggi", playlists: ["p"] },
      ]);
      expect(
        device
          .wanted()
          .map((s) => s.title)
          .sort(),
      ).toEqual(["Luna", "Neve", "Radio"]);
      expect(new Set(device.wanted().map((s) => s.id)).size).toBe(3);
      expect(device.count("Sale")).toBe(2);
    }
    expect(mac.stores.settings["playlist-covers"]).toEqual({ p: "picture" });
  });

  it("carries removals too, and keeps what was changed meanwhile without a connection", () => {
    const { account, phone, mac } = pair();
    phone.like("Sale");
    phone.like("Notte");
    phone.playlist("p", "Uno", ["Sale", "Notte"]);
    phone.playlist("q", "Due", ["Sale"]);
    phone.want("Luna", "Neve");
    settle(account, phone, mac);

    phone.like("Sale", false);
    phone.stores.playlists = phone.stores.playlists.filter((p) => p.id !== "q");
    phone.stores.playlists[0]!.trackIds.shift();
    phone.stores.playlists[0]!.name = "Primo";
    const discover = normalizeDiscover(phone.stores.settings["discover"]);
    phone.stores.settings["discover"] = { ...discover, saved: discover.saved.slice(1) };
    mac.like("Strada blu");
    mac.stores.playlists.find((p) => p.id === "p")!.trackIds.push(mac.id("Vetro rotto"));
    settle(account, phone, mac);
    for (const device of [phone, mac]) {
      expect(device.liked()).toEqual(["Notte", "Strada blu"]);
      expect(device.stores.playlists.map((p) => p.name)).toEqual(["Primo"]);
      expect(device.songs("Primo")).toEqual(["Notte", "Vetro rotto"]);
      expect(device.wanted().map((s) => s.title)).toEqual(["Neve"]);
    }
  });

  it("never takes out the songs a device does not have", () => {
    const { account, phone, mac } = pair();
    mac.drop("Notte");
    phone.like("Notte");
    phone.play("Notte", 10);
    phone.playlist("p", "Uno", ["Sale", "Notte", "Strada blu"]);
    settle(account, phone, mac);
    expect(mac.songs("Uno")).toEqual(["Sale", "Strada blu"]);
    mac.stores.playlists[0]!.trackIds.push(mac.id("Vetro rotto"));
    settle(account, mac, phone);
    expect(phone.songs("Uno")).toEqual(["Sale", "Notte", "Strada blu", "Vetro rotto"]);
    expect(phone.liked()).toEqual(["Notte"]);

    // It arrives later, and finds its place.
    mac.add("Notte");
    settle(account, mac, phone);
    expect(mac.songs("Uno")).toEqual(["Sale", "Notte", "Strada blu", "Vetro rotto"]);
    expect(mac.liked()).toEqual(["Notte"]);
    expect(mac.count("Notte")).toBe(1);
  });

  it("survives a library that empties and fills again, as with the disk unplugged", () => {
    const { account, phone, mac } = pair();
    phone.like("Sale");
    phone.playlist("p", "Uno", ["Sale", "Notte"]);
    mac.play("Sale", 5);
    settle(account, phone, mac);
    for (const title of ["Sale", "Notte", "Strada blu", "Vetro rotto"]) mac.drop(title);
    settle(account, mac, phone);
    expect(phone.liked()).toEqual(["Sale"]);
    expect(phone.songs("Uno")).toEqual(["Sale", "Notte"]);
    for (const title of ["Sale", "Notte", "Strada blu", "Vetro rotto"]) mac.add(title);
    settle(account, mac, phone);
    expect(mac.liked()).toEqual(["Sale"]);
    expect(mac.songs("Uno")).toEqual(["Sale", "Notte"]);
    expect([mac.count("Sale"), phone.count("Sale")]).toEqual([1, 1]);
  });

  it("knows a song by its file, or by its name when the information is not the same", () => {
    const { account, phone, mac } = pair();
    // Another album and size, but the same song; and the live version, which lasts more.
    mac.stores.tracks = mac.stores.tracks.map((t) =>
      t.title === "Sale"
        ? { ...t, album: "Raccolta", size_bytes: 77, title: "Sale (feat. Uma)" }
        : t,
    );
    mac.add("Notte (Live)", { duration_seconds: 400, size_bytes: 78 });
    phone.like("Sale");
    phone.like("Notte");
    settle(account, phone, mac);
    expect(mac.liked()).toEqual(["Notte", "Sale (feat. Uma)"]);

    // Corrected on one device afterwards: still the same one.
    mac.stores.tracks = mac.stores.tracks.map((t) =>
      t.title === "Notte" ? { ...t, title: "Notte chiara", size_bytes: 79 } : t,
    );
    mac.like("Notte chiara", false);
    settle(account, mac, phone);
    expect(phone.liked()).toEqual(["Sale"]);
  });

  it("counts every listen once, whatever happens in between", () => {
    const { account, phone, mac } = pair();
    phone.play("Sale", 1);
    phone.play("Sale", 2);
    phone.sync(true);
    phone.sync();
    mac.play("Sale", 3);
    mac.sync(true);
    phone.play("Sale", 4);
    settle(account, phone, mac);
    expect([phone.count("Sale"), mac.count("Sale")]).toEqual([4, 4]);
    expect(phone.stores.history.map((e) => e.at)).toEqual([1, 2, 3, 4]);
  });

  it("does not count again the listens that came with a backup", () => {
    const { account, phone, mac } = pair();
    phone.play("Sale", 1);
    phone.play("Notte", 2);
    mac.play("Sale", 1);
    mac.play("Notte", 2);
    mac.play("Notte", 3);
    settle(account, phone, mac);
    expect([phone.count("Sale"), phone.count("Notte")]).toEqual([1, 2]);
  });

  it("sends the songs asked for in place of a wrong version with the version each device has", () => {
    const { account, phone, mac } = pair();
    phone.want("Sale");
    const discover = normalizeDiscover(phone.stores.settings["discover"]);
    discover.saved[0]!.despite = { [phone.id("Sale")]: 128 };
    phone.stores.settings["discover"] = discover;
    settle(account, phone, mac);
    expect(mac.wanted()[0]?.despite).toEqual({ [mac.id("Sale")]: 128 });
  });

  it("shows the picture of the account, and never that of who was in before", () => {
    const { account, phone, mac } = pair();
    settle(account, phone, mac);
    phone.stores.settings["profile"] = { photo: "data:image/jpeg;base64,io" };
    const guest = new Device("guest", account);
    guest.stores.settings["profile"] = { photo: "data:image/jpeg;base64,altri" };
    settle(account, phone, mac, guest);
    expect(mac.stores.settings["profile"]).toEqual({ photo: "data:image/jpeg;base64,io" });
    mac.stores.settings["profile"] = { photo: "" };
    settle(account, mac, phone, guest);
    for (const device of [phone, guest])
      expect(device.stores.settings["profile"]).toEqual({ photo: "" });
  });

  it("keeps one entry when both devices recognise the same song", () => {
    const { account, phone, mac } = pair();
    phone.want("Luna");
    settle(account, phone, mac);
    for (const device of [phone, mac]) {
      const discover = normalizeDiscover(device.stores.settings["discover"]);
      Object.assign(discover.saved[0]!, { id: 42, title: "Luna piena", looked: true });
      device.stores.settings["discover"] = discover;
    }
    settle(account, phone, mac);
    expect(phone.wanted().map((s) => [s.id, s.title])).toEqual([[42, "Luna piena"]]);
    expect(mac.wanted()).toHaveLength(1);
  });
});
