import { hasAudioName, mimeOf } from "@/lib/audio-types";
import { note } from "@/lib/diary";

/**
 * The Android app shows this same site and adds what a browser cannot do: reading the Music
 * folder with a permission given once, and playing with the screen off. All of it goes through
 * the small object below, which exists only inside that app.
 */
interface NativeBridge {
  canRead(): boolean;
  /** Shows Android's request; the answer comes back as an "onda:allowed" event. */
  askToRead(): void;
  /** Text sent here with "Condividi" from another app, once. Missing in the first version. */
  shared?(): string;
  /** True once, when Android closed the page while it was playing. Missing in the first versions. */
  wasPlaying?(): boolean;
  /** Whether music that Android starts again by itself is welcome. Missing in the first versions. */
  mayGoOn?(): boolean;
  /** The music stopped without anybody asking. Missing in the first versions. */
  stopped?(): void;
  /** Missing in the first versions. */
  version?(): string;
  phone?(): string;
  /** Whether the car can wake Onda up when it comes back. Missing in the first versions. */
  meetsCar?(): boolean;
  askForCar?(): void;
  /** Whether the phone was told to keep Onda still when out of sight. Missing in the first versions. */
  limited?(): boolean;
  openSettings?(): void;
  /** Where the sound comes out, as JSON. Missing in the first versions. */
  output?(): string;
  /** Offers to put the widget on the home screen. Missing in the first versions. */
  addWidget?(): void;
  /** The clock on the home screen: its songs as JSON, then the covers it says it lacks. */
  addClock?(): void;
  clockSongs?(json: string): string;
  clockCover?(cover: string, base64: string): void;
  /** Whether the clock comes over the locked screen, while there is music. */
  lockClock?(): boolean;
  setLockClock?(on: boolean): void;
  /** Keeps the screen on while the clock is open. Missing in the first versions. */
  awake?(on: boolean): void;
  /** A playlist with an icon on the home screen. Missing in the first versions. */
  takesIcons?(): boolean;
  addIcon?(list: string, name: string, base64: string): void;
  /** The playlist whose icon was touched, once; an "onda:open" event tells there is one. */
  opened?(): string;
  /** The computer with the music, as JSON, and songs taken from it. Missing in the first versions. */
  mac?(): string;
  macJoin?(address: string, user: string, password: string): boolean;
  macTake?(id: string, path: string, size: number): void;
  macStop?(): void;
  /** What the lock screen and the car show. */
  track(json: string): void;
  artwork(base64: string): void;
  state(state: string, position: number, duration: number, rate: number): void;
  /** Saves a file among the phone's downloads, a piece at a time. */
  saveOpen(name: string, type: string): boolean;
  saveWrite(base64: string): boolean;
  saveClose(whole: boolean): boolean;
}

declare global {
  interface Window {
    OndaNative?: NativeBridge;
    /** Called by the app when a button is pressed outside of it. */
    ondaMedia?: (action: string, value: number) => void;
    /** Called by the app with something worth remembering in the diary. */
    ondaNote?: (what: string) => void;
  }
}

const bridge = typeof window === "undefined" ? undefined : window.OndaNative;

/** True inside the Android app. */
export const isNative = bridge !== undefined;

/** Version of the Android app, or nothing in those that could not tell yet. */
export const appVersion = () => bridge?.version?.() ?? "";
/** Model and version of Android, for the diary. */
export const phoneName = () => bridge?.phone?.() ?? "";

const base = `${import.meta.env.BASE_URL}__onda/`;

/* ---------- the music folder ---------- */

interface Entry {
  path: string;
  size: number;
  modified: number;
}

const PIECE = 512 * 1024;
/** The latest pieces read: the tags of a file are asked for a few bytes at a time. */
const pieces = new Map<string, Promise<Uint8Array>>();
const KEPT = 16;

async function readRange(url: string, from: number, to: number): Promise<Uint8Array> {
  const answer = await fetch(`${url}?from=${from}&to=${to}`);
  if (!answer.ok) throw new DOMException("The file cannot be read", "NotReadableError");
  const bytes = new Uint8Array(await answer.arrayBuffer());
  if (bytes.length !== to - from) throw new DOMException("The file changed", "NotReadableError");
  return bytes;
}

