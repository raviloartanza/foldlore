/**
 * Gold that rises (DESIGN.md, Effects and Motion: A new book), as one timeline with one clock:
 * the clasp gives, the book rises and tilts into the light, the foil of figure and title comes
 * loose from the head down in flecks that stream up and go out in the sky, the book settles to
 * its blank cover, and the clasp locks. Every value is a function of the time alone, and every
 * random choice is seeded, so that the movement can be stood at any moment. Scene units
 * (view.ts); no Three.js and no page, so that it is tested by itself.
 */
import { gsap } from "gsap";
import { CLOSED_BOOK } from "@/book/closed-book";
import { PAGE_WIDTH } from "@/book/types";
import type { FleckPose } from "./flecks";
import { seeded } from "./textures";
import { BOOK } from "./view";

/** Where every part of the movement stands. All 0 to 1, but the front, which is told below. */
export type Rising = {
  /** What stood below the closed book, going. */
  gone: number;
  /** The clasp, from shut to fallen open. */
  clasp: number;
  /** The book's own tilt giving way to the movement's. */
  poise: number;
  /** The book, from where it lies to risen and tilted. */
  rise: number;
  /** How far down the cover the gold has come loose (`releaseAt`); -1 before any has. */
  front: number;
  /** The cover's pressing, from the old figure and title to the blank book's. */
  blank: number;
  /** The page stars in the sky, going out. */
  stars: number;
  /** The warm light that goes with the gold as it comes loose. */
  glow: number;
};

/** The front's way: a little before the first spot lets go, to a little past the last. */
export const FRONT = { from: -0.06, to: 1.06 };

/**
 * What says when a spot of the cover lets its gold go: mostly how far down it is, a little how
 * far to the left, and a slow ripple so that the edge is torn and not ruled. The leather reads
 * the same numbers (leather.ts).
 */
export const RELEASE = { down: 0.8, across: 0.2, ripple: 0.04, waves: [0.021, 0.013, -0.009, 0.017] } as const;

const clamped = (share: number) => Math.min(1, Math.max(0, share));
const soft = (share: number) => share * share * (3 - 2 * share);
const straight = (share: number) => share;

/** When the spot at `x`, `y` (page units on the front board) lets go, on the front's way. */
export function releaseAt(x: number, y: number) {
  const [a, b, c, d] = RELEASE.waves;
  return (
    RELEASE.down * clamped(y / CLOSED_BOOK.height) +
    RELEASE.across * (1 - clamped(x / CLOSED_BOOK.width)) +
    RELEASE.ripple * Math.sin(x * a + y * b) * Math.sin(y * d + x * c)
  );
}

/** Each part's start and end, as shares of the whole. */
const PARTS = {
  gone: [0, 0.15],
  unlatch: [0, 0.16],
  poise: [0, 0.25],
  up: [0, 0.28],
  front: [0.12, 0.67],
  glow: [0.12, 0.3],
  dim: [0.56, 0.7],
  down: [0.62, 0.84],
  blank: [0.64, 0.84],
  stars: [0.72, 0.975],
  lock: [0.82, 0.95],
} as const;

export type RisingScore = ReturnType<typeof risingScore>;

export function risingScore(total: number, clasp: (share: number) => number = straight) {
  const state: Rising = { gone: 0, clasp: 0, poise: 0, rise: 0, front: -1, blank: 0, stars: 0, glow: 0 };
  // GSAP keeps its own things on what it moves: the moment that is handed out stays plain.
  const out: Rising = { ...state };
  const keys = Object.keys(out) as (keyof Rising)[];
  const timeline = gsap.timeline({ paused: true });
  const move = (key: keyof Rising, from: number, to: number, [start, end]: readonly [number, number], ease: (share: number) => number) =>
    timeline.fromTo(
      state,
      { [key]: from },
      { [key]: to, duration: ((end - start) * total) / 1000, ease, immediateRender: false, lazy: false },
      (start * total) / 1000,
    );

  move("gone", 0, 1, PARTS.gone, soft);
  move("clasp", 0, 1, PARTS.unlatch, clasp);
  move("clasp", 1, 0, PARTS.lock, clasp);
  move("poise", 0, 1, PARTS.poise, soft);
  move("rise", 0, 1, PARTS.up, soft);
  move("rise", 1, 0, PARTS.down, soft);
  move("glow", 0, 1, PARTS.glow, soft);
  move("glow", 1, 0, PARTS.dim, soft);
  move("blank", 0, 1, PARTS.blank, soft);
  move("stars", 0, 1, PARTS.stars, straight);

  const [starts, ends] = PARTS.front;
  const lasts = (ends - starts) * total;
  /** When the front is at a spot that lets go at `release`, in milliseconds. */
  const reachedAt = (release: number) => starts * total + ((release - FRONT.from) / (FRONT.to - FRONT.from)) * lasts;

  return {
    total,
    reachedAt,
    /** The movement as it stands `ms` after its start. The one object is written each time. */
    at(ms: number): Rising {
      const time = Math.min(total, Math.max(0, ms));
      timeline.time(time / 1000, true);
      for (let i = 0; i < keys.length; i++) out[keys[i]] = state[keys[i]];
      const share = (time - starts * total) / lasts;
      out.front = share < 0 ? -1 : FRONT.from + (FRONT.to - FRONT.from) * Math.min(1, share);
      return out;
    },
  };
}

