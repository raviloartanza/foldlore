/**
 * The chart's path data as points, for the canvas that draws it moving (disc.ts). It reads the
 * commands the chart is written in (scripts/draw-chart.mts) and no others.
 */

/** How many numbers each command takes. */
const TAKES: Record<string, number> = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, A: 7, Z: 0 };

/** The longest step along a curve, in chart units: about 3 px on a laptop. */
const STEP = 5;

const steps = (length: number) => Math.min(96, Math.max(4, Math.ceil(length / STEP)));

/** A curve by its control points, one after another: a quadratic has three, a cubic four. */
function curve(out: number[], points: number[]) {
  let length = 0;
  for (let at = 2; at < points.length; at += 2)
    length += Math.hypot(points[at] - points[at - 2], points[at + 1] - points[at - 1]);
  const count = steps(length);
  const last = points.length / 2 - 1;
  for (let i = 1; i <= count; i++) {
    const t = i / count;
    const at = points.slice();
    for (let level = last; level > 0; level--)
      for (let j = 0; j < level * 2; j++) at[j] += (at[j + 2] - at[j]) * t;
    out.push(at[0], at[1]);
  }
}

/** An arc given by its end, as SVG has it (the specification's F.6.5). */
function arc(
  out: number[],
  [x1, y1]: number[],
  [rx0, ry0, turn, large, sweep, x2, y2]: number[],
) {
  let rx = Math.abs(rx0);
  let ry = Math.abs(ry0);
  if (!rx || !ry) return void out.push(x2, y2);
  const [cos, sin] = [Math.cos((turn * Math.PI) / 180), Math.sin((turn * Math.PI) / 180)];
  const [dx, dy] = [(x1 - x2) / 2, (y1 - y2) / 2];
  const [px, py] = [cos * dx + sin * dy, -sin * dx + cos * dy];
  const grow = Math.sqrt((px * px) / (rx * rx) + (py * py) / (ry * ry));
  if (grow > 1) [rx, ry] = [rx * grow, ry * grow];
  const over = rx * rx * ry * ry - rx * rx * py * py - ry * ry * px * px;
  const under = rx * rx * py * py + ry * ry * px * px;
  const side = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, over / under));
  const [cx0, cy0] = [(side * rx * py) / ry, (-side * ry * px) / rx];
  const cx = cos * cx0 - sin * cy0 + (x1 + x2) / 2;
  const cy = sin * cx0 + cos * cy0 + (y1 + y2) / 2;
  const angle = (ux: number, uy: number) => Math.atan2(uy, ux);
  const from = angle((px - cx0) / rx, (py - cy0) / ry);
  let by = angle((-px - cx0) / rx, (-py - cy0) / ry) - from;
  if (sweep && by < 0) by += 2 * Math.PI;
  if (!sweep && by > 0) by -= 2 * Math.PI;
  const count = Math.max(12, steps(Math.abs(by) * Math.max(rx, ry)));
  for (let i = 1; i < count; i++) {
    const a = from + (by * i) / count;
    const [ex, ey] = [rx * Math.cos(a), ry * Math.sin(a)];
    out.push(cos * ex - sin * ey + cx, sin * ex + cos * ey + cy);
  }
  out.push(x2, y2);
}

/** Each stroke of the pen as its points, x and y in turn. */
export function subpaths(d: string): number[][] {
  const made: number[][] = [];
  let points: number[] = [];
  let [x, y, startX, startY] = [0, 0, 0, 0];
  /** After a shape is closed, the next command goes on from its start in a stroke of its own. */
  let closed = false;
  /** The second control of the cubic just drawn, which a smooth one mirrors. */
  let control: number[] | null = null;
  const lift = () => {
    if (points.length > 2) made.push(points);
    points = [];
  };
  for (const [, command, rest] of d.matchAll(/([a-zA-Z])([^a-zA-Z]*)/g)) {
    const upper = command.toUpperCase();
    const size = TAKES[upper];
    const numbers = (rest.match(/-?(?:\d+\.?\d*|\.\d+)/g) ?? []).map(Number);
    if (size === undefined || (size ? !numbers.length || numbers.length % size : numbers.length))
      throw new Error(`cannot read ${command}${rest}`);
    if (upper === "Z") {
      points.push(startX, startY);
      [x, y] = [startX, startY];
      closed = true;
      continue;
    }
    const relative = command !== upper;
    for (let at = 0; at < numbers.length; at += size) {
      const step = numbers.slice(at, at + size);
      // The pairs after a move's first are lines.
      const act = upper === "M" && at > 0 ? "L" : upper;
      if (relative) {
        if (act === "H") step[0] += x;
        else if (act === "V") step[0] += y;
        else if (act === "A") [step[5], step[6]] = [step[5] + x, step[6] + y];
        else for (let i = 0; i < step.length; i += 2) [step[i], step[i + 1]] = [step[i] + x, step[i + 1] + y];
      }
      if (act === "M") {
        control = null;
        lift();
        closed = false;
        [x, y] = [startX, startY] = [step[0], step[1]];
        points.push(x, y);
        continue;
      }
      if (closed) {
        lift();
        points.push(x, y);
        closed = false;
      }
      if (act === "L") points.push(step[0], step[1]);
      else if (act === "H") points.push(step[0], y);
      else if (act === "V") points.push(x, step[0]);
      else if (act === "A") arc(points, [x, y], step);
      else if (act === "S") curve(points, [x, y, ...(control ? [2 * x - control[0], 2 * y - control[1]] : [x, y]), ...step]);
      else curve(points, [x, y, ...step]);
      control = act === "C" ? [step[2], step[3]] : act === "S" ? [step[0], step[1]] : null;
      const last = points.length;
      [x, y] = [points[last - 2], points[last - 1]];
    }
  }
  lift();
  return made;
}