function piece(url: string, version: number, n: number, size: number): Promise<Uint8Array> {
  const key = `${url} ${version} ${n}`;
  let bytes = pieces.get(key);
  if (bytes) pieces.delete(key);
  else {
    bytes = readRange(url, n * PIECE, Math.min((n + 1) * PIECE, size));
    bytes.catch(() => pieces.delete(key));
  }
  pieces.set(key, bytes);
  for (const old of pieces.keys()) {
    if (pieces.size <= KEPT) break;
    pieces.delete(old);
  }
  return bytes;
}

/** A file of the phone, read only where and when it is needed. */
export class NativeFile extends File {
  constructor(
    readonly url: string,
    name: string,
    modified: number,
    private readonly from: number,
    private readonly to: number,
    /** Size of the whole file, which this may be only a part of. */
    private readonly whole: number,
    type = mimeOf(name),
  ) {
    super([], name, { lastModified: modified, type });
  }

  override get size(): number {
    return this.to - this.from;
  }

  override slice(start = 0, end = this.size, type = ""): Blob {
    const at = (n: number) => Math.min(this.size, Math.max(0, n < 0 ? this.size + n : n));
    const from = this.from + at(start);
    const to = Math.max(from, this.from + at(end));
    return new NativeFile(this.url, this.name, this.lastModified, from, to, this.whole, type);
  }

  override async arrayBuffer(): Promise<ArrayBuffer> {
    const { from, to, url, whole } = this;
    const out = new Uint8Array(to - from);
    if (out.length > PIECE) {
      // Big reads happen once: they are not worth keeping.
      for (let at = from; at < to; at += PIECE * 4) {
        out.set(await readRange(url, at, Math.min(at + PIECE * 4, to)), at - from);
      }
      return out.buffer;
    }
    for (let n = Math.floor(from / PIECE); n * PIECE < to; n++) {
      const bytes = await piece(url, this.lastModified, n, whole);
      const start = Math.max(from, n * PIECE);
      const end = Math.min(to, n * PIECE + bytes.length);
      out.set(bytes.subarray(start - n * PIECE, end - n * PIECE), start - from);
    }
    return out.buffer;
  }

  override async text(): Promise<string> {
    return new TextDecoder().decode(await this.arrayBuffer());
  }

  override stream(): ReadableStream<Uint8Array<ArrayBuffer>> {
    let at = 0;
    return new ReadableStream({
      pull: async (controller) => {
        if (at >= this.size) return controller.close();
        const part = this.slice(at, at + PIECE);
        at += part.size;
        controller.enqueue(new Uint8Array(await part.arrayBuffer()));
      },
    });
  }
}

/** An address the player can open: the phone's own file in the app, a temporary one elsewhere. */
export function playableUrl(blob: Blob): string {
  return blob instanceof NativeFile ? blob.url : URL.createObjectURL(blob);
}

const addressOf = (path: string) =>
  `${base}file/${path.split("/").map(encodeURIComponent).join("/")}`;

let list: Promise<Map<string, Entry>> | undefined;

function entries(): Promise<Map<string, Entry>> {
  list ??= (async () => {
    const answer = await fetch(`${base}music`);
    if (!answer.ok) throw new DOMException("The folder cannot be read", "NotReadableError");
    const found = (await answer.json()) as Entry[];
    return new Map(found.map((entry) => [entry.path, entry]));
  })();
  list.catch(() => (list = undefined));
  return list;
}

/** Forgets what the folder held, so the next look sees the files as they are now. */
export const forgetNativeFiles = () => (list = undefined);

interface NativeFsFile {
  kind: "file";
  name: string;
  getFile(): Promise<File>;
}

function handleOf({ path, size, modified }: Entry): NativeFsFile {
  return {
    kind: "file",
    // From the top folder the whole path stands in for the name: there is nothing to walk.
    name: path,
    getFile: async () =>
      new NativeFile(
        addressOf(path),
        path.slice(path.lastIndexOf("/") + 1),
        modified,
        0,
        size,
        size,
      ),
  };
}

