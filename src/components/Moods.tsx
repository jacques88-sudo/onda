import { Brain, Dumbbell, Leaf, PartyPopper } from "lucide-react";
import { toast } from "sonner";

import { usePlayer } from "@/components/player/PlayerProvider";
import { heardOf, isHeard } from "@/lib/hear";
import { MOODS, moodSongs, type MoodId } from "@/lib/moods";
import type { Track } from "@/lib/music";

const ICONS = { party: PartyPopper, relax: Leaf, workout: Dumbbell, focus: Brain };

/** One touch, and music of the library for that moment goes on without an end. */
export function Moods({ tracks }: { tracks: readonly Track[] }) {
  const player = usePlayer();
  const start = (mood: MoodId) => {
    const more = (had: ReadonlySet<string>, library: readonly Track[]) =>
      moodSongs(mood, library, had, heardOf);
    const list = more(new Set(), tracks);
    if (list.length === 0) return;
    player.playTracks(list, 0, { shuffle: false, more });
    const heard = tracks.filter(isHeard).length;
    toast.success(`${MOODS[mood]}: musica tua, senza fine`, {
      id: "mood",
      ...(heard < tracks.length * 0.8
        ? {
            description: `Onda ha ascoltato ${heard} brani su ${tracks.length}: più ne ascolta, meglio sceglie.`,
          }
        : {}),
    });
  };
  return (
    <ul className="mood-grid">
      {(Object.keys(MOODS) as MoodId[]).map((mood) => {
        const Icon = ICONS[mood];
        return (
          <li key={mood}>
            <button
              type="button"
              className="mood-card"
              data-mood={mood}
              onClick={() => start(mood)}
            >
              <Icon aria-hidden /> <span>{MOODS[mood]}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
