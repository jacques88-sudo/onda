import type { Lettering } from "@/lib/spine";

/** Room for lettering along a spine, without its year. */
const LONG = 156;

/** Lettering that lies along the spine, read from top to bottom. */
export function Lying({
  piece,
  thick,
  onBroken,
}: {
  piece: Lettering;
  thick: number;
  onBroken?: () => void;
}) {
  const long = thick * piece.ratio;
  return (
    <span className="spine-lying" style={{ width: thick, height: long }}>
      <img
        src={piece.src}
        alt=""
        referrerPolicy="no-referrer"
        style={{ width: long, height: thick }}
        onError={onBroken}
      />
    </span>
  );
}

/** The lettering framed on the cover, as large as it fits. */
export function CutLettering({ pieces }: { pieces: Lettering[] }) {
  const long = pieces.reduce((sum, { ratio }) => sum + ratio, 0);
  const thick = Math.min(20, (LONG - (pieces.length - 1) * 8) / long);
  return pieces.map((piece, i) => <Lying key={i} piece={piece} thick={thick} />);
}
