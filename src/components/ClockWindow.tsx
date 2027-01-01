import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";

import { Dial, Hand } from "@/components/ClockFace";
import { Cover } from "@/components/Cover";
import { useTracks } from "@/hooks/use-library";
import { clockSongs, nextSong, songAt, timeLabel } from "@/lib/clock";
import { clockWindow, onClockWindow } from "@/lib/clock-window";
import { albumOf, artistOf } from "@/lib/music";

/** The same record as on the home screen of the phone, in a window above the others. */
export function ClockWindow() {
  const shown = useSyncExternalStore(onClockWindow, clockWindow);
  return shown && createPortal(<Record home={shown} />, shown.document.body);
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

  const singing = songAt(songs, now);
  const song = singing ?? nextSong(songs, now, false)?.song;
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
          {song && (
            <Cover
              key={song.track.id}
              coverId={song.track.cover_id}
              seed={albumOf(song.track)}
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
            <Hand path="M200 200V112" width={13} />
          </g>
          <g transform={`rotate(${(minutes * 6) % 360} 200 200)`}>
            <Hand path="M200 200V52" width={8} />
          </g>
          <circle cx="200" cy="200" r="10" fill="var(--ck-hand)" />
        </svg>
      </span>
      <span className="ck-names">
        <b>{song ? song.track.title : "Orologio musicale"}</b>
        <span>
          {song
            ? `${singing ? `“${song.words}”` : `alle ${timeLabel(song.minute)}`}, ${artistOf(song.track)}`
            : "Nessuna canzone dice l'ora"}
        </span>
      </span>
    </button>
  );
}
