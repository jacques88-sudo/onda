import { EQ_BANDS, type SoundSettings } from "@/lib/settings";

interface Graph {
  first: HTMLAudioElement | undefined;
  context: AudioContext;
  filters: BiquadFilterNode[];
  compressor: DynamicsCompressorNode;
  normalize: boolean | null;
}

let graph: Graph | null = null;

function build(players: HTMLAudioElement[]): Graph | null {
  const Context =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Context) return null;
  const context = new Context();
  const filters = EQ_BANDS.map((frequency, i) => {
    const filter = context.createBiquadFilter();
    filter.type = i === 0 ? "lowshelf" : i === EQ_BANDS.length - 1 ? "highshelf" : "peaking";
    filter.frequency.value = frequency;
    filter.Q.value = 1;
    return filter;
  });
  // Both decks go through the same equalizer.
  const [head] = filters;
  for (const player of players)
    context.createMediaElementSource(player).connect(head ?? context.destination);
  filters.forEach((filter, i) => filters[i - 1]?.connect(filter));
  const compressor = context.createDynamicsCompressor();
  compressor.threshold.value = -24;
  compressor.knee.value = 30;
  compressor.ratio.value = 4;
  compressor.attack.value = 0.003;
  compressor.release.value = 0.25;
  return { first: players[0], context, filters, compressor, normalize: null };
}

/**
 * Applies the equalizer and the loudness levelling to the player. The sound is
 * routed through the browser's audio engine only once one of them is turned on,
 * so a listener who never uses them keeps plain playback.
 */
export function applySound(players: HTMLAudioElement[], sound: SoundSettings): boolean {
  if (!graph || graph.first !== players[0]) {
    if (!sound.eq && !sound.normalize) return true;
    try {
      graph = build(players);
    } catch {
      graph = null;
    }
    if (!graph) return false;
    if (players.some((player) => !player.paused))
      void graph.context.resume().catch(() => undefined);
  }
  graph.filters.forEach((filter, i) => {
    filter.gain.value = sound.eq ? (sound.gains[i] ?? 0) : 0;
  });
  if (graph.normalize !== sound.normalize) {
    const last = graph.filters[graph.filters.length - 1];
    if (last) {
      last.disconnect();
      graph.compressor.disconnect();
      if (sound.normalize) {
        last.connect(graph.compressor);
        graph.compressor.connect(graph.context.destination);
      } else {
        last.connect(graph.context.destination);
      }
    }
    graph.normalize = sound.normalize;
  }
  return true;
}

/** Browsers pause the audio engine until the listener starts playback. */
export function resumeSound(): void {
  if (graph && graph.context.state !== "running") {
    void graph.context.resume().catch(() => undefined);
  }
}
