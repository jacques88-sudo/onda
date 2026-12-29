import { Plus } from "lucide-react";
import { useId, useMemo, useRef, useState, type CSSProperties, type PointerEvent } from "react";

import { SpineCanvas } from "@/components/shelf/SpineCanvas";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { useCoverUrl } from "@/hooks/use-library";
import { hashOf } from "@/hooks/use-spine";
import type { Standing } from "@/lib/shelf";
import {
  clearBackground,
  css,
  EVEN,
  keepHue,
  plainInk,
  readBackground,
  type Lettering,
  type Rgb,
  type SpineCut,
} from "@/lib/spine";
import { LETTERED } from "@/lib/spine-paint";

/** A frame on the cover, in parts of its side. */
interface Frame {
  x: number;
  y: number;
  w: number;
  h: number;
}
interface Piece extends Lettering {
  back: Rgb;
  /** Whether only the letters are left, without what is behind them. */
  cleared: boolean;
}

const TALL = 96;
const MOST = 3;

/** Takes the framed part of the cover, with or without what is behind the letters. */
function cutOut(img: HTMLImageElement, frame: Frame, clear: boolean | null): Piece | null {
  const [w, h] = [frame.w * img.naturalWidth, frame.h * img.naturalHeight];
  if (w < 6 || h < 4) return null;
  const canvas = document.createElement("canvas");
  canvas.height = TALL;
  canvas.width = Math.max(8, Math.min(1600, Math.round((TALL * w) / h)));
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return null;
  context.imageSmoothingQuality = "high";
  const { width, height } = canvas;
  const [x, y] = [frame.x * img.naturalWidth, frame.y * img.naturalHeight];
  context.drawImage(img, x, y, w, h, 0, 0, width, height);
  const picture = context.getImageData(0, 0, width, height);
  const { color, spread } = readBackground(picture.data, width, height);
  let cleared = clear !== false;
  if (cleared && spread <= EVEN) clearBackground(picture.data, color, spread);
  else if (cleared && !keepHue(picture.data)) {
    // Nothing tells the letters from the photo: only asked for, it is done as well as it can be.
    cleared = clear === true;
    if (cleared) clearBackground(picture.data, color, Math.min(spread, 90));
  }
  if (cleared) context.putImageData(picture, 0, 0);
  return { src: canvas.toDataURL("image/webp", 0.9), ratio: width / height, back: color, cleared };
}

/** Frames the lettering on a cover with a finger, to have the very same on the spine. */
export function SpineCutter({
  album,
  cut,
  onSave,
  onClose,
}: {
  album: Standing;
  cut: SpineCut | undefined;
  /** Null takes the lettering away. */
  onSave: (cut: SpineCut | null) => void;
  onClose: () => void;
}) {
  const url = useCoverUrl(album.coverId);
  const img = useRef<HTMLImageElement>(null);
  const from = useRef<{ x: number; y: number } | null>(null);
  const [frame, setFrame] = useState<Frame | null>(null);
  const [done, setDone] = useState<Piece[]>([]);
  const [piece, setPiece] = useState<Piece | null>(null);
  const clearId = useId();

  const at = (event: PointerEvent<HTMLElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const inside = (value: number) => Math.min(1, Math.max(0, value));
    return {
      x: inside((event.clientX - box.left) / box.width),
      y: inside((event.clientY - box.top) / box.height),
    };
  };
  const take = (now: Frame | null, cleared: boolean | null) =>
    setPiece(now && img.current ? cutOut(img.current, now, cleared) : null);
  function move(event: PointerEvent<HTMLElement>) {
    if (!from.current) return;
    const { x, y } = at(event);
    const { x: x0, y: y0 } = from.current;
    setFrame({ x: Math.min(x, x0), y: Math.min(y, y0), w: Math.abs(x - x0), h: Math.abs(y - y0) });
  }
  function lift() {
    if (!from.current) return;
    from.current = null;
    take(frame, null);
  }

  const pieces = useMemo(() => (piece ? [...done, piece] : done), [piece, done]);
  const shown = pieces.length > 0 ? pieces : cut?.pieces;
  const back = pieces[0]?.back;
  const colors = back
    ? { back: css(back), ink: css(plainInk(back)) }
    : { back: cut?.back ?? "var(--muted)", ink: cut?.ink ?? "var(--muted-foreground)" };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Scritta sul dorso</DialogTitle>
          <DialogDescription>
            Passa il dito sulla copertina, da un angolo all'altro della scritta.
          </DialogDescription>
        </DialogHeader>
        <div className="flex items-start justify-center gap-4">
          <div
            className="cutter-cover"
            onPointerDown={(event) => {
              event.currentTarget.setPointerCapture(event.pointerId);
              from.current = at(event);
              setPiece(null);
              setFrame({ ...from.current, w: 0, h: 0 });
            }}
            onPointerMove={move}
            onPointerUp={lift}
            onPointerCancel={lift}
          >
            {url && (
              <img ref={img} src={url} alt={`Copertina di ${album.name}`} draggable={false} />
            )}
            {frame && (
              <span
                aria-hidden
                className="cutter-frame"
                style={{
                  left: `${frame.x * 100}%`,
                  top: `${frame.y * 100}%`,
                  width: `${frame.w * 100}%`,
                  height: `${frame.h * 100}%`,
                }}
              />
            )}
          </div>
          <span
            className="spine cutter-spine"
            role="img"
            aria-label="Come viene il dorso"
            style={{ "--card": colors.back } as CSSProperties}
          >
            <SpineCanvas
              width={LETTERED}
              height={256}
              look={{
                seed: hashOf(album.key),
                colors,
                artist: album.artist,
                name: album.name,
                pieces: shown,
              }}
            />
          </span>
        </div>
        {piece && (
          <>
            <div className="flex min-h-11 items-center gap-3">
              <Checkbox
                id={clearId}
                className="size-6"
                checked={piece.cleared}
                onCheckedChange={(value) => {
                  take(frame, value === true);
                }}
              />
              <Label htmlFor={clearId} className="flex-1 leading-snug">
                Tieni solo le lettere, senza lo sfondo
              </Label>
            </div>
            {pieces.length < MOST && (
              <Button
                type="button"
                variant="secondary"
                className="h-11 rounded-full"
                onClick={() => {
                  setDone(pieces);
                  setPiece(null);
                  setFrame(null);
                }}
              >
                <Plus /> Aggiungi un'altra scritta
              </Button>
            )}
          </>
        )}
        <Button
          type="button"
          className="h-12 rounded-full"
          disabled={pieces.length === 0}
          onClick={() =>
            onSave({ ...colors, pieces: pieces.map(({ src, ratio }) => ({ src, ratio })) })
          }
        >
          Metti sul dorso
        </Button>
        {cut && (
          <Button
            type="button"
            variant="ghost"
            className="h-11 rounded-full"
            onClick={() => onSave(null)}
          >
            Togli la scritta
          </Button>
        )}
      </DialogContent>
    </Dialog>
  );
}
