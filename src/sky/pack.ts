/**
 * The disc's marks (disc.ts) as the arrays the graphics card draws from, and the grain the
 * mist is made of. Plain arithmetic, the same every time: no graphics here (canvas.ts).
 */
import { chance } from "./chance";
import { INKS, type Mark } from "./disc";

/** Numbers to a vertex of a line: place, way to the side, which side, width, ink, depth. */
export const STROKE = 8;
/** Numbers to a dot: place, radius, seed, ink, depth. */
export const DOT = 6;
/** Numbers to a star: place, size, turn; shape, ink, depth, seed. */
export const STARS = 8;
/** The most tips a star has (scripts/draw-chart.mts), and how many shapes of star there are. */
const RAYS = 8;
const SHAPES = 3;

/** How far a corner may reach out, as a multiple of the line's half width. */
const MITRE = 2;

export type Packed = {
  vertices: Float32Array;
  indices: Uint32Array;
  dots: Float32Array;
  stars: Float32Array;
  /** Each shape of star: how long each ray is, how deep it is waisted, and how many points. */
  shapes: { rays: Float32Array; waist: Float32Array; points: Float32Array };
};

/** The points of a line with none said twice. */
function clean(points: number[]) {
  const made = [points[0], points[1]];
  for (let at = 2; at < points.length; at += 2) {
    const last = made.length;
    if (Math.hypot(points[at] - made[last - 2], points[at + 1] - made[last - 1]) > 0.01)
      made.push(points[at], points[at + 1]);
  }
  return made;
}

export function pack(marks: Mark[]): Packed {
  const vertices: number[] = [];
  const indices: number[] = [];
  const dots: number[] = [];
  const stars: number[] = [];
  const rays = new Float32Array(SHAPES * RAYS);
  const waist = new Float32Array(SHAPES);
  const count = new Float32Array(SHAPES);
  const seed = chance(1801);

  for (const mark of marks) {
    const ink = INKS.indexOf(mark.ink);
    if (mark.type === "dot") {
      dots.push(mark.x, mark.y, mark.r, seed(), ink, mark.depth);
      continue;
    }
    if (mark.type === "star") {
      const { points } = mark;
      const half = points.length / 4;
      // The waists stand evenly round the middle, so their mean is it.
      let x = 0;
      let y = 0;
      for (let at = 2; at < points.length; at += 4) {
        x += points[at] / half;
        y += points[at + 1] / half;
      }
      const reach = (at: number) => Math.hypot(points[at] - x, points[at + 1] - y);
      const size = reach(0);
      const shape = half >= 8 ? 0 : half >= 6 ? 1 : 2;
      if (!count[shape]) {
        count[shape] = half * 2;
        waist[shape] = reach(2) / size;
        for (let ray = 0; ray < half; ray++) rays[shape * RAYS + ray] = reach(ray * 4) / size;
      }
      stars.push(x, y, size, Math.atan2(points[1] - y, points[0] - x), shape, ink, mark.depth, seed());
      continue;
    }

    const points = clean(mark.points);
    const last = points.length / 2 - 1;
    if (last < 1) continue;
    const closed =
      last > 1 && Math.hypot(points[0] - points[last * 2], points[1] - points[last * 2 + 1]) < 0.05;
    const first = vertices.length / STROKE;
    /** The way to the side of the step from point `from`, of length 1. */
    const side = (from: number) => {
      const dx = points[from * 2 + 2] - points[from * 2];
      const dy = points[from * 2 + 3] - points[from * 2 + 1];
      const long = Math.hypot(dx, dy);
      return [-dy / long, dx / long];
    };
    for (let at = 0; at <= last; at++) {
      const before = at > 0 ? side(at - 1) : closed ? side(last - 1) : side(0);
      const after = at < last ? side(at) : closed ? side(0) : side(last - 1);
      let x = before[0] + after[0];
      let y = before[1] + after[1];
      const long = Math.hypot(x, y);
      if (long < 1e-3) [x, y] = before;
      else {
        // Longer at a corner by one over the cosine of half the turn, up to a point.
        const reach = Math.min(MITRE, 2 / long);
        x = (x / long) * reach;
        y = (y / long) * reach;
      }
      for (const way of [1, -1])
        vertices.push(points[at * 2], points[at * 2 + 1], x, y, way, mark.width, ink, mark.depth);
      if (at < last) {
        const v = first + at * 2;
        indices.push(v, v + 1, v + 2, v + 1, v + 3, v + 2);
      }
    }
  }

  return {
    vertices: new Float32Array(vertices),
    indices: new Uint32Array(indices),
    dots: new Float32Array(dots),
    stars: new Float32Array(stars),
    shapes: { rays, waist, points: count },
  };
}

/** A square of chance, four to a texel: the mist's shader reads its noise from it. */
export function grain(side: number) {
  const made = new Uint8Array(side * side * 4);
  const next = chance(4096);
  for (let at = 0; at < made.length; at++) made[at] = next() * 256;
  return made;
}

/**
 * Where the fine stars of the mist stand: how far round its band (radians), how far across it
 * (-1 to 1), and a seed. Scattered by chance, as stars are: any lattice shows as rows.
 */
export function stipple(count: number) {
  const made = new Float32Array(count * 3);
  const next = chance(271);
  for (let at = 0; at < count; at++) {
    made[at * 3] = next() * 2 * Math.PI;
    made[at * 3 + 1] = next() * 2 - 1;
    made[at * 3 + 2] = next();
  }
  return made;
}