let answering: Promise<boolean> | undefined;
/** Asks for the permission once, even if several parts of the app want it together. */
function ask(): Promise<boolean> {
  answering ??= new Promise<boolean>((resolve) => {
    const onAnswer = (event: Event) => {
      window.removeEventListener("onda:allowed", onAnswer);
      answering = undefined;
      forgetNativeFiles();
      resolve((event as CustomEvent<boolean>).detail);
    };
    window.addEventListener("onda:allowed", onAnswer);
    bridge?.askToRead();
  });
  return answering;
}

/** The phone's Music folder, with the same shape as a folder opened in the browser. */
export class NativeDir {
  readonly kind = "directory";
  readonly name: string = "Music";
  constructor(private readonly prefix = "") {}

  async *values(): AsyncGenerator<NativeFsFile> {
    forgetNativeFiles();
    for (const entry of (await entries()).values()) {
      if (hasAudioName(entry.path)) yield handleOf(entry);
    }
  }
  async getDirectoryHandle(name: string): Promise<NativeDir> {
    return new NativeDir(`${this.prefix}${name}/`);
  }
  async getFileHandle(name: string): Promise<NativeFsFile> {
    const entry = (await entries()).get(this.prefix + name);
    if (!entry) throw new DOMException("No such file", "NotFoundError");
    return handleOf(entry);
  }
  async queryPermission(): Promise<PermissionState> {
    return bridge?.canRead() ? "granted" : "prompt";
  }
  async requestPermission(): Promise<PermissionState> {
    return bridge?.canRead() || (await ask()) ? "granted" : "denied";
  }
}

/* ---------- the music on the listener's computer ---------- */

/** Whether this app can take songs from a computer. */
export const takesFromMac = bridge?.mac !== undefined;
export const macAbout = () => bridge?.mac?.() ?? "";
export const macJoin = (address: string, user: string, password: string) =>
  bridge?.macJoin?.(address, user, password) ?? false;
export const macTake = (id: string, path: string, size: number) =>
  bridge?.macTake?.(id, path, size);
export const macStop = () => bridge?.macStop?.();
export const macUrl = (what: string) => `${base}mac/${what}`;

/* ---------- songs shared from other apps ---------- */

/** What another app has just sent, if anything. */
export const takeShared = () => bridge?.shared?.() ?? "";
/** True when "Condividi" of other apps can bring songs here. */
export const canReceive = bridge?.shared !== undefined;

/** The page of a song on Shazam or Spotify, which a browser would not let another site read. */
export async function readSongPage(url: string): Promise<string> {
  if (!canReceive) return "";
  const answer = await fetch(`${base}page?url=${encodeURIComponent(url)}`);
  return answer.ok ? answer.text() : "";
}

/* ---------- lock screen, headphones and car ---------- */

/** Whether the page was closed in the middle of a song, and should go on with it. */
export const wasPlaying = () => bridge?.wasPlaying?.() ?? false;
/** False after a call that ended away from the car: Android would go on from the phone itself. */
export const mayGoOn = () => bridge?.mayGoOn?.() ?? true;
/** Asks the app to start the music again if the phone turns out to be silent. */
export const tellStopped = () => bridge?.stopped?.();

/** Undefined where Onda cannot be woken up by the car: in a browser, or in an old app. */
export const meetsCar = () => bridge?.meetsCar?.();
export const askForCar = () => bridge?.askForCar?.();

/** With "Con restrizioni" for the battery, Android silences Onda when the screen is off. */
export const batteryLimited = () => bridge?.limited?.() ?? false;
export const openAppSettings = () => bridge?.openSettings?.();

/** Where the sound comes out now; it changes with an "onda:output" event. */
export const currentOutput = () => bridge?.output?.() ?? "";

export const hasWidget = bridge?.addWidget !== undefined;
export const addWidget = () => bridge?.addWidget?.();