/** How far the book turns into the light as it rises, and comes up and nearer. */
const RISEN = { tiltX: -0.13, tiltY: -0.11, up: 0.035, near: 0.18 };

/** How the book stands: its turns about its own middle, and how far up and nearer it has come. */
export type Stance = { x: number; y: number; up: number; near: number };

export const stance = (): Stance => ({ x: 0, y: 0, up: 0, near: 0 });

/** `from` is the tilt it had as the movement began. */
export function stanceAt({ poise, rise }: Rising, from: { x: number; y: number }, out: Stance = stance()): Stance {
  out.x = from.x * (1 - poise) + RISEN.tiltX * rise;
  out.y = from.y * (1 - poise) + RISEN.tiltY * rise;
  out.up = RISEN.up * rise;
  out.near = RISEN.near * rise;
  return out;
}

/** The book turns about its own middle (closed.ts). */
export const PIVOT = [BOOK.width / 2, 0, -BOOK.thickness / 2] as const;
/** How far over the cover's face a fleck lies before it lifts. */
const LIES = 0.001;

/** A spot of the cover, in page units, where it stands in the room. */
export function boardAt({ x, y }: { x: number; y: number }, { x: aboutX, y: aboutY, up, near }: Stance, out = { x: 0, y: 0, z: 0 }) {
  const across = x / PAGE_WIDTH - PIVOT[0];
  const high = (CLOSED_BOOK.height / 2 - y) / PAGE_WIDTH - PIVOT[1];
  const out_ = LIES - PIVOT[2];
  // Turned about y and then about x, as Three.js applies them.
  const turnedX = across * Math.cos(aboutY) + out_ * Math.sin(aboutY);
  const turnedZ = out_ * Math.cos(aboutY) - across * Math.sin(aboutY);
  out.x = PIVOT[0] + turnedX;
  out.y = PIVOT[1] + up + high * Math.cos(aboutX) - turnedZ * Math.sin(aboutX);
  out.z = PIVOT[2] + near + high * Math.sin(aboutX) + turnedZ * Math.cos(aboutX);
  return out;
}

/** A spot where foil lies, in page units on the front board. */
export type Spot = { x: number; y: number };

/** A sheet pixel with this much red is foil. */
const METAL = 80;

/**
 * `count` spots of foil, from the sheet of gold (`data` as `getImageData` gives it, `width`
 * pixels across, `perPixel` page units each): spread evenly over the order in which they let go,
 * so that the gold streams and does not burst.
 */
export function spotsOf(data: Uint8ClampedArray, width: number, perPixel: number, count: number, seed = 7): Spot[] {
  const random = seeded(seed);
  const metal: Spot[] = [];
  for (let i = 0; i < data.length / 4; i++) {
    if (data[i * 4] > METAL) metal.push({ x: (i % width) * perPixel, y: Math.floor(i / width) * perPixel });
  }
  if (!metal.length) return [];
  metal.sort((a, b) => releaseAt(a.x, a.y) - releaseAt(b.x, b.y));
  return Array.from({ length: count }, (_, i) => {
    const { x, y } = metal[Math.min(metal.length - 1, Math.floor(((i + random()) / count) * metal.length))];
    // Within its pixel.
    return { x: x + random() * perPixel, y: y + random() * perPixel };
  });
}

/** What the window shows of the plane of the cover, in scene units. */
export type Sky = { left: number; right: number; top: number; bottom: number };

/** A fleck's place and turn (flecks.ts), and how far it has become a point of light. */
export type RisingPose = FleckPose & { glint: number };

