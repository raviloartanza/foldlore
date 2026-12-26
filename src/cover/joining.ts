/**
 * The joining of the stars on the drawn cover (PRD FR-38; docs/ARCHITECTURE.md, API
 * Contracts, `createCover`): the near star answers, a taut thread follows the pointer, meets a
 * star and lies down as a line of gold, and at the end the figure turns to foil. It works on
 * the elements of the first paint and keeps the figure itself; React is told of each step and
 * never of a pointer's move. The rules of a figure are in `src/book`. It also speaks to the 3D
 * book that may stand behind the drawing: what figure it holds, and the sheet of its gold.
 */
import { CLOSED_BOOK } from "@/book/closed-book";
import {
  canOpen,
  constellationOf,
  COVER_STARS,
  NO_FIGURE,
  onRequest,
  SQUARE,
  startAt,
  step,
  takeBack,
  type Constellation,
  type Figure,
  type Line,
} from "@/book/constellation";
import { encodeFigure, paintGold } from "./first-paint";
import { drawGold, drawLeaving, drawWave } from "./gold";

/** What is said of the figure after each change. */
export type Joining = {
  joined: readonly number[];
  end: number | null;
  /** The last change was the visitor's own hand: it can be taken back. */
  hand: boolean;
  /** A figure has been made on request: asking again gives another. */
  drawn: boolean;
};

export const UNJOINED: Joining = { joined: [], end: null, hand: false, drawn: false };

/** How a star is met, in CSS pixels (DESIGN.md, Effects, "Star that answers"). */
const MOUSE = { reach: 90, snap: 24, hit: 28 };
const FINGER = { reach: 56, snap: 26, hit: 30 };
/** A press that moves further than this is a drag, and no tap. */
const SLOP = 8;
/** How far above a finger the star that answers it is shown. */
const ABOVE = 72;

const { width: WIDTH, figure: PLACE, title: LETTERING } = CLOSED_BOOK;
/** The drawing of each size of star (closed-book.tsx). */
const CUTS = { 1: "#as-cut-1", 2: "#as-cut-2", 3: "#as-cut-3" };

/** Cover units to one unit of the figure's square. */
const UNIT = PLACE.side / SQUARE;

export type Cover = ReturnType<typeof createCover>;

