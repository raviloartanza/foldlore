// The sky behind both books (PRD FR-29, FR-41, FR-47, FR-48; DESIGN.md, Theme and Art
// Direction): what only a real browser can say of it.
import { expect, test, type Locator, type Page } from "@playwright/test";
import { close, cover, open, openBook, showControls, titleField, withoutGraphics, write } from "./helpers";

/** A book that has had so many filled pages: made by the application, and then told so. */
async function filled(page: Page, count: number) {
  await page.goto("/");
  await open(page);
  await close(page);
  // Its write is over once the closed book can be read back with its figure.
  await expect(titleField(page)).toBeVisible();
  await page.evaluate(async (count) => {
    const database = await new Promise<IDBDatabase>((done) => {
      const asked = indexedDB.open("asterism");
      asked.onsuccess = () => done(asked.result);
    });
    await new Promise<void>((done) => {
      const change = database.transaction("books", "readwrite");
      const books = change.objectStore("books");
      const all = books.getAll();
      all.onsuccess = () => books.put({ ...all.result[0], mostFilledPages: count });
      change.oncomplete = () => done();
    });
    database.close();
    localStorage.setItem("asterism.stars", String(count));
  }, count);
  await page.reload();
}

/** The gold stars: how many, how many lie under something, and how many are out of the sky. */
const layout = (page: Page) =>
  page.evaluate(() => {
    const boxes = (selector: string) =>
      [...document.querySelectorAll(selector)]
        .map((element) => element.getBoundingClientRect())
        .filter((box) => box.width && box.height);
    const stars = boxes(".page-star use.gold-star");
    const kept = boxes(".closed-book-cover, [data-keep-clear]");
    const sky = document.querySelector(".sky")!.getBoundingClientRect();
    return {
      stars: stars.length,
      under: stars.filter((star) =>
        kept.some(
          (box) => star.left < box.right && star.right > box.left && star.top < box.bottom && star.bottom > box.top,
        ),
      ).length,
      out: stars.filter(
        (star) => star.left < sky.left || star.right > sky.right || star.top < sky.top || star.bottom > sky.bottom,
      ).length,
    };
  });

const depth = (page: Page) => page.locator('.sky-depth[data-depth="22"]');

