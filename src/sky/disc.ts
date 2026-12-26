/**
 * The chart as the canvas draws it (canvas.ts): read from the drawing the page was served
 * with, so that the two are one chart, made whole as a disc about its pole, so that nothing
 * empty ever turns into view, and packed for the graphics card.
 */
import { CHART_BOX } from "./chart-box";
import { subpaths } from "./path";

/** The colours of the plate, as the styles name them: `--sky-<ink>` (sky.css). */
export const INKS = [
  "line",
  "engraved",
  "dotted",
  "figure",
  "star",
  "faint",
  "rose",
  "verdigris",
  "ochre",
  "dusk",
] as const;
export type Ink = (typeof INKS)[number];

/** The engraved figures: a group of the drawing with this class is one, its stars with it. */
const FIGURES = ["quill", "lantern", "fish"] as const;
export type FigureName = (typeof FIGURES)[number];

/**
 * Where else on the disc each figure stands: turned so many degrees, clockwise, from where it
 * is drawn, so that one is always near the window. A new figure is its class in the drawing
 * (scripts/draw-chart.mts), its name above, and a line here.
 */
const ALSO_AT: Record<FigureName, number[]> = {
  quill: [145],
  lantern: [204, 284],
  fish: [140, 255],
};

/** The pole the sky turns about (scripts/draw-chart.mts). */
export const POLE = [170, -610] as const;

/** Depths: far and middle and near (`SHIFT` and `TURN` in time.ts). */
const MIDDLE = 1;

type Placed = {
  ink: Ink;
  depth: number;
  figure?: FigureName;
  /** Circles and hour lines: the same all round, and never drawn a second time. */
  grid?: true;
};
export type Mark = Placed &
  (
    | { type: "line"; points: number[]; /** 0: one px on every screen. */ width: number }
    | { type: "dot"; x: number; y: number; r: number }
    | { type: "star"; points: number[] }
  );

// ——— Reading ———

/** a, b, c, d, e, f as CSS and SVG write a matrix. */
type Matrix = [number, number, number, number, number, number];
const SAME: Matrix = [1, 0, 0, 1, 0, 0];

const times = ([a, b, c, d, e, f]: Matrix, [g, h, i, j, k, l]: Matrix): Matrix => [
  a * g + c * h,
  b * g + d * h,
  a * i + c * j,
  b * i + d * j,
  a * k + c * l + e,
  b * k + d * l + f,
];

/** `translate`, `scale`, `rotate`, and `matrix`, one after another. */
function matrixOf(text: string): Matrix {
  let made = SAME;
  for (const [, name, list] of text.matchAll(/(\w+)\(([^)]*)\)/g)) {
    const n = (list.match(/-?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?/g) ?? []).map(Number);
    if (name === "translate") made = times(made, [1, 0, 0, 1, n[0], n[1] ?? 0]);
    else if (name === "scale") made = times(made, [n[0], 0, 0, n[1] ?? n[0], 0, 0]);
    else if (name === "rotate") {
      const [cos, sin] = [Math.cos((n[0] * Math.PI) / 180), Math.sin((n[0] * Math.PI) / 180)];
      made = times(made, [cos, sin, -sin, cos, 0, 0]);
    } else if (name === "matrix") made = times(made, n as Matrix);
  }
  return made;
}

const moved = ([a, b, c, d, e, f]: Matrix, points: number[]) => {
  const out = new Array<number>(points.length);
  for (let i = 0; i < points.length; i += 2) {
    out[i] = a * points[i] + c * points[i + 1] + e;
    out[i + 1] = b * points[i] + d * points[i + 1] + f;
  }
  return out;
};

const round = (cx: number, cy: number, r: number) => {
  // Fine enough that no side of it is a fifth of a px from the circle.
  const count = Math.max(24, Math.ceil((2 * Math.PI) / Math.sqrt(2 / r)));
  const points: number[] = [];
  for (let i = 0; i <= count; i++) {
    const a = (i / count) * 2 * Math.PI;
    points.push(cx + r * Math.cos(a), cy + r * Math.sin(a));
  }
  return points;
};

