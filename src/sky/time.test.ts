import { describe, expect, it } from "vitest";
import { aFalling, angleOf, cloudsAt, falling, fallIn, SLOT, type Box } from "./time";

/** A laptop's sky with the closed book in it, what is written below, and the controls above. */
const KEEP: Box[] = [
  [493, 144, 947, 756],
  [520, 790, 920, 850],
  [20, 16, 180, 56],
  [1100, 12, 1428, 60],
  [1376, 836, 1420, 880],
];

/** The falling star as it is at `time`, if one is in the air. */
function fallAt(time: number, width: number, height: number, keep: Box[]) {
  const fall = fallIn(Math.floor(time / SLOT), width, height, keep);
  const out = aFalling();
  return fall && falling(fall, time, out) ? out : null;
}

/** Whether the segment enters the box, told apart from fall's own way of telling. */
function crosses(x0: number, y0: number, x1: number, y1: number, [l, t, r, b]: Box) {
  for (let i = 0; i <= 400; i++) {
    const x = x0 + ((x1 - x0) * i) / 400;
    const y = y0 + ((y1 - y0) * i) / 400;
    if (x >= l && x <= r && y >= t && y <= b) return true;
  }
  return false;
}

describe("the sky as a function of time", () => {
  it("turns once in about twelve minutes, the near depths a little faster, against the clock", () => {
    for (const depth of [0, 1, 2]) {
      expect(angleOf(depth, 0)).toBe(-0);
      const turn = (2 * Math.PI) / -angleOf(depth, 1);
      expect(turn).toBeGreaterThan(10 * 60);
      expect(turn).toBeLessThan(14 * 60);
    }
    expect(angleOf(2, 100)).toBeLessThan(angleOf(1, 100));
    expect(angleOf(1, 100)).toBeLessThan(angleOf(0, 100));
    // A star far from the pole, 900 px on a laptop, goes 5 to 10 px a second.
    expect(-angleOf(0, 1) * 900).toBeGreaterThan(5);
    expect(-angleOf(2, 1) * 900).toBeLessThan(10);
  });

  it("is the same every time it is asked: the falling star and the clouds", () => {
    expect(fallIn(3, 1440, 900, KEEP)).toEqual(fallIn(3, 1440, 900, KEEP));
    expect(fallIn(3, 1440, 900, KEEP)).not.toEqual(fallIn(4, 1440, 900, KEEP));
    expect(cloudsAt(37, 1440, 900)).toEqual(cloudsAt(37, 1440, 900));
  });

  it("lets a star fall about every 20 seconds, for 700 ms", () => {
    const starts = Array.from({ length: 60 }, (_, slot) => fallIn(slot, 1440, 900, KEEP)!.start);
    for (let i = 1; i < starts.length; i++) {
      expect(starts[i] - starts[i - 1]).toBeGreaterThan(8);
      expect(starts[i] - starts[i - 1]).toBeLessThan(32);
    }
    expect((starts[59] - starts[0]) / 59).toBeCloseTo(SLOT, 0);
    // The first is not long in coming.
    expect(starts[0]).toBeLessThan(12);
    const fall = fallIn(0, 1440, 900, KEEP)!;
    expect(fallAt(fall.start - 0.01, 1440, 900, KEEP)).toBeNull();
    expect(fallAt(fall.start + 0.35, 1440, 900, KEEP)).not.toBeNull();
    expect(fallAt(fall.start + 0.71, 1440, 900, KEEP)).toBeNull();
  });

  it.each([
    [1440, 900, KEEP],
    [
      390,
      844,
      [
        [35, 65, 355, 497],
        [20, 610, 370, 760],
        [12, 16, 160, 56],
        [330, 12, 378, 60],
      ] as Box[],
    ],
  ])("never crosses the book, a text, or a control, on a %i px window", (width, height, keep) => {
    let fallen = 0;
    for (let slot = 0; slot < 300; slot++) {
      const fall = fallIn(slot, width, height, keep);
      if (!fall) continue;
      fallen++;
      for (const x of [fall.x0, fall.x1]) expect(x > 0 && x < width).toBe(true);
      for (const y of [fall.y0, fall.y1]) expect(y > 0 && y < height).toBe(true);
      expect(keep.some((box) => crosses(fall.x0, fall.y0, fall.x1, fall.y1, box))).toBe(false);
      // Downward, as things fall.
      expect(fall.y1).toBeGreaterThan(fall.y0);
    }
    // There is room on either screen for nearly every one.
    expect(fallen).toBeGreaterThan(280);
  });

  it("has none where nothing is left free", () => {
    expect(fallIn(1, 800, 600, [[0, 0, 800, 600]])).toBeNull();
  });

  it("leaves a thin line that is gone at once: its tail follows its head, and it fades", () => {
    const { start } = fallIn(2, 1440, 900, KEEP)!;
    const early = fallAt(start + 0.15, 1440, 900, KEEP)!;
    const late = fallAt(start + 0.55, 1440, 900, KEEP)!;
    expect(late.headY).toBeGreaterThan(early.headY);
    expect(late.tailY).toBeLessThan(late.headY);
    const length = Math.hypot(early.headX - early.tailX, early.headY - early.tailY);
    expect(length).toBeLessThan(200);
    expect(fallAt(start + 0.699, 1440, 900, KEEP)!.strength).toBeLessThan(0.05);
    expect(fallAt(start + 0.3, 1440, 900, KEEP)!.strength).toBeGreaterThan(0.8);
  });

  it("moves one or two clouds across by day, 15 to 25 px a second", () => {
    const at = (time: number) => cloudsAt(time, 1440, 900);
    let most = 0;
    let least = 2;
    for (let time = 0; time < 600; time += 5) {
      const seen = at(time).filter(({ x, rx }) => x + rx > 0 && x - rx < 1440).length;
      most = Math.max(most, seen);
      least = Math.min(least, seen);
    }
    expect([least, most]).toEqual([1, 2]);
    const moved = at(11)[0].x - at(10)[0].x;
    expect(moved).toBeGreaterThanOrEqual(15);
    expect(moved).toBeLessThanOrEqual(25);
  });

  it("sends both clouds below the book on a phone held upright, where the sky is seen", () => {
    // The book stands in the upper two thirds there; its lower edge is near 0.6 of the height.
    for (const cloud of cloudsAt(0, 390, 844)) expect(cloud.y).toBeGreaterThan(844 * 0.6);
  });
});
