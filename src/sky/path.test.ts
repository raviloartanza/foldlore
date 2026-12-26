import { describe, expect, it } from "vitest";
import { subpaths } from "./path";

const ends = (d: string) => subpaths(d).map((points) => [points.slice(0, 2), points.slice(-2)]);

describe("the chart's path data as points", () => {
  it("follows moves, lines, and their further pairs, absolute and relative", () => {
    expect(subpaths("M10 20l5 0 0 5h-5v-5")).toEqual([[10, 20, 15, 20, 15, 25, 10, 25, 10, 20]]);
    expect(subpaths("m1 2 3 4m1 1h0")).toEqual([
      [1, 2, 4, 6],
      [5, 7, 5, 7],
    ]);
  });

  it("closes a shape back on where it began, and goes on from there", () => {
    expect(subpaths("M0 0h10v10zm2 2h1")).toEqual([
      [0, 0, 10, 0, 10, 10, 0, 0],
      [2, 2, 3, 2],
    ]);
  });

  it("reads numbers written as tight as the chart writes them", () => {
    expect(subpaths("M.5-.5l-1.5.5")).toEqual([[0.5, -0.5, -1, 0]]);
  });

  it("turns curves into points fine enough to be a line", () => {
    const [cubic] = subpaths("M0 0C0 100 100 100 100 0");
    expect(cubic.slice(0, 2)).toEqual([0, 0]);
    expect(cubic.slice(-2)).toEqual([100, 0]);
    // Its highest point, at the middle, and no step long enough to show a corner.
    expect(Math.max(...cubic.filter((_, at) => at % 2 === 1))).toBeCloseTo(75, 0);
    expect(cubic.length / 2).toBeGreaterThan(20);
    expect(ends("M0 0q50 80 100 0")).toEqual([[[0, 0], [100, 0]]]);
  });

  it("carries a curve on as smoothly as it came: the second control mirrored", () => {
    const [smooth] = subpaths("M0 0c0 50 50 50 50 0s50-50 50 0");
    const [spelled] = subpaths("M0 0c0 50 50 50 50 0c0-50 50-50 50 0");
    expect(smooth).toEqual(spelled);
  });

  it("draws an arc: the full circle the engraver writes as a step of a tenth", () => {
    const [ring] = subpaths("M770-262a20 20 0 1 0 .1 0");
    const xs = ring.filter((_, at) => at % 2 === 0);
    const ys = ring.filter((_, at) => at % 2 === 1);
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(40, 0);
    expect(Math.min(...ys)).toBeCloseTo(-262, 0);
    expect(Math.max(...ys)).toBeCloseTo(-222, 0);
    expect(ring.slice(-2)).toEqual([770.1, -262]);
  });

  it("refuses a command it does not know rather than draw something else", () => {
    expect(() => subpaths("M0 0T5 5")).toThrow();
  });
});