/** A dot at every `pace` along a line, as a dashed stroke with round ends has them. */
function along(points: number[], pace: number, each: (x: number, y: number) => void) {
  let next = 0;
  let gone = 0;
  for (let i = 2; i < points.length; i += 2) {
    const [x0, y0, x1, y1] = [points[i - 2], points[i - 1], points[i], points[i + 1]];
    const long = Math.hypot(x1 - x0, y1 - y0);
    for (; next <= gone + long; next += pace) {
      const t = long ? (next - gone) / long : 0;
      each(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t);
    }
    gone += long;
  }
}

/** One shape of the drawing, as marks. */
function shape(made: Mark[], element: Element, matrix: Matrix, classes: Set<string>, stroke: number, as: Omit<Placed, "ink">) {
  const size = Math.hypot(matrix[0], matrix[1]);
  const number = (name: string) => Number(element.getAttribute(name) ?? 0);
  const tint = INKS.find((ink) => classes.has(`t-${ink}`));
  const line = (points: number[], ink: Ink, width = 0) =>
    made.push({ type: "line", points: moved(matrix, points), width: width * size, ink, ...as });

  if (element.tagName === "circle") {
    const [cx, cy, r] = [number("cx"), number("cy"), number("r")];
    // Where the styles make a ring a hairline, that goes before its class: the drawing shows
    // no wash there (sky.css, the 1 px lines).
    if (!classes.has("k") && getComputedStyle(element).getPropertyValue("vector-effect") === "non-scaling-stroke")
      return line(round(cx, cy, r), "line");
    if (!classes.has("k")) return line(round(cx, cy, r), tint ?? "line", tint ? stroke : 0);
    // Ticks: short lines across the circle, one at every dash.
    const [dash, gap] = (element.getAttribute("stroke-dasharray") ?? "").split(" ").map(Number);
    const count = Math.round((2 * Math.PI * r) / (dash + gap));
    for (let i = 0; i < count; i++) {
      const from = (i * (dash + gap)) / r;
      // A tick is wider than it is long across the ring: a stub along the radius. A dash that
      // is longer than the ring is wide follows the ring, so that its long sides are smooth.
      if (dash <= stroke) {
        const [cos, sin] = [Math.cos(from + dash / 2 / r), Math.sin(from + dash / 2 / r)];
        const [inner, outer] = [r - stroke / 2, r + stroke / 2];
        line([cx + inner * cos, cy + inner * sin, cx + outer * cos, cy + outer * sin], "line", dash);
        continue;
      }
      const parts = Math.max(8, Math.ceil(dash / 10));
      const arc: number[] = [];
      for (let part = 0; part <= parts; part++) {
        const a = from + (dash * part) / parts / r;
        arc.push(cx + r * Math.cos(a), cy + r * Math.sin(a));
      }
      line(arc, "line", stroke);
    }
    return;
  }

  for (const points of subpaths(element.getAttribute("d") ?? "")) {
    // The pole's own star is drawn in outline, like the grid it stands in.
    if (as.grid) line(points, "line");
    else if (classes.has("s")) made.push({ type: "star", points: moved(matrix, points.slice(0, -2)), ink: "star", ...as });
    else if (classes.has("d")) {
      const [x, y] = moved(matrix, points.slice(0, 2));
      made.push({ type: "dot", x, y, r: (classes.has("d2") ? 3.2 : 2.2) * size, ink: "faint", ...as });
    } else if (classes.has("b"))
      along(moved(matrix, points), 11.1 * size, (x, y) => made.push({ type: "dot", x, y, r: 1.6 * size, ink: "dotted", ...as }));
    else if (tint) line(points, tint, stroke);
    else line(points, classes.has("f") ? "figure" : "engraved");
  }
}

