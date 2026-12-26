// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSky, type Frame, type MakeCanvas, type Told } from "./sky";

/** The frames asked for, run by hand. */
let frames: FrameRequestCallback[] = [];
let now = 0;

/** So many refreshes of the screen, `step` ms apart; stops when nothing asks for more. */
function run(times = 1, step = 16) {
  let ran = 0;
  while (frames.length && ran < times) {
    const due = frames;
    frames = [];
    now += step;
    for (const frame of due) frame(now);
    ran++;
  }
  return ran;
}
const seconds = (s: number, step = 16) => run(Math.round((s * 1000) / step), step);

const queries = new Map<string, Set<() => void>>();
let matching: Record<string, boolean> = {};
function media(answers: Record<string, boolean>) {
  matching = answers;
  for (const listeners of queries.values()) listeners.forEach((told) => told());
}

/** A canvas that records what it is asked to draw. */
function fake() {
  const drawn: Frame[] = [];
  let told: Told;
  const canvas = {
    element: document.createElement("canvas"),
    size: () => ({ width: 1000, height: 800 }),
    layout: vi.fn(),
    draw: vi.fn((frame: Frame) => void drawn.push({ ...frame })),
    lower: vi.fn(() => true),
    dispose: vi.fn(),
  };
  const make: MakeCanvas = async (_host, events) => {
    told = events;
    return canvas;
  };
  return { canvas, make, drawn, last: () => drawn[drawn.length - 1], told: () => told };
}

function page() {
  document.documentElement.setAttribute("data-theme", "dark");
  document.body.innerHTML = `<main><div class="sky">
    <div class="sky-depth" data-depth="4"></div>
    <div class="sky-quiet"></div>
    <div class="sky-depth sky-pages" data-depth="10"><svg></svg></div>
  </div><div class="closed-book-cover"></div><button data-keep-clear>x</button></main>`;
  return document.querySelector<HTMLElement>(".sky")!;
}

async function live() {
  const sky = page();
  const spy = fake();
  const made = createSky(sky, spy.make);
  await Promise.resolve();
  await Promise.resolve();
  return { sky, made, ...spy };
}

const move = (x: number, y: number) =>
  window.dispatchEvent(new MouseEvent("pointermove", { clientX: x, clientY: y }));
const touch = (type: string, x: number, y: number, target: Element = document.body) => {
  const event = new Event(type, { bubbles: true });
  const point = { clientX: x, clientY: y, identifier: 1 };
  Object.assign(event, { touches: type === "touchend" ? [] : [point], changedTouches: [point] });
  target.dispatchEvent(event);
};
let hidden = false;
const show = (value: boolean) => {
  hidden = !value;
  document.dispatchEvent(new Event("visibilitychange"));
};
const attribute = async (name: string, value: string | null) => {
  if (value === null) document.documentElement.removeAttribute(name);
  else document.documentElement.setAttribute(name, value);
  await Promise.resolve();
};
const pages = (sky: Element) => sky.querySelector<HTMLElement>(".sky-pages")!.style.transform;

beforeEach(() => {
  frames = [];
  now = 0;
  hidden = false;
  queries.clear();
  matching = { "hover: hover": true };
  vi.stubGlobal("requestAnimationFrame", (frame: FrameRequestCallback) => frames.push(frame));
  vi.stubGlobal("cancelAnimationFrame", () => (frames = []));
  vi.stubGlobal("matchMedia", (query: string) => {
    const listeners = queries.get(query) ?? new Set();
    queries.set(query, listeners);
    return {
      get matches() {
        return Object.entries(matching).some(([part, matches]) => query.includes(part) && matches);
      },
      addEventListener: (_: string, told: () => void) => listeners.add(told),
      removeEventListener: (_: string, told: () => void) => listeners.delete(told),
    };
  });
  vi.spyOn(performance, "now").mockImplementation(() => now);
  Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden });
  Object.assign(window, { innerWidth: 1000, innerHeight: 800 });
  document.documentElement.removeAttribute("data-sky");
  document.documentElement.removeAttribute("data-sky-still");
});

