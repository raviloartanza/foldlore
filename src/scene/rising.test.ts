import { describe, expect, it } from "vitest";
import { CLOSED_BOOK } from "@/book/closed-book";
import { FRONT, boardAt, createRisingFlecks, releaseAt, risingPose, risingScore, spotsOf, stanceAt } from "./rising";
import { BOOK } from "./view";

const score = risingScore(2000);
const at = (ms: number) => ({ ...score.at(ms) });

describe("gold that rises, as one timeline", () => {
  it("begins with the book as it stood and ends with a blank one at rest, its clasp locked", () => {
    expect(at(0)).toEqual({ gone: 0, clasp: 0, poise: 0, rise: 0, front: -1, blank: 0, stars: 0, glow: 0 });
    expect(at(2000)).toEqual({ gone: 1, clasp: 0, poise: 1, rise: 0, front: FRONT.to, blank: 1, stars: 1, glow: 0 });
    expect(score.total).toBe(2000);
  });

  it("is a function of the time alone", () => {
    const first = [at(100), at(700), at(1500)];
    at(2000);
    at(0);
    expect([at(100), at(700), at(1500)]).toEqual(first);
  });

  it("unlatches the clasp before the gold goes, and locks it once the book has settled", () => {
    expect(at(330).clasp).toBe(1);
    expect(at(330).front).toBeLessThan(0.2);
    expect(at(560).rise).toBe(1);
    expect(at(1630).clasp).toBe(1);
    expect(at(1690).rise).toBe(0);
    expect(at(1910).clasp).toBe(0);
  });

  it("lets the page stars go out with the last of the gold", () => {
    expect(at(1400).stars).toBe(0);
    expect(at(1960).stars).toBe(1);
  });
});

describe("where the gold leaves first", () => {
  it("is at the head, and at the foot last", () => {
    expect(releaseAt(600, 100)).toBeLessThan(releaseAt(600, 700));
    expect(releaseAt(600, 700)).toBeLessThan(releaseAt(600, 1300));
  });

  it("is within the front's way everywhere on the board, so that none is left", () => {
    for (let x = 0; x <= CLOSED_BOOK.width; x += 37) {
      for (let y = 0; y <= CLOSED_BOOK.height; y += 41) {
        expect(releaseAt(x, y)).toBeGreaterThan(FRONT.from + 0.012);
        expect(releaseAt(x, y)).toBeLessThan(FRONT.to - 0.012);
      }
    }
  });
});

/** A sheet of 40 by 40 pixels with foil in one block, red where metal is. */
function sheet() {
  const data = new Uint8ClampedArray(40 * 40 * 4);
  for (let y = 10; y < 20; y++) for (let x = 5; x < 35; x++) data[(y * 40 + x) * 4] = 255;
  return data;
}

describe("the flecks", () => {
  it("come from where foil lay, spread over all of it, the same every time", () => {
    const spots = spotsOf(sheet(), 40, 4, 100);
    expect(spots).toHaveLength(100);
    for (const { x, y } of spots) {
      expect(x).toBeGreaterThanOrEqual(20);
      expect(x).toBeLessThan(140);
      expect(y).toBeGreaterThanOrEqual(40);
      expect(y).toBeLessThan(80);
    }
    expect(Math.max(...spots.map(({ x }) => x)) - Math.min(...spots.map(({ x }) => x))).toBeGreaterThan(100);
    expect(spotsOf(sheet(), 40, 4, 100)).toEqual(spots);
    expect(spotsOf(new Uint8ClampedArray(16), 2, 4, 100)).toEqual([]);
  });

  const sky = { left: -1.2, right: 2.2, top: 1.1, bottom: -1.1 };
  const spots = spotsOf(sheet(), 40, 24, 80);
  const flecks = createRisingFlecks(spots, sky, score, { x: 0, y: 0 });
  const pose = risingPose();
  /** When fleck `i` is first and last in the air, to the millisecond. */
  const life = (i: number) => {
    let first = -1;
    let last = -1;
    for (let ms = 0; ms <= 2000; ms++) {
      if (!flecks.place(i, ms, pose)) continue;
      if (first < 0) first = ms;
      last = ms;
    }
    return { first, last };
  };

  it("are each born lying flat where the foil was, as the front reaches it", () => {
    expect(flecks.count).toBe(80);
    for (const i of [0, 17, 79]) {
      const { first } = life(i);
      expect(flecks.place(i, first - 1, pose)).toBe(false);
      flecks.place(i, first, pose);
      const there = boardAt(spots[i], stanceAt(at(first), { x: 0, y: 0 }));
      expect(pose.x).toBeCloseTo(there.x, 2);
      expect(pose.y).toBeCloseTo(there.y, 2);
      expect(pose.angle).toBeCloseTo(0);
      expect(at(first).front).toBeGreaterThanOrEqual(releaseAt(spots[i].x, spots[i].y) - 0.001);
    }
  });

  it("stream up into the sky and are all gone as the movement ends", () => {
    for (let i = 0; i < flecks.count; i++) {
      const { first, last } = life(i);
      expect(last).toBeLessThan(2000);
      expect(last - first).toBeGreaterThan(300);
      const born = boardAt(spots[i], stanceAt(at(first), { x: 0, y: 0 }));
      flecks.place(i, last, pose);
      expect(pose.y).toBeGreaterThan(born.y + 0.1);
      expect(pose.scale).toBeLessThan(0.05);
      expect(pose.x).toBeGreaterThan(sky.left);
      expect(pose.x).toBeLessThan(sky.right);
    }
  });
});

describe("where a spot of the cover stands in the room", () => {
  it("is where the drawing has it while the book is at rest", () => {
    const rest = stanceAt(at(0), { x: 0, y: 0 });
    expect(boardAt({ x: 1080, y: 0 }, rest)).toMatchObject({ x: 1, y: BOOK.height / 2 });
  });

  it("comes nearer and turns as the book rises, and back again", () => {
    const risen = boardAt({ x: 500, y: 700 }, stanceAt(at(700), { x: 0, y: 0 }));
    expect(risen.z).toBeGreaterThan(0.1);
    expect(boardAt({ x: 500, y: 700 }, stanceAt(at(1900), { x: 0, y: 0 })).z).toBeCloseTo(0, 2);
  });
});
