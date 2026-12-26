/**
 * The sky of the first paint, made to live (docs/ARCHITECTURE.md, The living sky): a canvas
 * takes the drawn chart's place and runs the sky's clock. This file decides what the sky is
 * doing at each moment: how fast its time goes, where the pointer or a finger has drawn its
 * depths, how far behind the open book it is, whether a star may fall. The canvas draws what
 * it is told (canvas.ts), and its code comes after the first paint.
 */
import { chooseStars, paintStars } from "./page-stars";
import { PLACES } from "./places";
import { fallIn, SHIFT, SLOT, type Box, type Fall } from "./time";

/** All the canvas needs to draw one moment. One object, written over for every frame. */
export type Frame = {
  /** The sky's own time, seconds: what turns, twinkles, and falls by it. */
  time: number;
  /** The mist's and the clouds', which waits while the book moves. */
  mist: number;
  /** Where the depths are drawn to, as a pointer's place from the window's middle. */
  x: number;
  y: number;
  /** 0 before the closed book to 1 behind the open one. */
  dim: number;
  /** 0 as the canvas takes over, when it shows what the drawing did, to 1. */
  settled: number;
  /** The book is moving: the mist holds its frame. */
  busy: boolean;
  /** The star that falls in this stretch of time, if one may. */
  fall: Fall | null;
};

export type SkyCanvas = {
  element: HTMLCanvasElement;
  /** Its size in CSS pixels. */
  size(): { width: number; height: number };
  /** The window, or the plate's colours, changed. */
  layout(): void;
  draw(frame: Frame): void;
  /** One step less of quality; false when there is none left. */
  lower(): boolean;
  dispose(): void;
};

export type Told = { lost(): void; restored(): void };

/** Fetches the canvas and its code; null where the machine has no WebGL 2. */
export type MakeCanvas = (host: HTMLElement, told: Told) => Promise<SkyCanvas | null>;

export type Sky = {
  /** So many page stars burn. */
  show(count: number): void;
  /** The book gained filled pages: the new stars are lit one after another. */
  light(from: number, to: number): void;
  /** While held, the depths follow neither pointer nor finger. */
  hold(held: boolean): void;
  /** How far behind the open book the sky is, 0 to 1. A jump is eased. */
  dim(share: number): void;
  /** While the book moves, the sky gives way to it. */
  busy(busy: boolean): void;
  dispose(): void;
};

/** Holding the sky still, and letting it go, take this long, ms. */
const STILL = 500;
/** The mist and the twinkling come in over this long once the canvas has taken over, ms. */
const SETTLE = 2500;
/** How long the depths take to come most of the way to the pointer, ms. */
const SOFT = 220;
/** The least time from the closed book's sky to the open one's, ms: a jump is eased. */
const DIMS = 300;
/** Behind the open book the sky goes at this share of its speed. */
const SLOWED = 0.25;
/** Half the frames of a screen: enough while the book moves, and at rest behind it, ms. */
const HALF = 1000 / 30;
/** How many of its own frames the sky judges itself by. */
const JUDGED = 120;
/** A finger drawn over these is meant for them. */
const NOT_THE_SKY = ".closed-book, .closed-book-cover, .joining, .open-book, button, a, input, label, [popover], [data-keep-clear]";

const load: MakeCanvas = async (host, told) => {
  // After everything the first paint needs: the page is here, and the machine idle.
  if (document.readyState !== "complete")
    await new Promise((done) => addEventListener("load", done, { once: true }));
  await new Promise((done) =>
    window.requestIdleCallback ? window.requestIdleCallback(done, { timeout: 1500 }) : setTimeout(done, 200),
  );
  return (await import("./canvas")).makeCanvas(host, told);
};

const approach = (from: number, to: number, by: number) =>
  from < to ? Math.min(to, from + by) : Math.max(to, from - by);

const smooth = (t: number) => t * t * (3 - 2 * t);