// Without graphics the chart is the drawing, and the open book is flat, which is quicker.
test.describe("the chart as it is drawn", () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(withoutGraphics);
  });

  test.describe("without JavaScript", () => {
    test.use({ javaScriptEnabled: false });

    test("has the chart, in its three depths, in the page as it is served", async ({ page }) => {
      await page.goto("/");
      await expect(page.locator(".sky-depth:not(.sky-pages)")).toHaveCount(3);
      expect(await page.locator(".sky-chart path").count()).toBeGreaterThan(20);
      await expect(page.locator(".page-star")).toHaveCount(0);
    });
  });

  test("is headed by the name in its upper left corner, clear of the book, on a low window too", async ({ page }) => {
    await page.goto("/");
    const clear = async () => {
      const name = (await page.getByRole("heading", { level: 1, name: "Asterism" }).boundingBox())!;
      const book = (await cover(page).boundingBox())!;
      expect(name.x).toBeLessThan(40);
      expect(name.y).toBeLessThan(40);
      expect(name.x + name.width <= book.x || name.y + name.height <= book.y).toBe(true);
    };
    await clear();
    await page.setViewportSize({ width: 844, height: 390 });
    await clear();
  });

  test("is parted round each letter of the words that stand on it, so that no star turns into one", async ({ page }, info) => {
    test.skip(info.project.name === "phone", "the link is behind a button there");
    // Several layers of the ground: one alone lets a bright star through.
    const parted = async (words: Locator) => {
      await expect(words).toBeVisible();
      const layers = await words.evaluate((element) => getComputedStyle(element).textShadow.split("px,").length);
      expect(layers).toBeGreaterThan(5);
    };
    await page.goto("/");
    // The line of a first visit, then what stands beside the book once it has its gold.
    await parted(page.locator(".joining-line"));
    await open(page);
    await close(page);
    await parted(page.getByRole("link", { name: "Report a problem" }));
    await parted(titleField(page));
  });

  test("has a gold star for each of 60 pages, none under the book, a text, or a control (FR-41)", async ({ page }) => {
    await filled(page, 60);
    await expect(page.getByText("60 filled pages.")).toBeAttached();
    await expect.poll(() => layout(page)).toEqual({ stars: 60, under: 0, out: 0 });
  });

  test("keeps the stars clear with text at twice the size on the narrowest phone", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await filled(page, 60);
    await page.addStyleTag({ content: "html { font-size: 200% }" });
    // The stars are laid again as the window changes.
    await page.setViewportSize({ width: 320, height: 569 });
    await expect.poll(() => layout(page)).toEqual({ stars: 60, under: 0, out: 0 });
  });

  test("has the stars of the last visit before the application's scripts run", async ({ page }) => {
    await filled(page, 14);
    await page.route("**/_next/static/**/*.js", (route) => route.abort());
    await page.reload();
    await expect(page.locator(".page-star")).toHaveCount(14);
    await expect.poll(() => layout(page)).toEqual({ stars: 14, under: 0, out: 0 });
  });

  test("lights a star for each page gained, one after another, as the book is closed", async ({ page }, info) => {
    await page.goto("/");
    await open(page);
    // Each is let go after it is written: what stays chosen has its own controls in place of these.
    await write(page, "Sea air", 1);
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Next page" }).click();
    // A window held upright shows one page, a laptop two.
    await write(page, "Salt", info.project.name === "laptop" ? 3 : 2);
    await page.keyboard.press("Escape");
    // So slow that the first is still lighting and the second still waiting when looked at.
    await page.addStyleTag({ content: ":root { --duration-page-star: 60s; --stagger-page-star: 60s }" });
    await close(page);
    await expect(page.locator(".page-star[data-new]")).toHaveCount(2);
    const waiting = page.locator(".page-star").nth(1);
    // Not gold yet, a pale star like the others, and no ring before its turn.
    await expect(waiting.locator(".page-star-body")).toHaveCSS("opacity", "0");
    await expect(waiting.locator(".page-star-pale")).toHaveCSS("opacity", "1");
    await expect(waiting.locator(".page-star-ring")).toHaveCSS("opacity", "0");
    await expect(page.getByText("2 filled pages.")).toBeAttached();
  });

  test("stands as it is drawn, with no canvas and nothing to hold", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("data-sky", "none");
    await expect(page.locator(".sky-canvas")).toHaveCount(0);
    await expect(depth(page)).toBeVisible();
    await showControls(page);
    await expect(page.getByRole("button", { name: "Hold the sky still" })).toHaveCount(0);
  });

  test("goes on behind the open book, dimmed, and what stood round the closed one is gone", async ({ page }) => {
    await page.goto("/");
    await open(page);
    const sky = page.locator(".sky");
    await expect(sky).toBeVisible();
    await expect(sky).toHaveCSS("--sky-dim", "1");
    await expect(page.locator(".sky-dim")).toHaveCSS("opacity", "1");
    await expect(page.locator(".sky-name")).toHaveCSS("opacity", "0");
    await close(page);
    await expect(openBook(page)).toHaveCount(0);
    await expect(sky).toHaveCSS("--sky-dim", "0");
    await expect(page.locator(".sky-name")).toHaveCSS("opacity", "1");
  });

  test("cuts no engraving at the window's edge, and lays none under the words", async ({ page }, info) => {
    test.skip(info.project.name !== "laptop", "the sizes are set here");
    await page.goto("/");
    const sizes = [[1440, 900], [1920, 1080], [1366, 768], [1280, 1024], [1024, 768], [390, 664], [360, 740], [390, 844], [430, 932]];
    for (const [width, height] of sizes) {
      await page.setViewportSize({ width, height });
      const at = await page.evaluate(() => {
        const box = (selector: string) => document.querySelector(selector)!.getBoundingClientRect();
        const pen = box(".sky-chart .ph");
        // In sight at all: then whole, clear of the plate's frame.
        const cut = [".sky-chart .fish", ".sky-chart .lantern"].filter((selector) => {
          const b = box(selector);
          return b.width > 0 && b.left < innerWidth && (b.right > innerWidth - 8 || b.bottom > innerHeight - 8);
        });
        // A pen laid aslant: its middle says where it lies.
        return { cut, penUnder: pen.width > 0 && pen.top + pen.height / 2 < box(".joining").bottom };
      });
      expect(at, `${width}x${height}`).toEqual({ cut: [], penUnder: false });
    }
  });

  test("passes from night to day, and a press during it still counts", async ({ page }, info) => {
    test.skip(info.project.name !== "laptop", "the control stands in sight, and the change is at its longest");
    await page.goto("/");
    const middle = async (name: string) => {
      const box = (await page.getByRole("group", { name: "Theme mode" }).getByText(name).boundingBox())!;
      return [box.x + box.width / 2, box.y + box.height / 2] as const;
    };
    const [light, dark] = [await middle("Light"), await middle("Dark")];
    await page.mouse.click(...light);
    await expect(page.locator("html")).toHaveAttribute("data-turning", "reveal");
    // Where the pointer is: nothing waits for the change to end.
    await page.mouse.click(...dark);
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await expect(page.getByRole("radio", { name: "Dark" })).toBeChecked();
    await expect(page.locator("html")).not.toHaveAttribute("data-turning");
  });

  test("gives its ground to the system's colours where they are forced", async ({ page }) => {
    await page.emulateMedia({ forcedColors: "active" });
    await page.goto("/");
    await expect(depth(page)).toBeHidden();
    await expect(page.locator(".sky-frame")).toBeHidden();
    await expect(page.getByRole("heading", { level: 1, name: "Asterism" })).toBeVisible();
  });
});

