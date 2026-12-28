/** Pictures drawn once for the shelf of spines: the vinyl and the worn card of the sleeves. */

/** Always the same scratches: a sleeve does not age between two visits. */
function dice(seed: number) {
  let h = seed;
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function draw(width: number, height: number, paint: (g: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const g = canvas.getContext("2d");
  if (!g) return "none";
  paint(g);
  return `url(${canvas.toDataURL("image/webp", 0.92)})`;
}

const TURN = Math.PI * 2;
let vinyl: string | undefined;
/** Grooves, gaps between the songs and still reflections, as under a lamp. */
export const vinylPicture = () =>
  (vinyl ??= draw(640, 640, (g) => {
    const roll = dice(4);
    const ring = (r: number, style: string, width: number) => {
      g.strokeStyle = style;
      g.lineWidth = width;
      g.beginPath();
      g.arc(0, 0, r, 0, TURN);
      g.stroke();
    };
    g.translate(320, 320);
    g.fillStyle = "#0c0c0e";
    g.beginPath();
    g.arc(0, 0, 318, 0, TURN);
    g.fill();
    for (let r = 118; r < 308; r += 1.5) ring(r, `rgba(255,255,255,${0.02 + roll() * 0.075})`, 0.8);
    for (const r of [160, 196, 238, 275]) ring(r, "#050506", 4);
    const light = g.createConicGradient(0, 0, 0);
    for (const [at, a] of [
      [0, 0.09],
      [0.05, 0.17],
      [0.1, 0.27],
      [0.16, 0.1],
      [0.24, 0],
      [0.45, 0],
      [0.53, 0.1],
      [0.6, 0.24],
      [0.67, 0.08],
      [0.76, 0],
      [0.88, 0.01],
      [1, 0.09],
    ] as const)
      light.addColorStop(at, `rgba(255,255,255,${a})`);
    g.globalCompositeOperation = "lighter";
    g.fillStyle = light;
    g.beginPath();
    g.arc(0, 0, 308, 0, TURN);
    g.moveTo(118, 0);
    g.arc(0, 0, 118, 0, TURN);
    g.fill("evenodd");
    g.globalCompositeOperation = "source-over";
    ring(316, "#ffffff38", 1.5);
  }));

let card: string | undefined;
/** The grain of the card and the small marks of use. */
export const cardPicture = () =>
  (card ??= draw(192, 512, (g) => {
    const roll = dice(9);
    const grain = g.createImageData(192, 512);
    for (let i = 0; i < grain.data.length; i += 4) {
      grain.data.fill(roll() > 0.5 ? 255 : 0, i, i + 3);
      grain.data[i + 3] = roll() * 20;
    }
    g.putImageData(grain, 0, 0);
    for (let i = 0; i < 150; i++) {
      g.strokeStyle = `rgba(255,255,255,${0.05 + roll() * 0.2})`;
      g.lineWidth = 0.4 + roll() * 0.7;
      const [x, y] = [roll() * 192, roll() * 512];
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + roll() * 3 - 1.5, y + 4 + roll() * 34);
      g.stroke();
    }
  }));
