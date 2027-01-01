import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";

import { Dial, Hand } from "@/components/ClockFace";
import { Cover } from "@/components/Cover";
import { usePlayer } from "@/components/player/PlayerProvider";
import { useTracks } from "@/hooks/use-library";
import { clockSongs, nextSong, songAt, timeLabel } from "@/lib/clock";
import { clockWindow, onClockWindow } from "@/lib/clock-window";
import { albumOf, artistOf } from "@/lib/music";

/**
 * The same record as on the home screen of the phone, in a window above the others: the song being
 * heard, or the one that says what time it is, or the next that will.
 */
export function ClockWindow() {
  const shown = useSyncExternalStore(onClockWindow, clockWindow);
  return shown && createPortal(<Record home={shown} />, shown.document.body);
}

/** Between two songs the music stops for a moment: not enough to go back to the clock. */
function useSteady(playing: boolean): boolean {
  const [steady, setSteady] = useState(playing);
  useEffect(() => {
    if (playing) {
      setSteady(true);
      return;
    }
    const timer = setTimeout(() => setSteady(false), 1500);
    return () => clearTimeout(timer);
  }, [playing]);
  return steady;
}

function Record({ home }: { home: Window }) {
  const { tracks } = useTracks();
  const songs = useMemo(() => clockSongs(tracks), [tracks]);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    // A timer of that window: those of Onda slow down when it is hidden.
    const timer = home.setInterval(() => setNow(new Date()), 1000);
    return () => home.clearInterval(timer);
  }, [home]);

  const { current, playing } = usePlayer();
  const heard = useSteady(playing) ? current : null;
  const singing = songAt(songs, now);
  const song = singing ?? nextSong(songs, now, false)?.song;
  const track = heard ?? song?.track;
  const minutes = now.getHours() * 60 + now.getMinutes() + now.getSeconds() / 60;
  return (
    <button
      type="button"
      className="ck-mini"
      aria-label={`Sono le ${timeLabel(Math.floor(minutes))}. Apri Onda`}
      onClick={() => window.focus()}
    >
      <span className="ck-clock">
        <span className="ck-wax" />
        <span className="ck-label">
          {track && (
            <Cover
              key={track.id}
              coverId={track.cover_id}
              seed={albumOf(track)}
              priority
              round
              person={false}
              className="size-full"
            />
          )}
        </span>
        <svg viewBox="0 0 400 400" aria-hidden="true" fill="none">
          <Dial few />
          <g transform={`rotate(${(minutes / 2) % 360} 200 200)`}>
            <Hand path="M200 200V112" width={13} edge={9} />
          </g>
          <g transform={`rotate(${(minutes * 6) % 360} 200 200)`}>
            <Hand path="M200 200V52" width={8} edge={9} />
          </g>
          <circle cx="200" cy="200" r="10" fill="var(--ck-hand)" />
        </svg>
      </span>
      <span className="ck-names">
        <b>{track ? track.title : "Orologio musicale"}</b>
        <span>
          {heard
            ? artistOf(heard)
            : song
              ? `${singing ? `“${song.words}”` : `alle ${timeLabel(song.minute)}`}, ${artistOf(song.track)}`
              : "Nessuna canzone dice l'ora"}
        </span>
      </span>
    </button>
  );
}