/** The drawing's layers, far to near, as marks. What the styles hide is left out. */
export function readChart(layers: readonly Element[]): Mark[] {
  const made: Mark[] = [];
  const walk = (parent: Element, matrix: Matrix, as: Omit<Placed, "ink">, layer: Element) => {
    for (const element of parent.children) {
      if (element.tagName === "defs") continue;
      const style = getComputedStyle(element);
      if (style.display === "none") continue;
      // The styles move an engraving on some windows: what they say goes before the drawing.
      const own = (of: Element, computed = getComputedStyle(of).transform) =>
        matrixOf(computed && computed !== "none" ? computed : (of.getAttribute("transform") ?? ""));
      const next = times(matrix, own(element, style.transform));
      const classes = new Set(element.classList);
      if (element.tagName === "g") {
        const figure = FIGURES.find((name) => classes.has(name)) ?? (classes.has("ph") ? "quill" : as.figure);
        const grid = as.grid ?? (classes.has("l") || classes.has("r") ? true : undefined);
        walk(element, next, { depth: figure ? MIDDLE : as.depth, figure, grid }, layer);
        continue;
      }
      let drawn: Element = element;
      let placed = next;
      if (element.tagName === "use") {
        const target = layer.querySelector(element.getAttribute("href")!);
        if (!target) continue;
        drawn = target;
        placed = times(next, own(target));
        for (const name of target.classList) classes.add(name);
      }
      shape(made, drawn, placed, classes, Number(element.getAttribute("stroke-width") ?? 0), as);
    }
  };
  layers.forEach((layer, depth) => walk(layer, SAME, { depth }, layer));
  return made;
}

// ——— The whole disc ———

/** A mark turned about the pole. */
function turned(mark: Mark, degrees: number): Mark {
  const [cos, sin] = [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)];
  const [x, y] = POLE;
  const turn: Matrix = [cos, sin, -sin, cos, x - cos * x + sin * y, y - sin * x - cos * y];
  if (mark.type !== "dot") return { ...mark, points: moved(turn, mark.points) };
  const [tx, ty] = moved(turn, [mark.x, mark.y]);
  return { ...mark, x: tx, y: ty };
}

/** Beyond the drawing's own rectangle, where it shows nothing. */
const beyond = (x: number, y: number) =>
  x < CHART_BOX.left || x > CHART_BOX.left + CHART_BOX.width || y < CHART_BOX.top || y > CHART_BOX.top + CHART_BOX.height;

/** What of a mark lies beyond the drawing: a line in as many pieces as that leaves. */
function outside(mark: Mark): Mark[] {
  if (mark.type === "dot") return beyond(mark.x, mark.y) ? [mark] : [];
  if (mark.type === "star") {
    const all = mark.points.every((_, at) => at % 2 || beyond(mark.points[at], mark.points[at + 1]));
    return all ? [mark] : [];
  }
  const pieces: Mark[] = [];
  let points: number[] = [];
  for (let at = 0; at <= mark.points.length; at += 2) {
    if (at < mark.points.length && beyond(mark.points[at], mark.points[at + 1]))
      points.push(mark.points[at], mark.points[at + 1]);
    else {
      if (points.length > 2) pieces.push({ ...mark, points });
      points = [];
    }
  }
  return pieces;
}

/**
 * The drawing, and what makes a disc of it: where the plate does not reach, the plate itself
 * turned half way round, and the figures again here and there. The drawing comes first, as it
 * is: before the sky has turned, nothing added is in any window.
 */
export function discOf(marks: Mark[]): Mark[] {
  const half = marks.filter((mark) => !mark.grid && !mark.figure).flatMap((mark) => outside(turned(mark, 180)));
  const figures = marks
    .filter((mark) => mark.figure)
    .flatMap((mark) => ALSO_AT[mark.figure!].map((degrees) => turned(mark, degrees)));
  return [...marks, ...half, ...figures];
}
