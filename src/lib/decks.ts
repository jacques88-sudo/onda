import { playableUrl } from "@/lib/native";

/**
 * Two players side by side, as a DJ has two decks. While one plays, the other keeps the next
 * track (or the one under the finger) open and ready, so a change starts at once and two tracks
 * can overlap.
 */

interface Deck {
  audio: HTMLAudioElement;
  /** The track opened here. */
  id: string | null;
  url: string | null;
  /** Settles when the file is in the player. */
  ready: Promise<void>;
  /** The file is in the player: it can start at once. */
  loaded: boolean;
  failed: boolean;
  /** How far the volume is open for this track, and how far the overlap opens it. */
  level: number;
  fade: number;
}

export type OpenFile = () => Promise<Blob>;
type Listener = (audio: HTMLAudioElement, type: string) => void;

/** Seconds of the end that go under the start of the next track when no fade is chosen. */
const SEAM = 0.12;

/** The most the volume moves at once while a song plays. */
const STEP = 0.01;

function turnTo(deck: Deck, fade: number): void {
  deck.fade = fade;
  deck.audio.volume = Math.min(1, Math.max(0, fade * deck.level));
}

/** How loud the ending and the starting track are, from 0 to 1 through their overlap. */
export function overlapVolumes(progress: number): { out: number; in: number } {
  const p = Math.min(1, Math.max(0, progress));
  return { out: Math.cos((p * Math.PI) / 2), in: Math.sin((p * Math.PI) / 2) };
}

/** Seconds before the end at which the next track comes in. Short tracks are not faded. */
export function overlapLength(duration: number, fade: number): number {
  if (!Number.isFinite(duration) || duration <= 1) return 0;
  return fade > 0 && duration >= fade * 3 ? fade : SEAM;
}

export class Decks {
  private decks: [Deck, Deck];
  private active: 0 | 1 = 0;
  /** The track that is ending under the one that has just started. */
  private tail: { deck: Deck; length: number; since: number } | null = null;
  private swaps = new Set<Listener>();
  /** Whether the listener wants sound, even while the file is still being opened. */
  wanted = false;
  /** How far to open the volume for a track, from 0 to 1. */
  levelOf: (id: string) => number = () => 1;

  constructor(first: HTMLAudioElement, second: HTMLAudioElement) {
    const deck = (audio: HTMLAudioElement): Deck => ({
      audio,
      id: null,
      url: null,
      ready: Promise.resolve(),
      loaded: false,
      failed: false,
      level: 1,
      fade: 1,
    });
    this.decks = [deck(first), deck(second)];
  }

  private get now(): Deck {
    return this.decks[this.active];
  }
  private get other(): Deck {
    return this.decks[this.active === 0 ? 1 : 0];
  }
  /** The player being heard, or the one about to be. */
  get audio(): HTMLAudioElement {
    return this.now.audio;
  }
  get elements(): HTMLAudioElement[] {
    return this.decks.map((deck) => deck.audio);
  }
  /** The player being heard has lost its sound for good: only opening the track again helps. */
  get broken(): boolean {
    return this.now.failed || this.now.audio.error !== null;
  }
  get overlapping(): boolean {
    return this.tail !== null;
  }
  /** The track kept ready on the silent deck. */
  get readyId(): string | null {
    return this.other.id;
  }

  /** Follows the events of whichever deck is being heard; "swap" tells that it changed. */
  listen(types: readonly string[], listener: Listener): () => void {
    const onEvent = (event: Event) => {
      if (event.target === this.audio) listener(this.audio, event.type);
    };
    for (const audio of this.elements) types.forEach((t) => audio.addEventListener(t, onEvent));
    if (types.includes("swap")) this.swaps.add(listener);
    return () => {
      for (const audio of this.elements)
        types.forEach((t) => audio.removeEventListener(t, onEvent));
      this.swaps.delete(listener);
    };
  }

  private fill(deck: Deck, id: string, open: OpenFile): void {
    deck.id = id;
    deck.failed = false;
    deck.loaded = false;
    const ready = open().then(
      (blob) => {
        if (deck.ready !== ready) return;
        const old = deck.url;
        deck.url = playableUrl(blob);
        deck.audio.src = deck.url;
        deck.loaded = true;
        if (old) URL.revokeObjectURL(old);
      },
      (error: unknown) => {
        if (deck.ready === ready) deck.failed = true;
        throw error;
      },
    );
    deck.ready = ready;
    // Whoever starts the track hears about the failure; getting ready early stays silent.
    ready.catch(() => undefined);
  }

