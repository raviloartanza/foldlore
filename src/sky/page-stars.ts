/**
 * The page stars (PRD FR-41): one gold star in the sky for each filled page. Their places are in
 * the chart's units, so they are laid as the chart is; which of them a window has room for is
 * found from where the book, the texts, and the controls stand in it, so that none lies under
 * one, at any size of window or of text. How many burn is kept beside the book in localStorage
 * (`asterism.stars`), so that the first paint has them.
 *
 * `chooseStars`, `paintStars`, and `startStars` also run as source text in the page
 * (starsScript), so they use nothing from outside themselves.
 */
import { MAX_PAGES } from "@/book/types";
import { PLACES } from "./places";

export const STARS_KEY = "asterism.stars";

/** Left, top, right, bottom. */
export type Box = readonly [number, number, number, number];

/** Where the chart lies on a window: its origin, px for one of its units, and the window. */
export type View = { x: number; y: number; scale: number; width: number; height: number };

/**
 * The first `count` places that are inside the window, under nothing that is kept clear, and
 * not on one another. Where the places run out, further ones are found, nearest the book first.
 */
export function chooseStars(
  places: readonly number[],
  count: number,
  view: View,
  keep: readonly Box[],
  radius: number,
) {
  const chosen: number[] = [];
  const taken: [number, number][] = [];
  const clear = radius + 4;
  // Inside the neatline at the window's edge, not on it, where the window is wide enough.
  const edge = view.width < 360 ? clear : clear + 10;
  const take = (ux: number, uy: number) => {
    const px = view.x + ux * view.scale;
    const py = view.y + uy * view.scale;
    if (chosen.length >= count * 2) return;
    if (px < edge || px > view.width - edge || py < edge || py > view.height - edge) return;
    if (keep.some((box) => px > box[0] - clear && px < box[2] + clear && py > box[1] - clear && py < box[3] + clear))
      return;
    if (taken.some(([x, y]) => Math.hypot(px - x, py - y) < radius * 2.4)) return;
    taken.push([px, py]);
    chosen.push(ux, uy);
  };

  for (let at = 0; at < places.length; at += 2) take(places[at], places[at + 1]);
  if (chosen.length >= count * 2) return chosen;

  const further: [number, number][] = [];
  for (let px = edge; px <= view.width - edge; px += radius * 2.4)
    for (let py = edge; py <= view.height - edge; py += radius * 2.4) further.push([px, py]);
  further.sort((a, b) => Math.hypot(a[0] - view.x, a[1] - view.y) - Math.hypot(b[0] - view.x, b[1] - view.y));
  for (const [px, py] of further) take((px - view.x) / view.scale, (py - view.y) / view.scale);
  return chosen;
}

/**
 * Lays `count` gold stars into the sky; those from the `was`th on are lit, one after another.
 * Gives how many were laid.
 */
export function paintStars(
  sky: Element,
  count: number,
  places: typeof PLACES,
  was: number,
  choose: typeof chooseStars,
): number {
  const layer = sky.querySelector<HTMLElement>(".sky-pages");
  const chart = layer?.querySelector("svg");
  if (!layer || !chart) return 0;
  chart.replaceChildren();
  const window_ = sky.getBoundingClientRect();
  const plate = chart.getBoundingClientRect();
  // The layer may be on its way (it follows the pointer, or settles for a finger): the stars are
  // placed by where it rests, which is where its styles lay it.
  const moved = layer.getBoundingClientRect();
  // The chart is 4000 units wide, from 2000 left of the book's middle and 1000 above it.
  const scale = plate.width / 4000;
  if (!scale) return 0;
  const view = {
    x: layer.offsetLeft + plate.left - moved.left + 2000 * scale,
    y: layer.offsetTop + plate.top - moved.top + 1000 * scale,
    scale,
    width: sky.clientWidth,
    height: sky.clientHeight,
  };
  const keep: Box[] = [];
  sky.ownerDocument.querySelectorAll(".closed-book-cover, [data-keep-clear]").forEach((element) => {
    const box = element.getBoundingClientRect();
    if (!box.width || !box.height) return;
    keep.push([box.left - window_.left, box.top - window_.top, box.right - window_.left, box.bottom - window_.top]);
  });
  const list =
    view.height <= view.width ? places.wide : view.width < 768 ? places.phone : places.upright;
  const radius = Math.min(14, Math.max(6, scale * 21));
  // A book has 60 pages at most (MAX_PAGES).
  const at = choose(list, Math.min(60, Math.max(0, count)), view, keep, radius);
  // The glyph is 60 units from its middle to its longest ray.
  const size = +(radius / 60 / scale).toFixed(4);

  const make = (name: string, parent: Element, attributes: Record<string, string>) => {
    const element = document.createElementNS("http://www.w3.org/2000/svg", name);
    for (const key in attributes) element.setAttribute(key, attributes[key]);
    return parent.appendChild(element);
  };
  for (let index = 0; index < at.length / 2; index++) {
    const star = make("g", chart, {
      class: "page-star",
      transform: `translate(${at[index * 2].toFixed(1)} ${at[index * 2 + 1].toFixed(1)}) scale(${size})`,
    }) as SVGElement;
    if (index >= was) {
      star.setAttribute("data-new", "");
      // Eight light one by one, and the rest together after them.
      star.style.setProperty("--nth", String(Math.min(8, index - was)));
      make("use", star, { class: "page-star-pale", href: "#as-star-1" });
      make("circle", star, { class: "page-star-ring", r: "60" });
    }
    const body = make("g", star, { class: "page-star-body" });
    make("use", body, { class: "page-star-edge", href: "#as-star-1" });
    make("use", body, { class: "gold-star", href: "#as-cut-1" });
  }
  return at.length / 2;
}

/** The count of the last visit, or nothing: what stands in storage is not taken on trust. */
export function readStars(): number | null {
  try {
    const stored = localStorage.getItem(STARS_KEY) ?? "";
    return /^\d{1,2}$/.test(stored) && +stored <= MAX_PAGES ? +stored : null;
  } catch {
    return null;
  }
}

export function rememberStars(count: number) {
  try {
    localStorage.setItem(STARS_KEY, String(count));
  } catch {
    // The browser refuses storage: the next visit learns the count from the book.
  }
}

/** The first paint: the stars of the last visit, before anything is shown. */
export function startStars(
  stage: Element,
  key: string,
  places: typeof PLACES,
  paint: typeof paintStars,
  choose: typeof chooseStars,
) {
  const sky = stage.querySelector(".sky");
  let stored = "";
  try {
    stored = localStorage.getItem(key) ?? "";
  } catch {
    return;
  }
  const count = /^\d{1,2}$/.test(stored) ? Number(stored) : 0;
  if (sky && count) paint(sky, count, places, count, choose);
}

export function starsScript(): string {
  return `(${startStars})(document.currentScript.parentElement, ${JSON.stringify(STARS_KEY)}, ${JSON.stringify(PLACES)}, ${paintStars}, ${chooseStars})`;
}
