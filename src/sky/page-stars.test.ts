// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_PAGES } from "@/book/types";
import { chooseStars, paintStars, readStars, rememberStars, STARS_KEY, type Box } from "./page-stars";
import { PLACES } from "./places";

/** A view as the chart is laid on a window: the book's middle, and px for one unit. */
const view = (width: number, height: number, centre: number, book: number) => ({
  x: width / 2,
  y: centre,
  scale: book / 1000,
  width,
  height,
});

const pairs = (flat: readonly number[]) =>
  Array.from({ length: flat.length / 2 }, (_, at) => [flat[at * 2], flat[at * 2 + 1]] as const);

/** Where the places stand on the screen. */
const onScreen = (units: number[], v: ReturnType<typeof view>) =>
  pairs(units).map(([x, y]) => [v.x + x * v.scale, v.y + y * v.scale] as const);

const under = ([x, y]: readonly [number, number], [left, top, right, bottom]: Box, by: number) =>
  x > left - by && x < right + by && y > top - by && y < bottom + by;

describe("chooseStars", () => {
  const plain = view(1000, 1000, 500, 500);

  it("gives the first places that fit, in their order", () => {
    const places = [-600, 0, -500, 0, -500, 200, 500, 0];
    expect(chooseStars(places, 2, plain, [], 10)).toEqual([-600, 0, -500, 0]);
  });

  it("leaves out what is under something or out of the window", () => {
    // In units: under the box, beyond the left edge, then two that fit.
    const places = [-600, 0, -1200, 0, 600, 0, 600, 200];
    expect(chooseStars(places, 2, plain, [[190, 480, 210, 520]], 10)).toEqual([600, 0, 600, 200]);
  });

  it("keeps the stars apart", () => {
    expect(chooseStars([600, 0, 610, 0, 600, 200], 2, plain, [], 10)).toEqual([600, 0, 600, 200]);
  });

  it("finds further places when those given run out", () => {
    const chosen = chooseStars([600, 0], 12, plain, [[250, 250, 750, 750]], 10);
    expect(chosen.length).toBe(24);
    for (const star of onScreen(chosen, plain)) expect(under(star, [250, 250, 750, 750], 10)).toBe(false);
  });
});

// The boxes of the closed stage as it stands at the three sizes (tests/e2e/sky.spec.ts has the
// real ones), and on the smallest phone.
const SCREENS: [string, ReturnType<typeof view>, readonly number[], Box[]][] = [
  [
    "laptop",
    view(1440, 900, 450, 612),
    PLACES.wide,
    [[493, 144, 947, 756], [409, 772, 855, 826], [879, 777, 1031, 821], [1062, 12, 1428, 66], [20, 16, 126, 58]],
  ],
  [
    "tablet",
    view(820, 1180, 590, 802),
    PLACES.upright,
    [[113, 189, 707, 991], [99, 1007, 545, 1061], [569, 1012, 721, 1056], [442, 12, 808, 66], [20, 16, 126, 58]],
  ],
  [
    "phone",
    view(390, 844, 281.3, 431.6),
    PLACES.phone,
    [[35, 66, 355, 497], [37, 653, 353, 693], [119, 707, 271, 751], [334, 12, 378, 56], [20, 14, 126, 54]],
  ],
  [
    "the smallest phone",
    view(320, 568, 219, 319),
    PLACES.phone,
    [[42, 60, 278, 379], [16, 403, 304, 483], [84, 495, 236, 539], [264, 12, 308, 56], [20, 14, 126, 54]],
  ],
];

describe.each(SCREENS)("on a %s", (_, screen, places, keep) => {
  it("has a place for every page, none under the book, a text, or a control", () => {
    const radius = Math.min(14, Math.max(6, screen.scale * 21));
    const stars = onScreen(chooseStars(places, MAX_PAGES, screen, keep, radius), screen);
    expect(stars.length).toBe(MAX_PAGES);
    for (const star of stars) {
      for (const box of keep) expect(under(star, box, radius)).toBe(false);
      expect(under(star, [radius, radius, screen.width - radius, screen.height - radius], 0)).toBe(true);
    }
  });
});

describe("the places", () => {
  it.each(Object.entries(PLACES))("begin beside the book (%s)", (_, list) => {
    const far = ([x, y]: readonly [number, number]) =>
      Math.hypot(Math.max(0, Math.abs(x) - 370), Math.max(0, Math.abs(y) - 500));
    const mean = (stars: ReturnType<typeof pairs>) => stars.reduce((sum, star) => sum + far(star), 0) / stars.length;
    const all = pairs(list);
    expect(mean(all.slice(0, 15))).toBeLessThan(mean(all.slice(15, 60)));
  });
});