export function createSky(host: HTMLElement, make: MakeCanvas = load): Sky {
  const root = document.documentElement;
  const stars = host.querySelector<HTMLElement>(".sky-pages");
  const fine = matchMedia("(hover: hover) and (pointer: fine)");
  const calm = matchMedia("(prefers-reduced-motion: reduce)");
  const state: Frame = { time: 0, mist: 0, x: 0, y: 0, dim: 0, settled: 0, busy: false, fall: null };
  let canvas: SkyCanvas | null = null;
  let live = false;
  let gone = false;

  // The clock, and what bears on it.
  let go = 0;
  let dimTo = 0;
  let held = false;
  let toX = 0;
  let toY = 0;
  let finger: { x: number; y: number } | null = null;

  // The frames.
  let frame = 0;
  let last = 0;
  let drawn = 0;
  let drawnDim = 0;
  const intervals = new Float32Array(JUDGED);
  let judged = 0;

  // The falling star's way, and the stretch of time it was found for.
  let slot = -1;

  let count = 0;
  let relaying = 0;
  let laidX = 0;
  let laidY = 0;
  /** The dimming last written for the styles. */
  let shaded = 0;

  const still = () => calm.matches || root.hasAttribute("data-sky-still");
  /** Whether anything is left to move. */
  const moving = () => !still() || go > 0 || state.settled < 1 || state.dim !== dimTo;

  /** The page stars lie in the middle depth, by whole device pixels. */
  const shiftStars = () => {
    const ratio = devicePixelRatio || 1;
    const x = Math.round(-state.x * SHIFT[1] * ratio) / ratio;
    const y = Math.round(-state.y * SHIFT[1] * ratio) / ratio;
    if (!stars || (x === laidX && y === laidY)) return;
    laidX = x;
    laidY = y;
    stars.style.transform = `translate3d(${x}px, ${y}px, 0px)`;
  };

  /** For the styles: what is not the canvas's to dim. */
  const shade = (dim: number) => {
    if (dim === shaded) return;
    shaded = dim;
    host.style.setProperty("--sky-dim", String(dim));
  };

  /** Where a star may not fall, as the page stands now. */
  const keep = (): Box[] => {
    const from = host.getBoundingClientRect();
    return Array.from(document.querySelectorAll(".closed-book, .closed-book-cover, [data-keep-clear]"), (element) => {
      const box = element.getBoundingClientRect();
      return [box.left - from.left, box.top - from.top, box.right - from.left, box.bottom - from.top] as const;
    }).filter(([left, top, right, bottom]) => right > left && bottom > top);
  };

  /** No star by day, behind the open book, or in a sky that stands. */
  const falling = () => {
    if (state.dim > 0 || dimTo > 0 || still() || root.dataset.theme === "light") {
      state.fall = null;
      slot = -1;
      return;
    }
    const now = Math.floor(state.time / SLOT);
    if (now === slot) return;
    slot = now;
    const { width, height } = canvas!.size();
    state.fall = fallIn(now, width, height, keep());
  };

  const draw = (now: number) => {
    falling();
    drawn = now;
    drawnDim = state.dim;
    canvas!.draw(state);
  };

  /** Slow for a stretch: one step down, and never up again. A steady thirty is the screen's. */
  const judge = (interval: number) => {
    // While the book moves, or the sky rests behind it, the frames are not the sky's own.
    if (state.busy || state.dim > 0 || state.settled < 1) return (judged = 0);
    intervals[judged++] = interval;
    if (judged < JUDGED) return;
    judged = 0;
    const sorted = intervals.sort();
    const median = sorted[JUDGED >> 1];
    const capped = Math.abs(median - HALF) < 2 && sorted[Math.floor(JUDGED * 0.9)] < HALF + 3;
    if (median > 20 && !capped) canvas!.lower();
  };

  const step = (now: number) => {
    frame = 0;
    const interval = last ? now - last : 16;
    const dt = Math.min(100, interval);
    last = now;

    go = approach(go, still() ? 0 : 1, dt / STILL);
    state.settled = Math.min(1, state.settled + dt / SETTLE);
    state.dim = approach(state.dim, dimTo, dt / DIMS);
    const rate = smooth(go) * (1 - (1 - SLOWED) * state.dim);
    state.time += (rate * dt) / 1000;
    if (!state.busy) state.mist += (rate * dt) / 1000;

    if (!held && dimTo === 0 && !still()) {
      const share = 1 - Math.exp(-dt / SOFT);
      state.x = Math.abs(toX - state.x) < 0.002 ? toX : state.x + (toX - state.x) * share;
      state.y = Math.abs(toY - state.y) < 0.002 ? toY : state.y + (toY - state.y) * share;
    }
    shiftStars();
    shade(state.dim);

    const resting = state.dim === 1 && drawnDim === 1;
    if (!(state.busy || resting) || now - drawn >= HALF - 2 || !moving()) draw(now);
    judge(interval);
    wake();
  };

  const wake = () => {
    if (frame || !live || document.hidden || !moving()) return;
    frame = requestAnimationFrame(step);
  };
  const rest = () => {
    cancelAnimationFrame(frame);
    frame = 0;
    last = 0;
    judged = 0;
  };
  /** Something it is drawn by changed: seen at once, also where nothing moves. */
  const again = () => {
    if (!live) return;
    draw(performance.now());
    wake();
  };

  const take = () => {
    if (!canvas) return;
    draw(performance.now());
    live = true;
    host.setAttribute("data-live", "");
    wake();
  };

  const follow = (event: PointerEvent) => {
    if (event.pointerType === "touch" || !fine.matches || calm.matches) return;
    toX = event.clientX / innerWidth - 0.5;
    toY = event.clientY / innerHeight - 0.5;
    wake();
  };

  const touched = (event: TouchEvent) => {
    const point = event.touches[0];
    if (event.type === "touchstart") {
      const onto = event.target instanceof Element && event.target.closest(NOT_THE_SKY);
      finger = !onto && !calm.matches && event.touches.length === 1 ? { x: point.clientX, y: point.clientY } : null;
      return;
    }
    if (!finger) return;
    if (event.type === "touchmove" && event.touches.length === 1) {
      // The depths go with the finger, so a pointer would stand the other way.
      toX = -(point.clientX - finger.x) / innerWidth;
      toY = -(point.clientY - finger.y) / innerHeight;
    } else {
      finger = null;
      toX = toY = 0;
    }
    wake();
  };

  const paint = (was = count) => paintStars(host, count, PLACES, was, chooseStars);
  // What the stars keep clear of moves with the window, and with the fonts as they arrive.
  const relay = () => {
    cancelAnimationFrame(relaying);
    relaying = requestAnimationFrame(() => count && paint());
  };
  const resized = () => {
    relay();
    if (!live) return;
    canvas!.layout();
    slot = -1;
    again();
  };

  const shown = () => {
    if (document.hidden) return rest();
    wake();
  };
  const moved = () => {
    // Pressed to hold still, the depths stay as they are; asked for calm, they also go home.
    if (calm.matches) {
      toX = toY = state.x = state.y = 0;
      shiftStars();
    }
    again();
  };
  const changed = new MutationObserver((records) => {
    if (records.some((record) => record.attributeName === "data-theme") && live) {
      canvas!.layout();
      again();
    }
    wake();
  });
  changed.observe(root, { attributes: true, attributeFilter: ["data-theme", "data-sky-still"] });

  addEventListener("pointermove", follow, { passive: true });
  for (const type of ["touchstart", "touchmove", "touchend", "touchcancel"] as const)
    addEventListener(type, touched, { passive: true });
  addEventListener("resize", resized);
  document.addEventListener("visibilitychange", shown);
  calm.addEventListener("change", moved);
  void document.fonts?.ready.then(() => count && paint());

  const told: Told = {
    lost() {
      live = false;
      host.removeAttribute("data-live");
      rest();
    },
    restored: take,
  };

  void make(host, told).then(
    (made) => {
      if (gone) return made?.dispose();
      if (!made) return void (root.dataset.sky = "none");
      canvas = made;
      // Under the wash round the book, as the drawing lies.
      host.insertBefore(made.element, host.querySelector(".sky-quiet"));
      take();
    },
    () => void (gone || (root.dataset.sky = "none")),
  );

  return {
    show(next) {
      count = next;
      paint();
    },
    light(from, to) {
      count = to;
      paint(from);
    },
    hold(next) {
      held = next;
      wake();
    },
    dim(share) {
      dimTo = share;
      // Without a canvas the drawing is dimmed all the same, at once.
      if (!live) shade(share);
      wake();
    },
    busy(next) {
      state.busy = next;
      wake();
    },
    dispose() {
      gone = true;
      removeEventListener("pointermove", follow);
      for (const type of ["touchstart", "touchmove", "touchend", "touchcancel"] as const)
        removeEventListener(type, touched);
      removeEventListener("resize", resized);
      document.removeEventListener("visibilitychange", shown);
      calm.removeEventListener("change", moved);
      changed.disconnect();
      rest();
      cancelAnimationFrame(relaying);
      canvas?.element.remove();
      canvas?.dispose();
      canvas = null;
      live = false;
      host.removeAttribute("data-live");
      count = 0;
    },
  };
}