const made: { dispose(): void }[] = [];
afterEach(() => {
  made.splice(0).forEach((sky) => sky.dispose());
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
const kept = async () => {
  const all = await live();
  made.push(all.made);
  return all;
};

describe("the canvas takes the chart's place", () => {
  it("only once it has drawn the sky as the drawing shows it", async () => {
    const sky = page();
    const spy = fake();
    made.push(createSky(sky, spy.make));
    expect(sky.hasAttribute("data-live")).toBe(false);
    spy.canvas.draw.mockImplementationOnce((frame: Frame) => {
      expect(sky.hasAttribute("data-live")).toBe(false);
      spy.drawn.push({ ...frame });
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(spy.drawn[0]).toMatchObject({ time: 0, mist: 0, x: 0, y: 0, dim: 0, settled: 0 });
    expect(sky.hasAttribute("data-live")).toBe(true);
    // It lies under the wash round the book, as the drawing did.
    expect(spy.canvas.element.nextElementSibling?.className).toBe("sky-quiet");
  });

  it.each([
    ["no WebGL 2", async () => null],
    [
      "code that does not arrive",
      async () => {
        throw new Error("offline");
      },
    ],
  ])("never with %s: the drawing stands, and nothing runs", async (_, make) => {
    const sky = page();
    made.push(createSky(sky, make as MakeCanvas));
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(sky.hasAttribute("data-live")).toBe(false);
    expect(document.documentElement.dataset.sky).toBe("none");
    move(1000, 800);
    expect(frames).toHaveLength(0);
    expect(pages(sky)).toBe("");
  });

  it("is gone again when the sky is let go of, also before its code arrived", async () => {
    const sky = page();
    const spy = fake();
    createSky(sky, spy.make).dispose();
    await Promise.resolve();
    await Promise.resolve();
    expect(spy.canvas.element.isConnected).toBe(false);
    expect(spy.canvas.dispose).toHaveBeenCalled();
    expect(frames).toHaveLength(0);
  });
});

describe("the living sky", () => {
  it("writes to the page only when what is on it changes", async () => {
    const { sky } = await kept();
    seconds(1);
    const written = vi.spyOn(sky.style, "setProperty");
    const laid = sky.querySelector<HTMLElement>(".sky-pages")!.style;
    const moved = vi.spyOn(laid, "transform", "set");
    seconds(2);
    expect(written).not.toHaveBeenCalled();
    expect(moved).not.toHaveBeenCalled();
  });

  it("moves by itself, and brings its mist and twinkling in", async () => {
    const { last } = await kept();
    seconds(3);
    expect(last().time).toBeGreaterThan(2.4);
    expect(last().time).toBeLessThan(3.01);
    expect(last().mist).toBeCloseTo(last().time, 1);
    expect(last().settled).toBe(1);
  });

  it("follows the pointer softly, and the page stars with it", async () => {
    const { sky, last } = await kept();
    move(1000, 400);
    run(2);
    expect(last().x).toBeGreaterThan(0);
    expect(last().x).toBeLessThan(0.3);
    seconds(2);
    expect(last().x).toBeCloseTo(0.5, 2);
    expect(pages(sky)).toBe("translate3d(-5px, 0px, 0px)");
  });

  it("does not follow while held, and goes on moving", async () => {
    const { made: sky, last } = await kept();
    seconds(1);
    sky.hold(true);
    move(1000, 800);
    const before = last().time;
    seconds(1);
    expect(last().x).toBe(0);
    expect(last().time).toBeGreaterThan(before + 0.9);
    sky.hold(false);
    seconds(2);
    expect(last().x).toBeCloseTo(0.5, 2);
  });

  it("follows a finger drawn over it, and eases back when it lifts", async () => {
    matching = {};
    const { last } = await kept();
    touch("touchstart", 500, 400);
    touch("touchmove", 800, 400);
    seconds(1);
    // The depths go with the finger: `x` is where a pointer would stand to put them there.
    expect(last().x).toBeCloseTo(-0.3, 1);
    touch("touchend", 800, 400);
    seconds(2);
    expect(last().x).toBeCloseTo(0, 2);
  });

  it("leaves a finger on a control, or on the book, alone", async () => {
    matching = {};
    const { last } = await kept();
    for (const target of ["button", ".closed-book-cover"]) {
      const element = document.querySelector(target)!;
      touch("touchstart", 500, 400, element);
      touch("touchmove", 800, 400, element);
      seconds(0.5);
      expect(last().x).toBe(0);
      touch("touchend", 800, 400, element);
    }
  });

  it("comes to rest within about half a second when held still, and wakes again", async () => {
    const { last } = await kept();
    seconds(2);
    await attribute("data-sky-still", "");
    const pressed = last().time;
    seconds(0.7);
    expect(frames).toHaveLength(0);
    // It eased: it went on a little, and no further.
    expect(last().time).toBeGreaterThan(pressed + 0.1);
    expect(last().time).toBeLessThan(pressed + 0.5);
    const rested = last().time;
    move(1000, 800);
    expect(frames).toHaveLength(0);
    await attribute("data-sky-still", null);
    seconds(1);
    expect(last().time).toBeGreaterThan(rested + 0.5);
  });

  it("stands as it is for reduced motion: it only comes in, and stops", async () => {
    matching = { "reduced-motion": true, "hover: hover": true };
    const { last } = await kept();
    seconds(5);
    expect(frames).toHaveLength(0);
    expect(last().time).toBe(0);
    expect(last().settled).toBe(1);
    move(1000, 800);
    expect(frames).toHaveLength(0);
    // Asked for while the page is open, and taken back.
    media({ "reduced-motion": false, "hover: hover": true });
    seconds(2);
    expect(last().time).toBeGreaterThan(1);
  });

  it("stops in a hidden tab and goes on from where it was", async () => {
    const { last } = await kept();
    seconds(2);
    show(false);
    expect(frames).toHaveLength(0);
    const left = last().time;
    now += 60_000;
    show(true);
    run(2);
    expect(last().time).toBeGreaterThan(left);
    expect(last().time).toBeLessThan(left + 0.2);
  });

  it("draws again when the plate changes from night to day, also at rest", async () => {
    const { canvas } = await kept();
    await attribute("data-sky-still", "");
    seconds(3);
    expect(frames).toHaveLength(0);
    const draws = canvas.draw.mock.calls.length;
    await attribute("data-theme", "light");
    expect(canvas.layout).toHaveBeenCalled();
    expect(canvas.draw.mock.calls.length).toBeGreaterThan(draws);
  });

  it("lets the drawing stand while the graphics are lost, and comes back with them", async () => {
    const { sky, told, last } = await kept();
    seconds(1);
    told().lost();
    expect(sky.hasAttribute("data-live")).toBe(false);
    expect(frames).toHaveLength(0);
    told().restored();
    expect(sky.hasAttribute("data-live")).toBe(true);
    const back = last().time;
    seconds(1);
    expect(last().time).toBeGreaterThan(back + 0.5);
  });
});

describe("behind the open book", () => {
  it("dims as it is told, on the clock it is told on", async () => {
    const { made: sky, last, sky: host } = await kept();
    seconds(1);
    for (let i = 1; i <= 100; i++) {
      sky.dim(i / 100);
      run(1);
      expect(last().dim).toBeCloseTo(i / 100, 5);
    }
    expect(host.style.getPropertyValue("--sky-dim")).toBe("1");
    // And back, as a hurried closing has it: fast, and still in step.
    for (let i = 9; i >= 0; i--) {
      sky.dim(i / 10);
      run(3);
      expect(last().dim).toBeCloseTo(i / 10, 5);
    }
  });

  it("eases there when there is no movement to say how", async () => {
    const { made: sky, last } = await kept();
    seconds(1);
    sky.dim(1);
    run(3);
    expect(last().dim).toBeGreaterThan(0);
    expect(last().dim).toBeLessThan(0.5);
    seconds(1);
    expect(last().dim).toBe(1);
  });

  it("goes on at a quarter of the speed, half as often, and follows nothing", async () => {
    const { made: sky, last, canvas } = await kept();
    seconds(1);
    sky.dim(1);
    seconds(1);
    const from = last().time;
    const draws = canvas.draw.mock.calls.length;
    move(1000, 800);
    seconds(4);
    expect(last().time - from).toBeCloseTo(1, 1);
    expect(last().x).toBe(0);
    expect(canvas.draw.mock.calls.length - draws).toBeGreaterThan(100);
    expect(canvas.draw.mock.calls.length - draws).toBeLessThan(140);
  });

  it("holds the mist's frame while the book moves, and draws less often", async () => {
    const { made: sky, last, canvas } = await kept();
    seconds(3);
    sky.busy(true);
    run(2);
    const held = last();
    const draws = canvas.draw.mock.calls.length;
    seconds(2);
    expect(last().busy).toBe(true);
    expect(last().mist).toBe(held.mist);
    expect(last().time).toBeGreaterThan(held.time + 1.5);
    expect(canvas.draw.mock.calls.length - draws).toBeLessThan(70);
    sky.busy(false);
    seconds(1);
    expect(last().mist).toBeGreaterThan(held.mist);
  });
});

describe("a falling star", () => {
  it("is given its way once in each stretch, clear of what is written and pressed", async () => {
    const { drawn } = await kept();
    const boxes = vi.spyOn(document.querySelector(".closed-book-cover")!, "getBoundingClientRect");
    boxes.mockReturnValue({ left: 250, top: 100, right: 750, bottom: 700 } as DOMRect);
    seconds(45);
    const ways = new Set(drawn.map((frame) => frame.fall).filter(Boolean));
    expect(ways.size).toBe(3);
    for (const way of ways) for (const x of [way!.x0, way!.x1]) expect(x < 250 || x > 750).toBe(true);
    // The page is measured a few times, not every frame.
    expect(boxes.mock.calls.length).toBeLessThan(10);
  });

  it("does not come by day, nor behind the open book", async () => {
    const { made: sky, last } = await kept();
    seconds(1);
    expect(last().fall).not.toBeNull();
    await attribute("data-theme", "light");
    run(3);
    expect(last().fall).toBeNull();
    await attribute("data-theme", "dark");
    run(3);
    expect(last().fall).not.toBeNull();
    sky.dim(1);
    seconds(1);
    expect(last().fall).toBeNull();
  });
});

describe("the sky's own frames", () => {
  it("steps down when it is slow, one step for each stretch, and not at a steady thirty", async () => {
    const slow = await kept();
    seconds(3);
    expect(slow.canvas.lower).not.toHaveBeenCalled();
    for (let i = 0; i < 160; i++) run(1, i % 3 ? 24 : 60);
    expect(slow.canvas.lower).toHaveBeenCalledTimes(1);
    for (let i = 0; i < 80; i++) run(1, i % 3 ? 24 : 60);
    expect(slow.canvas.lower).toHaveBeenCalledTimes(2);
    slow.made.dispose();

    // A screen that is shown thirty times a second is not a slow sky.
    frames = [];
    const capped = await kept();
    seconds(20, 33);
    expect(capped.canvas.lower).not.toHaveBeenCalled();
  });

  it("does not judge itself while the book moves", async () => {
    const { made: sky, canvas } = await kept();
    seconds(3);
    sky.busy(true);
    for (let i = 0; i < 400; i++) run(1, i % 3 ? 24 : 60);
    expect(canvas.lower).not.toHaveBeenCalled();
  });
});