export const hasClockWidget = bridge?.addClock !== undefined;
export const addClock = () => bridge?.addClock?.();
/** Missing outside the app, where the browser is asked instead. */
export const hasLockClock = bridge?.setLockClock !== undefined;
export const lockClock = () => bridge?.lockClock?.() ?? false;
export const setLockClock = (on: boolean) => bridge?.setLockClock?.(on);
export const keepAwake = bridge?.awake && ((on: boolean) => bridge.awake?.(on));
/** Hands the songs over, then only the covers the phone does not have yet. */
export async function giveClock(
  songs: readonly { cover: string }[],
  picture: (cover: string) => Promise<Blob | null>,
): Promise<void> {
  const lacks = JSON.parse(bridge?.clockSongs?.(JSON.stringify(songs)) ?? "[]") as string[];
  for (const cover of lacks) {
    const found = await picture(cover);
    if (found) bridge?.clockCover?.(cover, await toBase64(found));
  }
  if (lacks.length > 0) bridge?.clockCover?.("", "");
}

/** Whether the home screen of this phone can hold the icon of a playlist. */
export const takesIcons = bridge?.takesIcons?.() ?? false;
export const takeOpened = () => bridge?.opened?.() ?? "";
export async function addIcon(list: string, name: string, picture: Blob): Promise<void> {
  bridge?.addIcon?.(list, name, await toBase64(picture));
}

async function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.onerror = () => reject(reader.error ?? new Error("read"));
    reader.readAsDataURL(blob);
  });
}

/** Stands in for `navigator.mediaSession`, which the web view of Android does not have. */
class NativeMediaSession {
  private handlers = new Map<string, MediaSessionActionHandler>();
  private shown: MediaMetadata | null = null;
  private playing: MediaSessionPlaybackState = "none";
  private place: MediaPositionState = {};
  private art = "";

  constructor(private readonly native: NativeBridge) {
    window.ondaMedia = (action, value) => {
      const name = action as MediaSessionAction;
      this.handlers.get(name)?.({
        action: name,
        ...(name === "seekto" ? { seekTime: value } : {}),
      });
    };
  }

  setActionHandler(action: string, handler: MediaSessionActionHandler | null): void {
    if (handler) this.handlers.set(action, handler);
    else this.handlers.delete(action);
  }

  get metadata(): MediaMetadata | null {
    return this.shown;
  }
  set metadata(value: MediaMetadata | null) {
    this.shown = value;
    this.native.track(
      value ? JSON.stringify({ title: value.title, artist: value.artist, album: value.album }) : "",
    );
    const src = value?.artwork.at(-1)?.src ?? "";
    if (src === this.art) return;
    this.art = src;
    if (!src) {
      this.native.artwork("");
      return;
    }
    void fetch(src)
      .then((answer) => answer.blob())
      .then(toBase64)
      .catch(() => "")
      .then((data) => this.art === src && this.native.artwork(data));
  }

  get playbackState(): MediaSessionPlaybackState {
    return this.playing;
  }
  set playbackState(value: MediaSessionPlaybackState) {
    this.playing = value;
    this.tell();
  }

  setPositionState(state: MediaPositionState = {}): void {
    this.place = state;
    this.tell();
  }

  private tell(): void {
    const { position = 0, duration = 0, playbackRate = 1 } = this.place;
    this.native.state(this.playing, position, duration, playbackRate);
  }
}

if (bridge) {
  window.ondaNote = note;
  Object.defineProperty(navigator, "mediaSession", {
    configurable: true,
    value: new NativeMediaSession(bridge),
  });
  // Only the fields read above matter.
  if (!("MediaMetadata" in window)) {
    Object.defineProperty(window, "MediaMetadata", {
      configurable: true,
      value: class {
        title = "";
        artist = "";
        album = "";
        artwork: MediaImage[] = [];
        constructor(init: MediaMetadataInit = {}) {
          Object.assign(this, init);
        }
      },
    });
  }
}

/* ---------- saving a file ---------- */

/** Puts a file among the phone's downloads. A web view cannot download by itself. */
export async function saveToDownloads(blob: Blob, name: string): Promise<void> {
  if (!bridge) return;
  const step = 3 * 256 * 1024;
  let whole = bridge.saveOpen(name, blob.type || "application/zip");
  for (let at = 0; whole && at < blob.size; at += step) {
    whole = bridge.saveWrite(await toBase64(blob.slice(at, at + step)));
  }
  if (!bridge.saveClose(whole) || !whole) throw new Error("not saved");
}
