/**
 * What of the sky is a function of time alone (DESIGN.md, Effects): how far each depth has
 * turned, when and where a star falls, and where the shadows of clouds lie by day. Nothing
 * here keeps anything, and every choice is seeded, so that the sky can be drawn at any
 * moment, the same each time (docs/ARCHITECTURE.md, The living sky).
 */
import { chance } from "./chance";

/** Seconds for one turn about the pole: far, middle, near. The near ones go a little faster. */
const TURN = [780, 720, 660] as const;

/** How far each depth shifts as the pointer crosses the window, or a finger does, px. */
export const SHIFT = [4, 10, 22] as const;

/** How far a depth has turned, in radians: against the clock, as the northern sky goes. */
export const angleOf = (depth: number, time: number) => -(2 * Math.PI * time) / TURN[depth];

/** Left, top, right, bottom, in CSS pixels of the sky. */
export type Box = readonly [number, number, number, number];

export type Fall = { start: number; x0: number; y0: number; x1: number; y1: number };

/** A star falls in each stretch of this many seconds, at a moment of its own. */
export const SLOT = 20;
/** And is gone this soon. */
const FALLS = 0.7;
/** It keeps this far from what it may not cross, and from the window's edge. */
const CLEAR = 14;
/** How much of its way the line it leaves is long. */
const TAIL = 0.55;

/** Whether the segment meets the box (Liang and Barsky). */
function meets(x0: number, y0: number, x1: number, y1: number, [left, top, right, bottom]: Box) {
  const [dx, dy] = [x1 - x0, y1 - y0];
  let from = 0;
  let to = 1;
  for (const [p, q] of [
    [-dx, x0 - left + CLEAR],
    [dx, right + CLEAR - x0],
    [-dy, y0 - top + CLEAR],
    [dy, bottom + CLEAR - y0],
  ]) {
    if (!p) {
      if (q < 0) return false;
    } else if (p < 0) from = Math.max(from, q / p);
    else to = Math.min(to, q / p);
  }
  return from <= to;
}

/** The star that falls in this stretch of time, or none where the window has no room for one. */
export function fallIn(slot: number, width: number, height: number, keep: readonly Box[]): Fall | null {
  const next = chance(9001 + slot * 7919);
  const start = slot * SLOT + 4 + next() * 8;
  const long = Math.min(210, Math.max(90, Math.min(width, height) * 0.28));
  for (let attempt = 0; attempt < 120; attempt++) {
    const slope = ((28 + next() * 34) * Math.PI) / 180;
    const way = next() < 0.5 ? -1 : 1;
    // Shorter where the longer ones found no room.
    const length = long * (0.75 + next() * 0.25) * (attempt < 40 ? 1 : attempt < 80 ? 0.65 : 0.45);
    const x0 = CLEAR + next() * (width - 2 * CLEAR);
    const y0 = CLEAR + next() * (height - 2 * CLEAR);
    const x1 = x0 + way * Math.cos(slope) * length;
    const y1 = y0 + Math.sin(slope) * length;
    if (x1 < CLEAR || x1 > width - CLEAR || y1 > height - CLEAR) continue;
    if (keep.some((box) => meets(x0, y0, x1, y1, box))) continue;
    return { start, x0, y0, x1, y1 };
  }
  return null;
}

export type Falling = { headX: number; headY: number; tailX: number; tailY: number; strength: number };

/** A falling star's place to be written into, so that a frame makes nothing new. */
export const aFalling = (): Falling => ({ headX: 0, headY: 0, tailX: 0, tailY: 0, strength: 0 });

/** Writes into `out` where the star of this way is at `time`; false when it is not in the air. */
export function falling(fall: Fall, time: number, out: Falling) {
  const share = (time - fall.start) / FALLS;
  if (share < 0 || share >= 1) return false;
  const tail = Math.max(0, share - TAIL);
  out.headX = fall.x0 + (fall.x1 - fall.x0) * share;
  out.headY = fall.y0 + (fall.y1 - fall.y0) * share;
  out.tailX = fall.x0 + (fall.x1 - fall.x0) * tail;
  out.tailY = fall.y0 + (fall.y1 - fall.y0) * tail;
  out.strength = Math.min(1, share / 0.15) * Math.min(1, (1 - share) / 0.45);
  return true;
}

export type Cloud = { x: number; y: number; rx: number; ry: number };

/** The two shadows, to be written into. */
export const twoClouds = (): Cloud[] => [0, 1].map(() => ({ x: 0, y: 0, rx: 0, ry: 0 }));

/** How fast a shadow crosses, px a second. */
const DRIFT = 20;

/** The two shadows of clouds at `time`: each crosses, stays away a while, and comes again. */
export function cloudsAt(time: number, width: number, height: number, out = twoClouds()): Cloud[] {
  const rx = Math.max(200, width * 0.34);
  const way = width + 2 * rx;
  const span = way * 1.5;
  for (let at = 0; at < 2; at++) {
    const cloud = out[at];
    // The first is half way over as the page arrives.
    cloud.x = ((time * DRIFT + way * 0.45 + (at * span) / 2) % span) - rx;
    // Held upright, the book takes the upper two thirds: both cross the sky below it.
    cloud.y = height * (height > width ? (at ? 0.86 : 0.66) : at ? 0.72 : 0.28);
    cloud.rx = rx * (at ? 0.8 : 1);
    cloud.ry = rx * (at ? 0.5 : 0.62);
  }
  return out;
}
