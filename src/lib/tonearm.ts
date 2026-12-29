/**
 * Where the arm of the turntable points, in the measures of its drawing: 1000 by 730, the pivot
 * top right and the record on the left. Angles grow as the needle goes towards the label.
 */
const PIVOT = { x: 857, y: 150 };
const CENTRE = { x: 380, y: 363 };
const LENGTH = 462;
/** The needle sits a little to the side of the line of the arm. */
const TIP = Math.atan2(-6, LENGTH);
/** Distance of the needle from the centre at the first and at the last second. */
const OUTER = 292;
const INNER = 208;
/** Straight down, beside the record. */
const REST = Math.PI / 2 + 0.03;

const apart = Math.hypot(CENTRE.x - PIVOT.x, CENTRE.y - PIVOT.y);
const toCentre = Math.atan2(CENTRE.y - PIVOT.y, CENTRE.x - PIVOT.x);

const angleOf = (radius: number) =>
  toCentre -
  Math.acos((apart * apart + LENGTH * LENGTH - radius * radius) / (2 * apart * LENGTH)) -
  TIP;
const radiusOf = (angle: number) =>
  Math.sqrt(
    apart * apart + LENGTH * LENGTH - 2 * apart * LENGTH * Math.cos(toCentre - angle - TIP),
  );

/** The angle of the arm when this much of the song, from 0 to 1, has been played. */
export const angleAt = (played: number) =>
  angleOf(OUTER - (OUTER - INNER) * Math.min(1, Math.max(0, played)));

/** How much of the song is under the needle, from 0 to 1; null off the record. */
export function playedAt(angle: number): number | null {
  const radius = radiusOf(angle);
  if (radius > OUTER + 22) return null;
  return Math.min(1, Math.max(0, (OUTER - radius) / (OUTER - INNER)));
}

/** As far as a hand can take it. */
export const clampAngle = (angle: number) => Math.min(angleOf(INNER), Math.max(REST - 0.02, angle));

export interface ArmState {
  angle: number;
  /** 1 lifted, 0 on the record. */
  up: number;
  moving: boolean;
}

/**
 * Moves the arm on by `ms`: it follows the song with the needle down, but for a longer way it is
 * lifted, carried and put down. True once there is nothing left to do.
 */
export function stepArm(state: ArmState, target: number, playing: boolean, ms: number): boolean {
  const away = target - state.angle;
  if (Math.abs(away) > 0.012) state.moving = true;
  if (state.moving) {
    if (state.up < 1) state.up = Math.min(1, state.up + ms / 180);
    else {
      const pace = Math.max(Math.abs(away) * (1 - Math.exp(-ms / 130)), ms * 0.00012);
      if (pace >= Math.abs(away)) {
        state.angle = target;
        state.moving = false;
      } else state.angle += Math.sign(away) * pace;
    }
    return false;
  }
  state.angle = target;
  const goal = playing ? 0 : 1;
  const way = ms / 300;
  state.up = goal > state.up ? Math.min(1, state.up + way) : Math.max(goal, state.up - way);
  return state.up === goal;
}
