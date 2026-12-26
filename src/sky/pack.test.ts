import { describe, expect, it } from "vitest";
import { INKS, type Mark } from "./disc";
import { grain, pack, stipple, STROKE } from "./pack";

const line = (points: number[], width = 0): Mark => ({ type: "line", points, width, ink: "line", depth: 0 });

/** The vertex at `at` as its named parts. */
function vertex(made: ReturnType<typeof pack>, at: number) {
  const [x, y, nx, ny, side, width, ink, depth] = made.vertices.subarray(at * STROKE, (at + 1) * STROKE);
  return { x, y, nx, ny, side, width, ink, depth };
}

describe("the chart packed for the graphics card", () => {
  it("gives every point of a line two vertices, one to each side, and every step two triangles", () => {
    const made = pack([line([0, 0, 10, 0, 20, 0], 4)]);
    expect(made.vertices.length).toBe(6 * STROKE);
    expect(made.indices.length).toBe(2 * 6);
    expect(vertex(made, 0)).toMatchObject({ x: 0, y: 0, nx: -0, ny: 1, side: 1, width: 4, depth: 0 });
    expect(vertex(made, 1)).toMatchObject({ x: 0, y: 0, side: -1 });
    expect(Math.max(...made.indices)).toBe(5);
  });

  it("mitres a corner, so that the line keeps its width round it", () => {
    const made = pack([line([0, 0, 10, 0, 10, 10])]);
    const corner = vertex(made, 2);
    expect(corner.x).toBe(10);
    expect(Math.hypot(corner.nx, corner.ny)).toBeCloseTo(Math.SQRT2, 5);
    // A sharp turn back is not let run out into a spike.
    const spike = pack([line([0, 0, 10, 0, 0, 0.1])]);
    expect(Math.hypot(vertex(spike, 2).nx, vertex(spike, 2).ny)).toBeLessThanOrEqual(2.001);
  });

  it("joins a closed line at its ends, and passes over a point said twice", () => {
    const made = pack([line([0, 0, 10, 0, 10, 0, 10, 10, 0, 10, 0, 0])]);
    expect(made.vertices.length).toBe(10 * STROKE);
    const [first, last] = [vertex(made, 0), vertex(made, 8)];
    expect([first.nx, first.ny]).toEqual([last.nx, last.ny]);
  });

  it("finds each star's middle, size, turn, and shape from its points", () => {
    const points: number[] = [];
    for (let i = 0; i < 8; i++) {
      const r = i % 2 ? 3 : i === 0 ? 10 : 7;
      const a = -Math.PI / 2 + (i * Math.PI) / 4;
      points.push(100 + r * Math.cos(a), 50 + r * Math.sin(a));
    }
    const made = pack([{ type: "star", points, ink: "star", depth: 2 }]);
    const [x, y, size, turn, shape, ink, depth, seed] = made.stars;
    expect([x, y, size, turn].map((n) => Math.round(n * 1000) / 1000)).toEqual([100, 50, 10, -1.571]);
    expect([shape, ink, depth]).toEqual([2, INKS.indexOf("star"), 2]);
    expect(seed).toBeGreaterThanOrEqual(0);
    expect(made.shapes.rays.subarray(16, 20)).toEqual(new Float32Array([1, 0.7, 0.7, 0.7]));
    expect(made.shapes.waist[2]).toBeCloseTo(0.3, 5);
    expect(made.shapes.points[2]).toBe(8);
  });

  it("packs each dot with its own moment of twinkling, the same every time", () => {
    const dot: Mark = { type: "dot", x: 5, y: 6, r: 2.2, ink: "faint", depth: 1 };
    const made = pack([dot, { ...dot, x: 8 }]);
    expect(made.dots.length).toBe(12);
    expect(Array.from(made.dots.subarray(0, 3))).toEqual([5, 6, expect.closeTo(2.2, 5)]);
    expect(made.dots[3]).not.toBe(made.dots[9]);
    expect(pack([dot, { ...dot, x: 8 }]).dots).toEqual(made.dots);
  });
});

describe("the mist's grain", () => {
  it("is the same every time, and even", () => {
    const made = grain(64);
    expect(made).toHaveLength(64 * 64 * 4);
    expect(grain(64)).toEqual(made);
    expect(made.reduce((sum, byte) => sum + byte, 0) / made.length).toBeCloseTo(127.5, -1);
  });

  it("is stippled all round the band, scattered and not in rows", () => {
    const made = stipple(3000);
    expect(made.length).toBe(3000 * 3);
    const quarters = [0, 0, 0, 0];
    for (let i = 0; i < made.length; i += 3) {
      const [round, across] = [made[i], made[i + 1]];
      expect(round).toBeGreaterThanOrEqual(0);
      expect(round).toBeLessThan(2 * Math.PI + 0.01);
      expect(Math.abs(across)).toBeLessThanOrEqual(1);
      quarters[Math.floor((round / (2 * Math.PI)) * 4) % 4]++;
    }
    for (const count of quarters) expect(Math.abs(count - 750)).toBeLessThan(90);
    expect(new Set(made.filter((_, at) => at % 3 === 1)).size).toBeGreaterThan(2900);
  });
});
