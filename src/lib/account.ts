import type { SupabaseClient } from "@supabase/supabase-js";
import type { QueryClient } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";

import { changeShared, timesWritten } from "@/lib/db";
import {
  ACCOUNT_SYNC,
  exchange,
  PARTS,
  readState,
  SHARED_SETTINGS,
  type Exchange,
  type Incoming,
  type Part,
  type Shared,
  type SyncState,
} from "@/lib/sync";

/**
 * The account is optional: it keeps playlists, likes, artists, "Da avere" and listens the same on
 * the devices of one person. Without it, or without a connection, everything works as before.
 *
 * Address and key are public by design: the rows are guarded by the rules of the database, in
 * supabase/migrations.
 */
const URL = "https://dlmjhciaxkbwlshzscaz.supabase.co";
const KEY = "sb_publishable_7iH6WP8Ut-3PDsibO-x5yA_AUF7Pe5u";

const TABLE = "shared_parts";
/** The library of Supabase keeps the session here; loaded only for those who have one. */
const SESSION = "onda-account";
const EMAIL = "onda-account-email";

export interface AccountView {
  /** "password": arrived from the message to choose a new one. */
  status: "out" | "in" | "password";
  email: string;
  busy: boolean;
  /** When everything was last found the same, or 0. */
  last: number;
  /** Why the last attempt failed. */
  problem: "" | "offline" | "expired" | "failed";
}

