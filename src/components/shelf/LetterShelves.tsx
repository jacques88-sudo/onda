import { useNavigate, useSearch } from "@tanstack/react-router";
import { ChevronsUp } from "lucide-react";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent,
} from "react";

import { usePlayer } from "@/components/player/PlayerProvider";
import { LetterShelf } from "@/components/shelf/LetterShelf";
import { LETTERS } from "@/lib/music";
import { sectionId, type Disc } from "@/lib/shelf";

/** One shelf under the other, a letter each, with the column of letters at the side. */
export function LetterShelves({
  letters,
  playingDisc,
  playing,
}: {
  letters: Map<string, Disc[]>;
  playingDisc: string | null;
  playing: boolean;
}) {
  const { disc } = useSearch({ from: "/albums/" });
  const navigate = useNavigate({ from: "/albums/" });
  const [open, setOpen] = useState<string | null>(disc ?? null);
  // The record just put back keeps its cover while it goes back among the others.
  const [closing, setClosing] = useState<string | null>(null);
  const openNow = useRef(open);

  const turn = useCallback(
    (id: string | null) => {
      setClosing(openNow.current);
      openNow.current = id;
      setOpen(id);
      void navigate({
        to: ".",
        search: id ? { disc: id } : {},
        replace: true,
        resetScroll: false,
      });
    },
    [navigate],
  );

  // Coming back from an album or an artist: show the shelf it was taken from.
  const placed = useRef(false);
  useLayoutEffect(() => {
    if (placed.current) return;
    placed.current = true;
    const from = [...letters].find(([, discs]) => discs.some((disc) => disc.id === open));
    if (from) document.getElementById(sectionId(from[0]))?.scrollIntoView({ block: "center" });
  }, [letters, open]);

  return (
    <>
      <div
        className="beside-rail"
        onKeyDown={(event) => {
          if (event.key === "Escape" && open) turn(null);
        }}
      >
        {LETTERS.map((letter) => {
          const discs = letters.get(letter);
          if (!discs) return null;
          const has = (id: string | null) => id !== null && discs.some((disc) => disc.id === id);
          return (
            <LetterShelf
              key={letter}
              letter={letter}
              discs={discs}
              open={has(open) ? open : null}
              closing={has(closing) ? closing : null}
              playingDisc={has(playingDisc) ? playingDisc : null}
              playing={has(playingDisc) && playing}
              onTurn={turn}
            />
          );
        })}
      </div>
      <LetterRail letters={letters} />
    </>
  );
}

/** Touch a letter, or slide along them, to jump to its shelf. */
function LetterRail({ letters }: { letters: Map<string, Disc[]> }) {
  const { current } = usePlayer();
  const rail = useRef<HTMLElement>(null);
  const [here, setHere] = useState<string | null>(null);
  const [held, setHeld] = useState<string | null>(null);

  // Mark the letter of the shelf at the top of the screen.
  useEffect(() => {
    let frame = 0;
    const look = () => {
      frame = 0;
      let found: string | null = null;
      for (const node of document.querySelectorAll<HTMLElement>(".letter-shelf")) {
        if (node.getBoundingClientRect().top > 160) break;
        found = node.dataset["letter"] ?? null;
      }
      setHere(found);
    };
    const onScroll = () => {
      frame ||= requestAnimationFrame(look);
    };
    look();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll);
    };
  }, [letters]);

  /** A letter without records leads to the next one that has some. */
  function jump(index: number) {
    if (index < 0) {
      window.scrollTo({ top: 0, behavior: "instant" });
      return;
    }
    const target =
      LETTERS.slice(index).find((l) => letters.has(l)) ?? LETTERS.findLast((l) => letters.has(l));
    if (target) document.getElementById(sectionId(target))?.scrollIntoView({ behavior: "instant" });
  }

  function follow(event: PointerEvent<HTMLElement>) {
    const box = rail.current?.getBoundingClientRect();
    if (!box) return;
    const rows = LETTERS.length + 1;
    const at = Math.floor(((event.clientY - box.top) / box.height) * rows);
    const index = Math.max(0, Math.min(rows - 1, at)) - 1;
    const letter = index < 0 ? "↑" : (LETTERS[index] ?? null);
    if (letter === held) return;
    setHeld(letter);
    jump(index);
  }

  return (
    <>
      <nav
        ref={rail}
        aria-label="Vai alla lettera"
        className="letter-rail"
        style={{ "--rail-player": current ? "var(--player-h)" : "0px" } as CSSProperties}
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId);
          follow(event);
        }}
        onPointerMove={(event) => {
          if (held !== null) follow(event);
        }}
        onPointerUp={() => setHeld(null)}
        onPointerCancel={() => setHeld(null)}
      >
        <button type="button" aria-label="Torna in cima" onClick={() => jump(-1)}>
          <ChevronsUp aria-hidden />
        </button>
        {LETTERS.map((letter, i) => (
          <button
            key={letter}
            type="button"
            data-here={letter === here}
            data-empty={!letters.has(letter)}
            onClick={() => jump(i)}
          >
            {letter}
          </button>
        ))}
      </nav>
      {held !== null && (
        <div aria-hidden className="letter-bubble">
          {held}
        </div>
      )}
    </>
  );
}
