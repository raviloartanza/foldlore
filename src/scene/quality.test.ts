import { describe, expect, it } from "vitest";
import { createJudge, QUALITY, ratioAt, type Judge } from "./quality";

const LAPTOP = 1440;
const PHONE = 390;

/** So many frames of a steady movement, each taking `each` ms. */
const play = (judge: Judge, each: number, frames = 80, width = LAPTOP) => {
  for (let i = 0; i < frames; i++) judge.frame(each, width);
};
/** A movement of such frames, and the rest after it, when its step is taken up. */
const movement = (judge: Judge, each: number, frames?: number, width?: number) => {
  play(judge, each, frames, width);
  return judge.take();
};

describe("quality steps (docs/ARCHITECTURE.md)", () => {
  it("gives up pixels first, then shadow size, then flecks", () => {
    expect(QUALITY.map(({ ratio }) => ratio)).toEqual([2, 1.5, 1, 1, 1, 1]);
    expect(QUALITY.map(({ shadow }) => shadow)).toEqual([2048, 2048, 2048, 1024, 512, 512]);
    expect(QUALITY.map(({ flecks }) => flecks)).toEqual([1, 1, 1, 1, 1, 0.5]);
  });

  it("draws no finer than the step allows, nor finer than the device", () => {
    // A phone with three pixels to each of the page's draws two of them at best.
    expect(ratioAt(0, 3)).toBe(2);
    expect(ratioAt(1, 3)).toBe(1.5);
    expect(ratioAt(5, 3)).toBe(1);
    expect(ratioAt(0, 1)).toBe(1);
  });

  it("asks 60 frames a second of a laptop and 30 below it", () => {
    expect(movement(createJudge(), 30, 80, LAPTOP)).toBe(1);
    expect(movement(createJudge(), 30, 80, PHONE)).toBe(0);
    expect(movement(createJudge(), 50, 80, PHONE)).toBe(1);
  });

  it("steps down one at a time, however long the movement, and never past the last", () => {
    const judge = createJudge();
    expect(movement(judge, 30, 600)).toBe(1);
    for (let i = 0; i < 10; i++) movement(judge, 30);
    expect(judge.take()).toBe(QUALITY.length - 1);
  });

  it("goes straight to the last step where most frames take a tenth of a second or more", () => {
    expect(movement(createJudge(), 400)).toBe(QUALITY.length - 1);
  });

  it("gives nothing up for a stall or two", () => {
    const judge = createJudge();
    play(judge, 16, 20);
    play(judge, 250, 2);
    expect(movement(judge, 16, 40)).toBe(0);
  });

  it("judges only a stretch long enough to say something, gathered across movements", () => {
    const judge = createJudge();
    expect(movement(judge, 30, 6)).toBe(0);
    for (let i = 0; i < 4; i++) movement(judge, 30, 6);
    expect(judge.take()).toBe(1);
  });

  it("leaves out the frames after loading, building, or a change of size", () => {
    const judge = createJudge();
    for (let i = 0; i < 20; i++) {
      judge.unsettle();
      play(judge, 90, 4);
    }
    expect(judge.take()).toBe(0);
  });

  it("tries one step sharper, at rest, where there is clear room to spare", () => {
    const judge = createJudge();
    movement(judge, 30);
    play(judge, 30);
    movement(judge, 30);
    const low = judge.take();
    expect(low).toBeGreaterThan(1);
    // Within its time but with nothing to spare: it stays.
    expect(movement(judge, 21)).toBe(low);
    // Every refresh of a 60 Hz screen met: one step up, and no more until that has held.
    expect(movement(judge, 16.7, 600)).toBe(low - 1);
    expect(movement(judge, 16.7)).toBe(low - 2);
  });

  it("stays below for good where the sharper step did not hold", () => {
    const judge = createJudge();
    expect(movement(judge, 30)).toBe(1);
    expect(movement(judge, 16.7)).toBe(0);
    expect(movement(judge, 30)).toBe(1);
    for (let i = 0; i < 5; i++) expect(movement(judge, 16.7)).toBe(1);
  });

  it("tells the pace of late", () => {
    const judge = createJudge();
    expect(judge.pace()).toBeNull();
    play(judge, 20);
    expect(judge.pace()).toBeCloseTo(20);
  });
});