/** A stretch of sky with nothing on it but sky: left of the book at every size. */
function corner(page: Page) {
  const { height } = page.viewportSize()!;
  return page.screenshot({ clip: { x: 16, y: Math.round(height * 0.62), width: 100, height: Math.round(height * 0.3) } });
}

/** Waits until the stretch no longer changes: what was on its way has arrived. */
async function atRest(page: Page) {
  await expect
    .poll(
      async () => {
        const one = await corner(page);
        await page.waitForTimeout(700);
        return (await corner(page)).equals(one);
      },
      { timeout: 30_000 },
    )
    .toBe(true);
}

/** The canvas has taken the chart's place, and its mist is all there. */
async function living(page: Page) {
  await expect(page.locator(".sky")).toHaveAttribute("data-live", "", { timeout: 30_000 });
  await page.waitForTimeout(3500);
}

async function hold(page: Page, name: "Hold the sky still" | "Let the sky move") {
  await showControls(page);
  await page.getByRole("button", { name }).click();
  // On a phone the button is in the menu, which lies over the sky until it is put away.
  await page.keyboard.press("Escape");
}

test.describe("the living sky", () => {
  // Drawn in software, as here and in CI, every frame takes its time.
  test.describe.configure({ timeout: 180_000 });

  test("takes the drawing's place and moves by itself", async ({ page }) => {
    await page.goto("/");
    await living(page);
    await expect(depth(page)).toBeHidden();
    await expect(page.locator(".sky-canvas")).toHaveCount(1);
    const before = await corner(page);
    await page.waitForTimeout(3000);
    expect((await corner(page)).equals(before)).toBe(false);
  });

  test("holds still at a press, and is still on the next visit from before the first paint", async ({ page }, info) => {
    // A touch screen is greeted by the book's sway, which software takes minutes over.
    test.skip(info.project.name !== "laptop", "drawn in software, one size is enough");
    await page.goto("/");
    await living(page);
    await hold(page, "Hold the sky still");
    // It eases to rest.
    await atRest(page);
    const rested = await corner(page);
    await page.waitForTimeout(2000);
    expect((await corner(page)).equals(rested)).toBe(true);

    await page.route("**/_next/static/**/*.js", (route) => route.abort());
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-sky-still", "");
    await page.unroute("**/_next/static/**/*.js");
    await page.reload();
    await living(page);
    await atRest(page);
    const stood = await corner(page);
    await page.waitForTimeout(2000);
    expect((await corner(page)).equals(stood)).toBe(true);
    await hold(page, "Let the sky move");
    await expect.poll(async () => (await corner(page)).equals(stood), { timeout: 60_000 }).toBe(false);
  });

  test("stands where less motion is asked for, with nothing to hold", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    await living(page);
    await atRest(page);
    const stood = await corner(page);
    await page.mouse.move(10, 10);
    await page.mouse.move(300, 300);
    await page.waitForTimeout(2000);
    expect((await corner(page)).equals(stood)).toBe(true);
    await showControls(page);
    await expect(page.getByRole("button", { name: "Hold the sky still" })).toHaveCount(0);
  });

  test("goes on behind the open book", async ({ page }, info) => {
    test.skip(info.project.name !== "laptop", "drawn in software, one size is enough");
    await page.goto("/");
    await open(page);
    await expect(page.locator(".sky")).toHaveCSS("--sky-dim", "1");
    // Beside the book, clear of its controls.
    const beside = () => page.screenshot({ clip: { x: 0, y: 120, width: 140, height: 600 } });
    const before = await beside();
    await expect.poll(async () => (await beside()).equals(before), { timeout: 15_000 }).toBe(false);
  });
});