describe("paintStars", () => {
  const rect = (left: number, top: number, width: number, height: number) => () =>
    DOMRect.fromRect({ x: left, y: top, width, height });

  function stage() {
    document.body.innerHTML = `<main><div class="sky"><div class="sky-pages"><svg viewBox="-2000 -1000 4000 2500"></svg></div></div></main>`;
    const sky = document.querySelector(".sky")!;
    Object.defineProperties(sky, { clientWidth: { value: 1440 }, clientHeight: { value: 900 } });
    sky.getBoundingClientRect = rect(0, 0, 1440, 900);
    // The chart is four books wide, round a book 600 px high in the middle.
    sky.querySelector("svg")!.getBoundingClientRect = rect(720 - 1200, 450 - 600, 2400, 1500);
    return sky;
  }

  const stars = (sky: Element) => [...sky.querySelectorAll<SVGElement>(".page-star")];

  it("lays them where they will rest, though their layer is still on its way there", () => {
    const sky = stage();
    const [x, y] = [720 + PLACES.wide[0] * 0.6, 450 + PLACES.wide[1] * 0.6];
    // Something kept clear 300 px under the first place, and the layer on its way from there.
    const kept = sky.parentElement!.appendChild(document.createElement("p"));
    kept.dataset.keepClear = "";
    kept.getBoundingClientRect = rect(x - 5, y + 295, 10, 10);
    sky.querySelector<HTMLElement>(".sky-pages")!.getBoundingClientRect = rect(0, 300, 1440, 900);
    sky.querySelector("svg")!.getBoundingClientRect = rect(720 - 1200, 450 - 600 + 300, 2400, 1500);
    paintStars(sky, 1, PLACES, 1, chooseStars);
    expect(stars(sky)[0].getAttribute("transform")).toContain(`translate(${PLACES.wide[0].toFixed(1)} ${PLACES.wide[1].toFixed(1)})`);
  });

  it("keeps clear of a control that stands beside the closed book's view", () => {
    const sky = stage();
    const [x, y] = [720 + PLACES.wide[0] * 0.6, 450 + PLACES.wide[1] * 0.6];
    const control = document.body.appendChild(document.createElement("button"));
    control.dataset.keepClear = "";
    control.getBoundingClientRect = rect(x - 22, y - 22, 44, 44);
    paintStars(sky, 1, PLACES, 1, chooseStars);
    expect(stars(sky)[0].getAttribute("transform")).not.toContain(`translate(${PLACES.wide[0].toFixed(1)} ${PLACES.wide[1].toFixed(1)})`);
  });

  it("puts one gold star for each page, and takes them away again", () => {
    const sky = stage();
    expect(paintStars(sky, 14, PLACES, 14, chooseStars)).toBe(14);
    expect(stars(sky)).toHaveLength(14);
    expect(sky.querySelectorAll(".page-star[data-new]")).toHaveLength(0);
    expect(sky.querySelector(".page-star use.gold-star")).not.toBeNull();
    paintStars(sky, 0, PLACES, 0, chooseStars);
    expect(stars(sky)).toHaveLength(0);
  });

  it("lights the new ones one after another, eight at most, the rest together", () => {
    const sky = stage();
    paintStars(sky, 15, PLACES, 3, chooseStars);
    const lit = stars(sky).filter((star) => star.hasAttribute("data-new"));
    expect(lit).toHaveLength(12);
    expect(lit.map((star) => +star.style.getPropertyValue("--nth"))).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 8, 8, 8]);
    // Each is a pale star first, that turns gold; one that already burns is not.
    expect(sky.querySelectorAll(".page-star-pale")).toHaveLength(12);
    expect(stars(sky)[0].querySelector(".page-star-pale")).toBeNull();
  });

  it("never paints more than a book has pages", () => {
    expect(paintStars(stage(), 1000, PLACES, 1000, chooseStars)).toBe(MAX_PAGES);
  });
});

describe("the count beside the book", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it("is kept and read back", () => {
    expect(readStars()).toBeNull();
    rememberStars(14);
    expect(localStorage.getItem(STARS_KEY)).toBe("14");
    expect(readStars()).toBe(14);
    rememberStars(0);
    expect(readStars()).toBe(0);
  });

  it.each(["-1", "61", "1.5", "lots", ""])("is not taken on trust (%s)", (stored) => {
    localStorage.setItem(STARS_KEY, stored);
    expect(readStars()).toBeNull();
  });

  it("is nothing where the browser refuses storage", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("refused");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("refused");
    });
    expect(() => rememberStars(2)).not.toThrow();
    expect(readStars()).toBeNull();
  });
});
