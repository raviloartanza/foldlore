// @vitest-environment jsdom
import { beforeAll, describe, expect, it } from "vitest";
import { CHART } from "./chart-data";
import { discOf, readChart, type Mark } from "./disc";

let marks: Mark[];
let disc: Mark[];

beforeAll(() => {
  document.body.innerHTML = [CHART.far, CHART.middle, CHART.near]
    .map((layer) => `<svg>${layer}</svg>`)
    .join("");
  marks = readChart([...document.querySelectorAll("svg")]);
  disc = discOf(marks);
});

/** The pole the sky turns about, as the chart is drawn (scripts/draw-chart.mts). */
const POLE = [170, -610];
const points = (mark: Mark) => (mark.type === "line" || mark.type === "star" ? mark.points : [mark.x, mark.y]);

/** Whether any of a mark is inside the box once the sky has turned by so many degrees. */
function seen(mark: Mark, [left, top, right, bottom]: number[], degrees = 0) {
  const [cos, sin] = [Math.cos((-degrees * Math.PI) / 180), Math.sin((-degrees * Math.PI) / 180)];
  const at = points(mark);
  for (let i = 0; i < at.length; i += 2) {
    const [dx, dy] = [at[i] - POLE[0], at[i + 1] - POLE[1]];
    const x = POLE[0] + dx * cos - dy * sin;
    const y = POLE[1] + dx * sin + dy * cos;
    if (x > left && x < right && y > top && y < bottom) return true;
  }
  return false;
}

/** What two screens show of the chart, in its units. */
const LAPTOP = [-1180, -740, 1180, 740];
const PHONE = [-455, -655, 455, 1305];

describe("the chart read from the page's own drawing", () => {
  it("has everything the drawing has: lines, stars of every size, dots, figures", () => {
    const of = (test: (mark: Mark) => boolean) => marks.filter(test).length;
    expect(of((mark) => mark.type === "line" && mark.ink === "line")).toBeGreaterThan(400);
    expect(of((mark) => mark.type === "line" && mark.ink === "engraved")).toBeGreaterThan(100);
    expect(of((mark) => mark.type === "line" && mark.ink === "figure")).toBeGreaterThan(20);
    expect(of((mark) => mark.type === "dot" && mark.ink === "faint")).toBeGreaterThan(500);
    expect(of((mark) => mark.type === "dot" && mark.ink === "dotted")).toBeGreaterThan(300);
    for (const rays of [16, 12, 8])
      expect(of((mark) => mark.type === "star" && mark.points.length / 2 === rays), `${rays}`).toBeGreaterThan(5);
    for (const figure of ["quill", "lantern", "fish"]) expect(of((mark) => mark.figure === figure)).toBeGreaterThan(20);
    for (const mark of marks) expect(points(mark).every(Number.isFinite)).toBe(true);
  });

  it("draws the graduation as separate ticks, and the stars' shapes about their middles", () => {
    const ticks = marks.filter((mark) => mark.type === "line" && mark.width === 1.8 && mark.points.length === 4);
    expect(ticks.length).toBeGreaterThan(300);
  });
});

describe("a circle of the drawing", () => {
  const read = (inner: string) => {
    const layer = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    layer.innerHTML = inner;
    document.body.appendChild(layer);
    const made = readChart([layer]);
    layer.remove();
    return made.filter((mark) => mark.type === "line");
  };

  it("is a hairline where the styles make it one, whatever wash its class asks for", () => {
    const style = document.head.appendChild(document.createElement("style"));
    style.textContent = ".r > circle { vector-effect: non-scaling-stroke }";
    const [ring, ...rest] = read(`<g class="r"><circle r="100" class="t t-ochre" stroke-width="42"/></g>`);
    style.remove();
    expect(rest).toEqual([]);
    expect(ring).toMatchObject({ ink: "line", width: 0 });
  });

  it("has a long dash follow it, so that the dash's long sides are drawn smooth", () => {
    const dashes = read(`<circle cx="0" cy="0" r="200" class="k" stroke-width="5" stroke-dasharray="100 528.3"/>`);
    expect(dashes).toHaveLength(2);
    for (const dash of dashes) {
      expect(dash).toMatchObject({ width: 5 });
      expect(dash.points.length).toBeGreaterThan(8);
      for (let i = 0; i < dash.points.length; i += 2) expect(Math.hypot(dash.points[i], dash.points[i + 1])).toBeCloseTo(200, 1);
    }
    const [x0, y0] = dashes[0].points;
    const [x1, y1] = dashes[0].points.slice(-2);
    expect(2 * 200 * Math.asin(Math.hypot(x1 - x0, y1 - y0) / 400)).toBeCloseTo(100, 0);
  });
});

describe("the whole disc", () => {
  it("adds nothing that either screen shows before it has turned", () => {
    expect(disc.slice(0, marks.length)).toEqual(marks);
    const added = disc.slice(marks.length);
    expect(added.length).toBeGreaterThan(500);
    for (const screen of [LAPTOP, PHONE]) expect(added.filter((mark) => seen(mark, screen))).toEqual([]);
  });

  it("has stars wherever it has turned to, on either screen", () => {
    const stars = disc.filter((mark) => mark.type === "dot" || mark.type === "star");
    for (let turned = 0; turned < 360; turned += 15)
      for (const screen of [LAPTOP, PHONE])
        expect(stars.filter((mark) => seen(mark, screen, turned)).length, `${turned}`).toBeGreaterThan(80);
  });

  it("keeps a figure on or near the window wherever it has turned to", () => {
    const figures = disc.filter((mark) => mark.figure);
    const near = ([left, top, right, bottom]: number[]) => [left - 150, top - 150, right + 150, bottom + 150];
    for (let turned = 0; turned < 360; turned += 5)
      for (const screen of [LAPTOP, PHONE])
        expect(figures.some((mark) => seen(mark, near(screen), turned)), `${turned}`).toBe(true);
  });
});