export function createCover(
  host: HTMLElement,
  {
    onStar,
    onFinish,
    inScene,
  }: {
    onStar: (joining: Joining) => void;
    /** The figure is finished: it is to be kept. `gilded` ends with the wave of light. */
    onFinish: (constellation: Constellation, gilded: Promise<void>, byScene: boolean) => void;
    /** Whether the wave is to run in the leather of the 3D book, and not over the drawing. */
    inScene?: () => boolean;
  },
) {
  const root = document.documentElement;
  const find = <T extends Element = SVGElement>(selector: string) => host.querySelector<T>(selector)!;
  const stars = [...host.querySelectorAll<SVGGElement>(".cover-star")];
  const laid = find("[data-laid]");
  const sparks = find("[data-sparks]");
  const thread = find<SVGLineElement>("[data-thread]");
  const shadow = find<SVGLineElement>("[data-thread-shadow]");
  const reaching = find<SVGLineElement>("[data-reach]");
  const ring = find("[data-ring]");
  const light = find<HTMLElement>(".cover-light");
  const loupe = find<HTMLElement>(".cover-loupe");
  const glint = find<HTMLElement>(".cover-glint");
  const shown = loupe.querySelector("use")!;

  let figure: Figure = NO_FIGURE;
  /** The figure the cover holds in gold: not until the wave has run over it. */
  let gilt: Constellation | null = null;
  let hand = false;
  let drawn = false;
  /** The steps of a figure on request that are still to be drawn. */
  let pending: number[] = [];
  let drawing: ReturnType<typeof setTimeout> | undefined;
  /** The wave of gilding, while it runs. */
  let wave: { done: () => void; timer: ReturnType<typeof setTimeout> } | null = null;
  let running: Animation | null = null;

  let near = -1;
  /** The press under way; one object, filled again for each. */
  const press = { id: -1, star: -1, x: 0, y: 0, dragged: false, stepped: false };
  /** A click that a pointer has already answered is not answered again. */
  let byPointer = false;
  /** Where the thread ends, in the square, and the move that snaps it to a star. */
  const end = { x: 0, y: 0, to: -1 };
  const snap = { frame: 0, since: 0, x: 0, y: 0, lasts: 1 };

  /** The cover's place in the window, read once and kept until it may have moved. */
  let place: DOMRect | null = null;
  const measure = () => (place ??= host.getBoundingClientRect());
  const moved = () => (place = null);
  /** Units of the square to one CSS pixel. */
  const scale = () => WIDTH / measure().width / UNIT;
  const squareX = (clientX: number) => (clientX - measure().left) * scale() - PLACE.x / UNIT;
  const squareY = (clientY: number) => (clientY - measure().top) * scale() - PLACE.y / UNIT;

  const quiet = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  /** A duration of DESIGN.md (Motion) in milliseconds, as the tokens give it: "900ms" or ".9s". */
  const duration = (name: string) => {
    const token = getComputedStyle(root).getPropertyValue(`--duration-${name}`).trim();
    return parseFloat(token) * (token.endsWith("ms") ? 1 : 1000) || 0;
  };

  const coloured = () => root.dataset.figure !== undefined;
  /** Pixels of the sheet of gold to a page unit: as fine as the screen shows the cover, and no finer than a phone can hold. */
  const fineness = () => {
    const finest = window.innerWidth < 768 ? 0.6 : 1;
    return Math.min(finest, Math.max(0.55, (host.clientWidth * window.devicePixelRatio) / WIDTH));
  };
  /** The typeface the title is set in. */
  const family = () => getComputedStyle(find(".closed-book-title")).fontFamily;
  const tell = () => onStar({ joined: figure.joined, end: figure.end, hand, drawn });

  /** The star nearest the point within `reach` of it, or none. */
  function nearest(x: number, y: number, reach: number) {
    let best = -1;
    let least = reach * reach;
    for (let at = 0; at < COVER_STARS.length; at++) {
      const dx = COVER_STARS[at].x - x;
      const dy = COVER_STARS[at].y - y;
      if (dx * dx + dy * dy <= least) {
        best = at;
        least = dx * dx + dy * dy;
      }
    }
    return best;
  }

  function answer(star: number) {
    if (star === near) return;
    stars[near]?.removeAttribute("data-near");
    stars[star]?.setAttribute("data-near", "");
    near = star;
  }

  /* ——— The thread ——— */

  const put = (line: SVGElement, x1: number, y1: number, x2: number, y2: number) => {
    line.setAttribute("x1", String(x1));
    line.setAttribute("y1", String(y1));
    line.setAttribute("x2", String(x2));
    line.setAttribute("y2", String(y2));
  };

  function stretch(x: number, y: number) {
    end.x = x;
    end.y = y;
    const from = COVER_STARS[figure.end!];
    put(thread, from.x, from.y, x, y);
    put(shadow, from.x, from.y, x, y);
    thread.setAttribute("data-taut", "true");
    shadow.setAttribute("data-taut", "true");
  }

  function slacken() {
    cancelAnimationFrame(snap.frame);
    snap.frame = 0;
    end.to = -1;
    thread.removeAttribute("data-taut");
    shadow.removeAttribute("data-taut");
    reaching.removeAttribute("data-taut");
  }

  /** One frame of the snap: the thread's end eases onto the star. */
  function closeIn(now: number) {
    const star = COVER_STARS[end.to];
    if (!star || figure.end === null) return;
    const t = Math.min(1, (now - snap.since) / snap.lasts);
    const eased = 1 - (1 - t) * (1 - t) * (1 - t);
    stretch(snap.x + (star.x - snap.x) * eased, snap.y + (star.y - snap.y) * eased);
    snap.frame = t < 1 ? requestAnimationFrame(closeIn) : 0;
  }

  /** The thread to the pointer, or snapped to the star it has met. */
  function draw(x: number, y: number, met: number) {
    // On the star it starts from there is no thread to see.
    if (met === figure.end && met >= 0) return slacken();
    if (met >= 0) {
      if (end.to === met) {
        if (!snap.frame) stretch(COVER_STARS[met].x, COVER_STARS[met].y);
        return;
      }
      end.to = met;
      if (!thread.hasAttribute("data-taut") || quiet()) return stretch(COVER_STARS[met].x, COVER_STARS[met].y);
      cancelAnimationFrame(snap.frame);
      snap.x = end.x;
      snap.y = end.y;
      snap.since = performance.now();
      snap.lasts = duration("line") || 1;
      snap.frame = requestAnimationFrame(closeIn);
      return;
    }
    cancelAnimationFrame(snap.frame);
    snap.frame = 0;
    end.to = -1;
    stretch(x, y);
  }

  /** Before the first star there is no thread: a near star reaches toward the pointer. */
  function reach(x: number, y: number) {
    const star = COVER_STARS[near];
    const length = star ? Math.hypot(x - star.x, y - star.y) : 0;
    if (length < 104) return reaching.removeAttribute("data-taut");
    // From beyond the tips of the opened rays, most of the way to the pointer.
    const from = 84 / length;
    put(
      reaching,
      star.x + (x - star.x) * from,
      star.y + (y - star.y) * from,
      star.x + (x - star.x) * 0.88,
      star.y + (y - star.y) * 0.88,
    );
    reaching.setAttribute("data-taut", "true");
  }

  /* ——— The figure as it is drawn ——— */

  const svg = (name: string, parent: Element, attributes: Record<string, string>) => {
    const element = document.createElementNS("http://www.w3.org/2000/svg", name);
    for (const key in attributes) element.setAttribute(key, attributes[key]);
    return parent.appendChild(element);
  };

  /** Takes an element away once it has faded, or at once where nothing fades. */
  const leave = (element: Element) => {
    element.classList.add("leaving");
    const fades = element.getAnimations?.({ subtree: true }) ?? [];
    if (!fades.length) element.remove();
    else void Promise.allSettled(fades.map((fade) => fade.finished)).then(() => element.remove());
  };

  const path = ([a, b]: Line) =>
    `M${COVER_STARS[a].x} ${COVER_STARS[a].y}L${COVER_STARS[b].x} ${COVER_STARS[b].y}`;

  /** A line lies down on the leather, and a spark runs along it. */
  function lay(line: Line, landing: boolean) {
    const group = svg("g", laid, { class: landing ? "laid landing" : "laid drawing", "data-line": line.join("-") });
    svg("path", group, { class: "line-lip", d: path(line), pathLength: "100", transform: "translate(-1.8 -2.2)" });
    svg("path", group, { class: "line-gold", d: path(line), pathLength: "100" });
    svg("path", group, { class: "line-shine", d: path(line), pathLength: "100", transform: "translate(-0.7 -0.9)" });
    if (quiet()) return;
    const spark = svg("g", sparks, { class: "spark" });
    svg("path", spark, { class: "spark-glow", d: path(line), pathLength: "100" });
    svg("path", spark, { class: "spark-core", d: path(line), pathLength: "100" });
    const runs = spark.getAnimations?.({ subtree: true }) ?? [];
    if (!runs.length) spark.remove();
    else void Promise.allSettled(runs.map((run) => run.finished)).then(() => spark.remove());
  }

  /** Brings what is on the cover to the figure as it now is. */
  function redraw({ landing = false } = {}) {
    for (let at = 0; at < stars.length; at++) {
      stars[at].toggleAttribute("data-lit", figure.joined.includes(at));
    }
    const last = figure.end === null ? null : COVER_STARS[figure.end];
    ring.toggleAttribute("data-lit", last !== null);
    if (last) ring.setAttribute("transform", `translate(${last.x} ${last.y})`);

    const wanted = new Map(figure.lines.map((line) => [line.join("-"), line]));
    for (const group of laid.querySelectorAll("[data-line]:not(.leaving)")) {
      if (!wanted.delete(group.getAttribute("data-line")!)) leave(group);
    }
    for (const line of wanted.values()) lay(line, landing);
    if (figure.end === null) slacken();
  }

  /** Whether the thread is on the star, or on its way to it. */
  const lies = (star: number) =>
    thread.hasAttribute("data-taut") &&
    (end.to === star || (end.x === COVER_STARS[star].x && end.y === COVER_STARS[star].y));

  /** A step, by hand or as part of a figure on request. */
  function go(to: number, { own = true, landing = lies(to) } = {}) {
    const next = step(figure, to);
    if (next === figure) return;
    figure = next;
    hand = own;
    slacken();
    redraw({ landing });
    tell();
  }

  /** Draws at once what is left of a figure on request. */
  function cut() {
    clearTimeout(drawing);
    while (pending.length) go(pending.shift()!, { own: false });
  }

  function drawNext() {
    go(pending.shift()!, { own: false });
    if (pending.length) drawing = setTimeout(drawNext, duration("draw-step"));
  }

  /* ——— The pointer ——— */

  function down(event: PointerEvent) {
    if (event.button !== 0 || !event.isPrimary || coloured()) return;
    moved();
    cut();
    const meet = event.pointerType === "touch" ? FINGER : MOUSE;
    const at = nearest(squareX(event.clientX), squareY(event.clientY), meet.hit * scale());
    if (at < 0) return;
    byPointer = true;
    press.id = event.pointerId;
    press.star = at;
    press.x = event.clientX;
    press.y = event.clientY;
    press.dragged = false;
    // A star not yet joined is joined as it is pressed, and can be drawn on from. One joined
    // already waits: a tap closes a shape there, a drag starts from it.
    press.stepped = !figure.joined.includes(at);
    if (press.stepped) go(at);
    host.setPointerCapture?.(event.pointerId);
    answer(at);
    if (event.pointerType === "touch") held(event);
  }

  /** The star under a finger, shown above it. */
  function held(event: PointerEvent) {
    if (near < 0 || event.pointerType !== "touch" || press.id < 0) return loupe.removeAttribute("data-held");
    const { left, top } = measure();
    loupe.style.transform = `translate3d(${event.clientX - left}px, ${event.clientY - top - ABOVE}px, 0)`;
    shown.setAttribute("href", CUTS[COVER_STARS[near].magnitude]);
    loupe.toggleAttribute("data-lit", figure.joined.includes(near));
    loupe.setAttribute("data-held", "");
  }

  function move(event: PointerEvent) {
    const { left, top, width, height } = measure();
    const x = event.clientX - left;
    const y = event.clientY - top;
    // The cover's light goes with whatever points at it.
    const over = x > -48 && y > -48 && x < width + 48 && y < height + 48;
    host.toggleAttribute("data-lit", over);
    if (over) light.style.transform = `translate3d(${x}px, ${y}px, 0)`;
    if (coloured() || pending.length) return;

    const pressing = press.id === event.pointerId;
    // A finger is a pointer only while it is down.
    if (!pressing && (event.pointerType === "touch" || press.id >= 0)) return;
    if (!pressing && !over) {
      answer(-1);
      slacken();
      return;
    }
    if (pressing && !press.dragged) {
      const dx = event.clientX - press.x;
      const dy = event.clientY - press.y;
      if (dx * dx + dy * dy <= SLOP * SLOP) return;
      press.dragged = true;
      const from = startAt(figure, press.star);
      if (from !== figure) {
        figure = from;
        slacken();
        redraw();
        tell();
      }
    }

    const meet = event.pointerType === "touch" ? FINGER : MOUSE;
    const units = scale();
    const sx = squareX(event.clientX);
    const sy = squareY(event.clientY);
    const at = nearest(sx, sy, meet.reach * units);
    answer(at);
    let met = -1;
    if (at >= 0) {
      const dx = COVER_STARS[at].x - sx;
      const dy = COVER_STARS[at].y - sy;
      if (dx * dx + dy * dy <= meet.snap * units * meet.snap * units) met = at;
    }
    // Drawn over a star, the thread lies down there and goes on from it.
    if (pressing && met >= 0) go(met, { landing: true });
    if (figure.end === null) reach(sx, sy);
    else draw(sx, sy, met);
    if (pressing) held(event);
  }

  function release(event: PointerEvent) {
    if (event.pointerId !== press.id) return;
    const tapped = event.type === "pointerup" && !press.dragged && !press.stepped;
    press.id = -1;
    if (tapped) go(press.star);
    loupe.removeAttribute("data-held");
    // A finger lifted leaves no thread and no near star behind it.
    if (event.pointerType === "touch" || event.type !== "pointerup") {
      answer(-1);
      slacken();
    }
    // The click that goes with this press comes before the next turn of the page.
    setTimeout(() => (byPointer = false));
  }

  /** The cover has lost the pointer it held. A star under a finger letting go of it is not that. */
  function lost(event: PointerEvent) {
    if (event.target === host) release(event);
  }

  /**
   * The cover scrolls nothing while its stars are joined (cover.css), yet the browser still takes
   * a quick stroke for a fling and spends the next tap on stopping it: a tap on "Open the book"
   * made right after drawing would be lost.
   */
  function stroke(event: TouchEvent) {
    if (!coloured()) event.preventDefault();
  }

  function away() {
    host.removeAttribute("data-lit");
    if (press.id >= 0) return;
    answer(-1);
    slacken();
  }

  host.addEventListener("pointerdown", down);
  host.addEventListener("touchmove", stroke, { passive: false });
  // A press taken away, by the system or another window, is over too.
  host.addEventListener("lostpointercapture", lost);
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", release);
  window.addEventListener("pointercancel", release);
  window.addEventListener("resize", moved);
  window.addEventListener("scroll", moved, { passive: true, capture: true });
  document.documentElement.addEventListener("pointerleave", away);

  /* ——— The gilding ——— */

  /** When the wave, easing out, is at this share of the figure's length, as a share of its time. */
  const at = (share: number) => 1 - (1 - share) ** (1 / 1.5);

  /**
   * A wave of light runs from the first star to the last, and where it passes thread becomes
   * foil. The light then goes on along the line until it is stopped (`settle`).
   */
  function gild(constellation: Constellation) {
    const { stars: points, lines } = constellation;
    paintGold(host, encodeFigure(constellation));
    root.dataset.figure = "gilding";
    if (quiet()) {
      return new Promise<void>((resolve) =>
        setTimeout(() => {
          gilt = constellation;
          resolve();
        }, duration("reduced")),
      );
    }

    const whole = duration("gilding");
    const arrive = duration("spark");
    const run = Math.max(0, whole - arrive);
    const lengths = lines.map(([a, b]) => Math.hypot(points[b].x - points[a].x, points[b].y - points[a].y));
    const total = lengths.reduce((sum, length) => sum + length, 0);
    const reached = new Map<number, number>();
    const golden = host.querySelectorAll<SVGGElement>("[data-gold] .gold-line");
    let gone = 0;
    lines.forEach(([a, b], index) => {
      const after = at(gone / total) * run;
      const until = at((gone += lengths[index]) / total) * run;
      golden[index]?.style.setProperty("--after", `${after}ms`);
      golden[index]?.style.setProperty("--for", `${until - after}ms`);
      if (!reached.has(a)) reached.set(a, after);
      if (!reached.has(b)) reached.set(b, until);
    });
    host.querySelectorAll<SVGGElement>("[data-gold] .gold-star").forEach((star, index) => {
      star.style.setProperty("--after", `${reached.get(index) ?? 0}ms`);
    });
    shine(constellation, lengths, total, run);

    return new Promise<void>((resolve) => {
      const done = () => {
        if (!wave) return;
        clearTimeout(wave.timer);
        wave = null;
        gilt = constellation;
        window.removeEventListener("pointerdown", hurry, true);
        window.removeEventListener("keydown", hurry, true);
        resolve();
      };
      wave = { done, timer: setTimeout(done, whole) };
      // A click or a key during the wave jumps to its end.
      window.addEventListener("pointerdown", hurry, true);
      window.addEventListener("keydown", hurry, true);
    });
  }

  function hurry() {
    // Only the wave: the light that goes on after it is no thing to be waited for.
    for (const animation of host.getAnimations?.({ subtree: true }) ?? []) {
      if (animation !== running && animation.effect?.getTiming().iterations !== Infinity) animation.finish();
    }
    wave?.done();
  }

  /**
   * The wave is the 3D book's to run (the opening): the thread stays as it was laid, and a light
   * keeps running along it until the book in the scene takes it over.
   */
  function awaitScene(constellation: Constellation) {
    const { stars: points, lines } = constellation;
    paintGold(host, null);
    gilt = constellation;
    root.dataset.figure = "gilding";
    const lengths = lines.map(([a, b]) => Math.hypot(points[b].x - points[a].x, points[b].y - points[a].y));
    shine(constellation, lengths, lengths.reduce((sum, length) => sum + length, 0), Math.max(0, duration("gilding") - duration("spark")));
    return Promise.resolve();
  }

  /** The head of the wave: a light that travels the lines, and keeps on until it is stopped. */
  function shine({ stars: points, lines }: Constellation, lengths: number[], total: number, run: number) {
    if (!glint.animate) return;
    const perPixel = scale();
    const x = (point: number) => (PLACE.x / UNIT + points[point].x) / perPixel;
    const y = (point: number) => (PLACE.y / UNIT + points[point].y) / perPixel;
    let gone = 0;
    const frames = lines.flatMap(([a, b], index) => {
      // In step with the foil: at each star when the wave reaches it.
      const from = at(gone / total);
      const to = at(Math.min(1, (gone += lengths[index]) / total));
      return [
        { transform: `translate3d(${x(a)}px, ${y(a)}px, 0)`, offset: from, opacity: 1 },
        { transform: `translate3d(${x(b)}px, ${y(b)}px, 0)`, offset: to, opacity: 1 },
      ];
    });
    const first = glint.animate(frames, { duration: run, fill: "forwards" });
    void first.finished.then(
      () => {
        if (root.dataset.figure === undefined) return;
        running = glint.animate(frames, { duration: Math.max(run * 2, (total / SQUARE) * run), iterations: Infinity });
      },
      () => {},
    );
  }

  function still() {
    running = null;
    glint.getAnimations?.().forEach((animation) => animation.cancel());
  }

  return {
    /**
     * The keyboard stands on a star, or has left it: the star answers as to a near pointer, and
     * the thread runs to it.
     */
    attend(star: number) {
      if (coloured() || press.id >= 0) return;
      answer(star);
      if (figure.end === null || star < 0 || star === figure.end) return slacken();
      stretch(COVER_STARS[star].x, COVER_STARS[star].y);
    },

    /** A star is pressed by its button: by the keyboard, or by a screen reader. */
    press(star: number) {
      if (byPointer || coloured()) return;
      cut();
      go(star);
    },

    take() {
      if (coloured()) return;
      cut();
      if (!figure.back) return;
      figure = takeBack(figure);
      hand = figure.joined.length > 0;
      slacken();
      redraw();
      tell();
    },

    /** Draws a figure for the visitor, star by star. */
    draw() {
      if (coloured()) return;
      clearTimeout(drawing);
      pending = onRequest(Math.random, figure);
      figure = NO_FIGURE;
      drawn = true;
      hand = false;
      answer(-1);
      redraw();
      if (quiet()) cut();
      else drawNext();
    },

    /** Ends the figure: it turns to gold, and is handed on to be kept. */
    finish() {
      if (coloured()) return;
      cut();
      if (!canOpen(figure)) return;
      const constellation = constellationOf(figure);
      answer(-1);
      slacken();
      const byScene = inScene?.() ?? false;
      onFinish(constellation, byScene ? awaitScene(constellation) : gild(constellation), byScene);
    },

    /** The open book is there: the light on the cover stops. */
    settle() {
      still();
      if (root.dataset.figure !== "gilding") return;
      // Where the scene ran the wave, the drawing has its gold laid only now.
      if (gilt && !host.querySelector("[data-gold] > *")) paintGold(host, encodeFigure(gilt));
      root.dataset.figure = "gold";
    },

    /** The figure could not be kept: it is as it was before it was finished. */
    unfinish() {
      wave?.done();
      still();
      gilt = null;
      delete root.dataset.figure;
      paintGold(host, null);
    },

    /** The figure of the book as it is kept, or an unopened cover. */
    show(constellation: Constellation | null) {
      // The wave has its own way to the gold.
      if (root.dataset.figure === "gilding") return;
      if (constellation) {
        gilt = constellation;
        paintGold(host, encodeFigure(constellation));
        root.dataset.figure = "gold";
        answer(-1);
        slacken();
        return;
      }
      if (root.dataset.figure !== "gold") return;
      delete root.dataset.figure;
      paintGold(host, null);
      gilt = null;
      figure = NO_FIGURE;
      hand = drawn = false;
      redraw();
      tell();
    },

    /** The element round the cover that the 3D book fills. */
    frame: () => find<HTMLElement>(".closed-book-frame"),

    holds: () => gilt,

    /** The sheet of the cover's gold: the figure it holds and the title (gold.ts). */
    gold(title: string) {
      const sheet = document.createElement("canvas");
      drawGold(sheet, gilt, title, family(), fineness());
      return sheet;
    },

    /** The sheet for a new book's movement: what the cover holds, about to leave it (gold.ts). */
    leaving(title: string) {
      const sheet = document.createElement("canvas");
      drawLeaving(sheet, gilt, title, family(), fineness());
      return sheet;
    },

    /** The map of the gilding's wave over the figure the cover holds (gold.ts), for the scene. */
    wave() {
      if (!gilt) return null;
      const map = document.createElement("canvas");
      drawWave(map, gilt, Math.min(0.7, fineness()));
      return map;
    },

    /** Resolves once the title can be drawn in its own typeface, or cannot be had. */
    lettering(title: string): Promise<unknown> {
      if (!title || !document.fonts) return Promise.resolve();
      return document.fonts.load(`${LETTERING.size}px ${family()}`, title).catch(() => {});
    },

    /**
     * The 3D book stands behind the drawing, or no longer does: the drawing says what its
     * material has, and the styles take away what would be drawn twice. `fade` crosses the one
     * into the other, as at its arrival.
     */
    stands(on: boolean, fade = false) {
      if (!on) return void delete host.dataset.scene;
      host.style.setProperty("--swap", fade ? "var(--duration-handover)" : "0s");
      host.dataset.scene = gilt ? "gold" : "blind";
    },

    dispose() {
      clearTimeout(drawing);
      wave?.done();
      still();
      slacken();
      host.removeEventListener("pointerdown", down);
      host.removeEventListener("touchmove", stroke);
      host.removeEventListener("lostpointercapture", lost);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", release);
      window.removeEventListener("pointercancel", release);
      window.removeEventListener("resize", moved);
      window.removeEventListener("scroll", moved, { capture: true });
      document.documentElement.removeEventListener("pointerleave", away);
      laid.replaceChildren();
      sparks.replaceChildren();
    },
  };
}