export const risingPose = (): RisingPose => ({ x: 0, y: 0, z: 0, ax: 0, ay: 0, az: 1, angle: 0, scale: 0, glint: 0 });

/** How long one is in the air, in milliseconds: the least and the most. */
const LIFE = [620, 940];
/** Where on its way it becomes a point of light, and where it begins to go out. */
const GLINTS = 0.62;
const GOES = 0.8;
/** How far to either side of the book's middle they end at the most, and how little above where they lay. */
const REACH = 1.5;
const RISES = 0.16;
/** How many cross over to the stream on the other side. */
const CROSSES = 0.18;

export function createRisingFlecks(spots: readonly Spot[], sky: Sky, score: RisingScore, from: { x: number; y: number }, seed = 11) {
  const random = seeded(seed);
  const between = (low: number, high: number) => low + (high - low) * random();
  const at = stance();
  const middle = PIVOT[0];
  const left = Math.max(sky.left + 0.04, middle - REACH);
  const right = Math.min(sky.right - 0.04, middle + REACH);
  const within = (x: number) => Math.min(right, Math.max(left, x));
  const head = BOOK.height / 2;

  const flecks = spots.map((spot) => {
    const birth = score.reachedAt(releaseAt(spot.x, spot.y)) + between(0, 30);
    const start = boardAt(spot, stanceAt(score.at(birth), from, at));
    // Off the leather first, toward the eye and up.
    const lift = { x: start.x + between(-0.16, 0.16), y: start.y + between(0.08, 0.3), z: start.z + between(0.12, 0.5) };
    // Then into one of two streams that run up past the head of the book, its own side's for
    // the most part, so that the gold is seen to flow and not to scatter.
    const side = (start.x < middle ? -1 : 1) * (random() < CROSSES ? -1 : 1);
    const stream = {
      x: within(middle + side * (BOOK.width * 0.42 + between(-0.1, 0.12))),
      y: Math.max(start.y + RISES, head + between(-0.12, 0.12)),
      z: between(0.1, 0.34),
    };
    // Where the stream opens into the sky, past the book's head.
    const end = {
      x: within(middle + side * between(BOOK.width * 0.35, REACH)),
      y: Math.max(stream.y, between(head + 0.03, sky.top - 0.02)),
      z: between(-0.35, 0.2),
    };
    const turn = between(0, Math.PI * 2);
    const rise = between(-0.35, 0.35);
    const size = random();
    return {
      birth,
      life: Math.min(between(LIFE[0], LIFE[1]), score.total - 20 - birth),
      start,
      lift,
      stream,
      end,
      // About an axis that lies mostly in the cover's face, so that it lies flat and then turns over.
      ax: Math.cos(turn) * Math.cos(rise),
      ay: Math.sin(turn) * Math.cos(rise),
      az: Math.sin(rise),
      spin: between(6, 15) * (random() < 0.5 ? -1 : 1),
      phase: between(0, Math.PI * 2),
      size: 0.75 + 1.1 * size * size,
    };
  });

  return {
    count: flecks.length,
    /** Writes fleck `i` as it stands `ms` after the start; false while it is not in the air. */
    place(i: number, ms: number, out: RisingPose) {
      const fleck = flecks[i];
      const age = ms - fleck.birth;
      if (age < 0 || age >= fleck.life) return false;
      const share = age / fleck.life;
      // Slow to leave the leather, then drawn up, and slowing as it arrives.
      const way = soft(share);
      const rest = 1 - way;
      const [a, b, c, d] = [rest * rest * rest, 3 * rest * rest * way, 3 * rest * way * way, way * way * way];
      const swirl = Math.sin(share * 8 + fleck.phase) * 0.14 * share * share * (1 - share);
      out.x = a * fleck.start.x + b * fleck.lift.x + c * fleck.stream.x + d * fleck.end.x + swirl;
      out.y = a * fleck.start.y + b * fleck.lift.y + c * fleck.stream.y + d * fleck.end.y;
      out.z = a * fleck.start.z + b * fleck.lift.z + c * fleck.stream.z + d * fleck.end.z;
      out.ax = fleck.ax;
      out.ay = fleck.ay;
      out.az = fleck.az;
      out.angle = (fleck.spin * Math.max(0, age - 40)) / 1000;
      const gone = clamped((share - GOES) / (1 - GOES));
      out.scale = fleck.size * (1 - soft(gone));
      out.glint = share < GLINTS ? 0 : Math.sin(Math.PI * clamped((share - GLINTS) / (1 - GLINTS)));
      return true;
    },
  };
}