const remembered = () => {
  try {
    return localStorage.getItem(SESSION) ? (localStorage.getItem(EMAIL) ?? "") : null;
  } catch {
    return null;
  }
};
const recovering = /[#&?]type=recovery\b/.test(globalThis.location?.hash ?? "");
const known = remembered();
let view: AccountView = {
  status: known === null ? "out" : "in",
  email: known ?? "",
  busy: false,
  last: 0,
  problem: "",
};
const watchers = new Set<() => void>();
function show(patch: Partial<AccountView>) {
  view = { ...view, ...patch };
  watchers.forEach((tell) => tell());
}
const watch = (tell: () => void) => {
  watchers.add(tell);
  return () => void watchers.delete(tell);
};
export const useAccount = (): AccountView => useSyncExternalStore(watch, () => view);

let client: Promise<SupabaseClient> | undefined;
let leaving = false;
function connect(): Promise<SupabaseClient> {
  client ??= import("@supabase/supabase-js").then(
    ({ createClient }) => {
      const made = createClient(URL, KEY, { auth: { storageKey: SESSION } });
      made.auth.onAuthStateChange((event, session) => {
        if (event === "PASSWORD_RECOVERY") {
          localStorage.setItem(EMAIL, session?.user.email ?? "");
          show({ status: "password", email: session?.user.email ?? "", problem: "" });
        }
        if (event === "SIGNED_OUT") {
          localStorage.removeItem(EMAIL);
          show({ status: "out", email: "", problem: leaving ? "" : "expired" });
        }
      });
      return made;
    },
    (error: unknown) => {
      client = undefined;
      throw error;
    },
  );
  return client;
}

/* ---------- entering and leaving ---------- */

/** Something to tell the listener, already in words. */
export class AccountError extends Error {}

function explain(error: {
  code?: string | undefined;
  status?: number | undefined;
  message: string;
}) {
  if (error.code === "invalid_credentials") return "Email o password non corrette.";
  if (error.code === "weak_password") return "Password troppo semplice: scegline una più lunga.";
  if (error.code === "same_password") return "È la password di prima: scegline una nuova.";
  if (error.code === "email_address_invalid") return "Questa email non sembra giusta.";
  if (error.code === "email_not_confirmed")
    return "Prima apri il messaggio di conferma che hai ricevuto per email.";
  if (error.status === 429) return "Troppi tentativi. Aspetta qualche minuto e riprova.";
  if (error.message.includes("saving new user") || error.code === "signup_disabled")
    return "Questa email non è ancora autorizzata a creare un account.";
  if (!error.status) return "Non riesco a collegarmi. Controlla internet e riprova.";
  return "Non ha funzionato. Riprova tra poco.";
}

function entered(email: string) {
  localStorage.setItem(EMAIL, email);
  show({ status: "in", email, problem: "", last: 0 });
  void syncNow();
}

export async function signIn(email: string, password: string): Promise<void> {
  const { auth } = await connect();
  const { data, error } = await auth.signInWithPassword({ email, password });
  if (error) throw new AccountError(explain(error));
  entered(data.user.email ?? email);
}

export async function signUp(email: string, password: string): Promise<void> {
  const { auth } = await connect();
  const { data, error } = await auth.signUp({ email, password });
  if (error?.code === "user_already_exists")
    throw new AccountError("Questa email ha già un account: tocca Entra.");
  if (error) throw new AccountError(explain(error));
  if (data.session) entered(email);
  // The database vouches for the emails it knows, but only from the next step.
  else await signIn(email, password);
}

export async function forgotPassword(email: string): Promise<void> {
  const { auth } = await connect();
  const { error } = await auth.resetPasswordForEmail(email, {
    redirectTo: `${location.origin}${import.meta.env.BASE_URL}settings`,
  });
  if (error) throw new AccountError(explain(error));
}

export async function choosePassword(password: string): Promise<void> {
  const { auth } = await connect();
  const { data, error } = await auth.updateUser({ password });
  if (error) throw new AccountError(explain(error));
  entered(data.user.email ?? view.email);
}

/** Leaves the account on this device only. What is here stays, and so does what is online. */
export async function signOut(): Promise<void> {
  leaving = true;
  try {
    const { auth } = await connect();
    await auth.signOut({ scope: "local" });
  } finally {
    leaving = false;
  }
}

/** The database as seen by whoever is in; null without an account or a connection. */
export async function onlineAccount(): Promise<SupabaseClient | null> {
  if (view.status !== "in" || !navigator.onLine) return null;
  const online = await connect();
  const { data } = await online.auth.getSession();
  return data.session ? online : null;
}

/* ---------- the exchange ---------- */

let queries: QueryClient | null = null;
/** Settings the listener may write while the exchange does, and the parts that depend on them. */
const LISTS: Partial<Record<string, Part>> = {
  discover: "wanted",
  "smart-playlists": "playlists",
  "playlist-folders": "playlists",
  "loved-artists": "artists",
  profile: "profile",
};

/** Brings this device in step, and gives what is to be sent. */
async function receive(user: string, incoming: Incoming): Promise<Exchange> {
  const writes = () => Object.keys(LISTS).map(timesWritten);
  const before = writes();
  let old: SyncState | undefined;
  const done = await changeShared(SHARED_SETTINGS, (stores) => {
    old = readState(stores.settings[ACCOUNT_SYNC], user);
    return exchange(stores, old, incoming);
  });
  // A list chosen by the listener at that very moment has been written over the new one. Going
  // back to what was agreed before, the next round puts the two together.
  const now = writes();
  const late = Object.keys(LISTS).filter((_, i) => before[i] !== now[i]);
  if (late.length > 0) {
    const parts = new Set(late.map((key) => LISTS[key]!));
    await changeState(user, (state) => {
      const base = { ...state.base };
      for (const part of parts) {
        delete base[part];
        if (old?.base[part]) Object.assign(base, { [part]: old.base[part] });
      }
      return { ...state, base };
    });
    return receive(user, {});
  }

  const { changes } = done;
  // At once, or the next choice would start from the old list.
  for (const [key, value] of Object.entries(changes.settings))
    if (key !== ACCOUNT_SYNC) queries?.setQueryData(["settings", key], value);
  const changed = [
    ...(changes.tracks.length > 0 ? ["tracks"] : []),
    ...(changes.playlists.length + changes.gonePlaylists.length > 0 ? ["playlists"] : []),
    ...(changes.plays.length > 0 ? ["plays"] : []),
    ...(changes.history ? ["history"] : []),
  ];
  await Promise.all(changed.map((key) => queries?.invalidateQueries({ queryKey: [key] })));
  return done;
}

const changeState = (user: string, edit: (state: SyncState) => SyncState) =>
  changeShared([ACCOUNT_SYNC], (stores) => ({
    changes: {
      tracks: [],
      playlists: [],
      gonePlaylists: [],
      plays: [],
      history: null,
      settings: { [ACCOUNT_SYNC]: edit(readState(stores.settings[ACCOUNT_SYNC], user)) },
    },
  }));

/** Writes one part, unless another device did in the meantime. Gives the new version, or null. */
async function send(
  online: SupabaseClient,
  part: Part,
  version: number,
  value: Shared[Part],
): Promise<number | null> {
  const row = { part, version: version + 1, data: JSON.stringify(value) };
  if (version === 0) {
    const { error } = await online.from(TABLE).insert(row);
    if (error?.code === "23505") return null;
    if (error) throw error;
    return row.version;
  }
  const { data, error } = await online
    .from(TABLE)
    .update(row)
    .eq("part", part)
    .eq("version", version)
    .select("version");
  if (error) throw error;
  return data.length > 0 ? row.version : null;
}

class SignedOut extends Error {}

/** One round. False when another device was writing too, and it has to be done again. */
async function round(): Promise<boolean> {
  const online = await connect();
  const { data: who, error: refused } = await online.auth.getSession();
  if (refused) throw refused;
  if (!who.session) throw new SignedOut();
  const user = who.session.user.id;

  const { data: rows, error } = await online.from(TABLE).select("part, version");
  if (error) throw error;
  const versions = new Map(
    (rows as { part: Part; version: number }[]).map((r) => [r.part, r.version]),
  );
  let mine: SyncState["versions"] = {};
  await changeShared([ACCOUNT_SYNC], (stores) => {
    mine = readState(stores.settings[ACCOUNT_SYNC], user).versions;
    return {
      changes: {
        tracks: [],
        playlists: [],
        gonePlaylists: [],
        plays: [],
        history: null,
        settings: {},
      },
    };
  });
  const incoming: Incoming = {};
  const wanted: Part[] = [];
  for (const part of PARTS) {
    const version = versions.get(part) ?? 0;
    if (mine[part] === version) continue;
    if (version === 0) incoming[part] = { version, data: null };
    else wanted.push(part);
  }
  if (wanted.length > 0) {
    const { data: full, error: missed } = await online
      .from(TABLE)
      .select("part, version, data")
      .in("part", wanted);
    if (missed) throw missed;
    for (const row of full as { part: Part; version: number; data: string }[])
      incoming[row.part] = { version: row.version, data: JSON.parse(row.data) as unknown };
  }

  const { outgoing, state } = await receive(user, incoming);
  let agreed = true;
  for (const part of PARTS) {
    const value = outgoing[part];
    if (value === undefined) continue;
    const from = state.versions[part] ?? 0;
    const version = await send(online, part, from, value);
    if (version === null) {
      agreed = false;
      continue;
    }
    await changeState(user, (now) =>
      now.versions[part] === from
        ? {
            ...now,
            base: { ...now.base, [part]: value },
            versions: { ...now.versions, [part]: version },
          }
        : now,
    );
  }
  return agreed;
}

let running: Promise<void> | null = null;
let again = false;

/** Makes this device and the account the same. Asked while it is at it, it goes round once more. */
export function syncNow(): Promise<void> {
  if (view.status !== "in") return Promise.resolve();
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    show({ busy: true });
    try {
      let tries = 0;
      do {
        again = false;
        if (!(await round())) again = true;
      } while (again && ++tries < 5);
      show({ last: Date.now(), problem: "" });
    } catch (error) {
      // Nothing is lost: what changed here is still here, and goes the next time.
      if (view.status === "in") {
        const lost = error instanceof SignedOut && navigator.onLine;
        show({ problem: lost ? "expired" : navigator.onLine ? "failed" : "offline" });
      }
    } finally {
      running = null;
      show({ busy: false });
    }
  })();
  return running;
}

/** After a change here: a moment later, so that several in a row travel together. */
const SOON = 4000;
/** While Onda is being looked at it asks what the other device did. */
const EVERY = 60_000;
const WATCHED = new Set(["tracks", "playlists", "plays", "settings"]);

/** Kept running by the frame of the app. */
export function followAccount(client: QueryClient): () => void {
  queries = client;
  if (recovering) void connect().catch(() => undefined);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const soon = () => {
    if (view.status !== "in") return;
    clearTimeout(timer);
    timer = setTimeout(() => void syncNow(), SOON);
  };
  const look = () => {
    if (!document.hidden && navigator.onLine) void syncNow();
  };
  look();
  const stop = client.getQueryCache().subscribe((event) => {
    if (event.type !== "updated" || event.action.type !== "success") return;
    if (WATCHED.has(String(event.query.queryKey[0]))) soon();
  });
  const every = setInterval(look, EVERY);
  window.addEventListener("online", look);
  document.addEventListener("visibilitychange", look);
  return () => {
    stop();
    clearTimeout(timer);
    clearInterval(every);
    window.removeEventListener("online", look);
    document.removeEventListener("visibilitychange", look);
  };
}