  private empty(deck: Deck): void {
    deck.audio.pause();
    deck.id = null;
    deck.loaded = false;
    deck.ready = Promise.resolve();
    if (!deck.url) return;
    deck.audio.removeAttribute("src");
    deck.audio.load();
    URL.revokeObjectURL(deck.url);
    deck.url = null;
  }

  /** Opens a track on the silent deck, unless that one is still finishing its own. */
  prepare(id: string, open: OpenFile): void {
    const { other } = this;
    if (this.tail || this.now.id === id) return;
    if (other.id === id && !other.failed && !other.audio.error) return;
    this.fill(this.other, id, open);
  }

  /** Puts a track on, over the end of the last one when `overlap` seconds are given. */
  async start(
    id: string,
    open: OpenFile,
    { play, at = 0, overlap = 0 }: { play: boolean; at?: number; overlap?: number },
  ): Promise<void> {
    this.cutTail();
    this.wanted = play;
    const usable = (deck: Deck) => deck.id === id && !deck.failed && !deck.audio.error;
    const last = this.now;
    if (usable(last)) {
      if (last.loaded) last.audio.currentTime = 0;
    } else {
      const next = this.other;
      next.level = this.levelOf(id);
      if (!usable(next)) this.fill(next, id, open);
      this.active = this.active === 0 ? 1 : 0;
      if (overlap > 0 && !last.audio.paused) {
        this.tail = { deck: last, length: overlap, since: performance.now() };
        turnTo(next, overlap > SEAM ? 0 : 1);
      } else {
        last.audio.pause();
        turnTo(next, 1);
      }
      if (next.loaded && next.audio.readyState > 0) next.audio.currentTime = 0;
      this.swaps.forEach((listener) => listener(next.audio, "swap"));
    }
    const deck = this.now;
    // A file that is already in place starts within the tap itself.
    if (!deck.loaded) await deck.ready;
    if (this.now !== deck || deck.id !== id) return;
    if (at > 0) await this.startFrom(deck, at);
    if (this.now === deck && deck.id === id && this.wanted) await deck.audio.play();
  }

  private startFrom(deck: Deck, at: number): Promise<void> {
    return new Promise((done) => {
      const go = () => {
        const { duration } = deck.audio;
        deck.audio.currentTime = Number.isFinite(duration) ? Math.min(at, duration - 1) : at;
        done();
      };
      if (deck.audio.readyState > 0) go();
      else {
        deck.audio.addEventListener("loadedmetadata", go, { once: true });
        deck.audio.addEventListener("error", () => done(), { once: true });
      }
    });
  }

  /** Gives up on the player being heard: the next start opens the track again. */
  drop(): void {
    this.now.failed = true;
  }

  async play(): Promise<void> {
    this.wanted = true;
    // Still opening: the sound starts by itself as soon as the file is there.
    if (!this.now.loaded) return;
    if (this.tail) void this.tail.deck.audio.play().catch(() => undefined);
    await this.audio.play();
  }

  pause(): void {
    this.wanted = false;
    this.tail?.deck.audio.pause();
    this.audio.pause();
  }

  seek(seconds: number): void {
    this.cutTail();
    this.audio.currentTime = Math.max(0, seconds);
  }

  stop(): void {
    this.cutTail();
    this.wanted = false;
    this.decks.forEach((deck) => this.empty(deck));
  }

  /** A song measured while it plays gets to its volume little by little. */
  private settle(): void {
    const { now } = this;
    if (now.id === null) return;
    const away = this.levelOf(now.id) - now.level;
    if (Math.abs(away) < 0.001) return;
    now.level += Math.sign(away) * Math.min(STEP, Math.abs(away));
    turnTo(now, now.fade);
  }

  private cutTail(): void {
    if (!this.tail) return;
    this.tail.deck.audio.pause();
    turnTo(this.tail.deck, 1);
    this.tail = null;
    turnTo(this.now, 1);
  }

  /** Moves an overlap on; called many times a second. */
  blend(): void {
    this.settle();
    if (!this.tail) return;
    const { deck, length, since } = this.tail;
    const { audio } = deck;
    const left = audio.ended ? 0 : audio.duration - audio.currentTime;
    if (length <= SEAM) {
      if (left <= 0.01 || performance.now() - since > 600) this.cutTail();
      return;
    }
    const progress = 1 - left / length;
    if (progress >= 1 || !Number.isFinite(progress)) {
      this.cutTail();
      return;
    }
    const volumes = overlapVolumes(progress);
    turnTo(deck, volumes.out);
    turnTo(this.now, volumes.in);
  }
}
