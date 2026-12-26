// The 3D closed book beside its picture (PRD FR-47, NFR-09, NFR-12): it takes the picture's
// place without a step, holds the figure in gold, opens as before, gives the picture back when
// the graphics are lost, and is never waited for by the first star. Once, on the laptop.
import { expect, test, type Page } from "@playwright/test";
import { close, cover, joinStars, open, openBook, openButton, star, withoutGraphics } from "./helpers";

test.describe.configure({ timeout: 120_000 });
/** How far the scene may lie from its picture: mean of 255 a channel, and the share of pixels far off. */
const MEAN = 5;
const FAR = 0.02;
test.beforeEach(({}, info) => test.skip(info.project.name !== "laptop"));

const stands = (page: Page, how: "blind" | "gold") =>
  expect(cover(page)).toHaveAttribute("data-scene", how, { timeout: 60_000 });

/** The book and what stands round it, as it is seen. */
async function seen(page: Page) {
  const frame = (await page.locator(".closed-book-frame").boundingBox())!;
  return (await page.screenshot({ clip: frame })).toString("base64");
}

test("takes the picture's place without a step", async ({ page, context }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await stands(page, "blind");

  const bare = await context.newPage();
  await bare.emulateMedia({ reducedMotion: "reduce" });
  await bare.addInitScript(withoutGraphics);
  await bare.goto("/", { waitUntil: "networkidle" });
  await expect(bare.locator(".closed-book canvas")).toHaveCount(0);

  const [picture, scene] = [await seen(bare), await seen(page)];
  const difference = await page.evaluate(
    async (shots) => {
      const [a, b] = await Promise.all(
        shots.map(async (data) => {
          const image = new Image();
          image.src = `data:image/png;base64,${data}`;
          await image.decode();
          const canvas = new OffscreenCanvas(image.width, image.height);
          const context = canvas.getContext("2d")!;
          context.drawImage(image, 0, 0);
          return context.getImageData(0, 0, image.width, image.height);
        }),
      );
      let sum = 0;
      let far = 0;
      for (let at = 0; at < a.data.length; at += 4) {
        let most = 0;
        for (let channel = 0; channel < 3; channel++) {
          const off = Math.abs(a.data[at + channel] - b.data[at + channel]);
          sum += off;
          most = Math.max(most, off);
        }
        if (most > 32) far++;
      }
      const pixels = a.width * a.height;
      return { same: a.width === b.width && a.height === b.height, mean: sum / (3 * pixels), far: far / pixels };
    },
    [picture, scene],
  );
  // The picture is the scene's own, encoded and scaled: grain may differ by a hair, nothing
  // may move. A picture left behind by a change of the model fails here: run `npm run cover`.
  console.log(JSON.stringify(difference));
  expect(difference.same).toBe(true);
  expect(difference.mean).toBeLessThan(MEAN);
  expect(difference.far).toBeLessThan(FAR);
});

test("holds the figure in gold, and opens by it as before", async ({ page }) => {
  // It opens the book and closes it, and drawn in software each movement takes a while.
  test.slow();
  await page.goto("/");
  await stands(page, "blind");
  await open(page);
  // One canvas for both books: it has gone over to the open one, a copy standing in for it.
  await expect(openBook(page).locator("canvas")).not.toHaveCount(0);
  await close(page);
  await stands(page, "gold");
  await expect(page.locator(".closed-book canvas")).toHaveCount(1);
});

test("starts a new book: the gold rises over the whole window, and the blank book stands", async ({ page }) => {
  // It opens the book, closes it, and plays the whole movement, in software.
  test.slow();
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await stands(page, "blind");
  await open(page);
  await close(page);
  await stands(page, "gold");

  await page.getByRole("button", { name: "Start a new book" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Start a new book" }).click();
  // The confirming press is at once here, before the movement's programs are built, and in
  // software each frame still being drawn takes most of a second.
  await expect(page.locator(".new-book-flight canvas")).toHaveCount(1, { timeout: 60_000 });
  await expect(page.locator(".new-book-flight canvas")).toHaveCount(0, { timeout: 120_000 });
  await stands(page, "blind");
  await expect(page.locator(".closed-book canvas")).toHaveCount(1);
  await expect(star(page, 1)).toBeFocused();
  expect(errors).toEqual([]);
});

test("gives the picture back when the graphics are lost, and everything works", async ({ page }) => {
  await page.goto("/");
  await stands(page, "blind");
  await page.locator(".closed-book canvas").evaluate((canvas: HTMLCanvasElement) => {
    canvas.getContext("webgl2")!.getExtension("WEBGL_lose_context")!.loseContext();
  });
  await expect(cover(page)).not.toHaveAttribute("data-scene");
  await expect(page.locator(".closed-book canvas")).toHaveCount(0);
  await joinStars(page);
  await expect(openButton(page)).toBeVisible();
});

test("answers the first star while the engine is still to come", async ({ page }) => {
  // Nothing asked for after the page has loaded arrives: the engine is among it.
  let loaded = false;
  page.on("load", () => (loaded = true));
  await page.route("**/_next/static/**/*.js", (route) => (loaded ? route.abort() : route.continue()));
  await page.goto("/");
  await star(page, 1).click();
  await expect(page.locator(".joining [role=status]")).toHaveText("1 star joined.");
  await expect(cover(page).locator("[data-star='0'][data-lit]")).toBeAttached();
  await expect(cover(page)).not.toHaveAttribute("data-scene");
});
