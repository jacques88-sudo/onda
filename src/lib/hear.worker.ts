import { analyse, type Sound } from "@/lib/hear-sound";

/** The sums are long: done here, they never make a page stumble. */
self.onmessage = ({ data }: MessageEvent<{ n: number; sound: Sound }>) =>
  self.postMessage({ n: data.n, heard: analyse(data.sound) });
