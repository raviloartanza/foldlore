// What the browser keeps of the visitor's book (PRD FR-20 to FR-23, FR-37), in a real database.
// Most of it needs no graphics and no movement. All of it runs on the laptop; its heart, tagged,
// also on the phone and in the other engines, which keeps CI short.
import { expect, test, type Page } from "@playwright/test";
import { close, emptyPage, open, openBook, openButton, titleField, withoutGraphics, write } from "./helpers";

test.describe.configure({ timeout: 120_000 });
test.use({ contextOptions: { reducedMotion: "reduce" } });

const engines = { tag: "@engines" };

const saved = (page: Page) => page.locator(".save-status");
const counter = (page: Page) => page.getByRole("status");
const notice = (page: Page, words: string) => page.getByRole("alert").filter({ hasText: words });

const FULL = "This browser has no room left. Your last change isn't saved.";
const REFUSED = "This browser won't keep your book. It's gone when this tab closes.";
const ELSEWHERE = "Your book is open in another tab. Fill it there.";
const DAMAGED = "Your book can't be read. Nothing was deleted.";

test.beforeEach(async ({ page, browserName }, info) => {
  // The size between the other two adds nothing here.
  const elsewhere = info.project.name === "phone" || browserName !== "chromium";
  test.skip(info.project.name === "tablet" || (elsewhere && !info.tags.includes(engines.tag)));
  await page.addInitScript(withoutGraphics);
});

/** Writes on a page, then lets go of the box, so that the turn controls are back. */
async function writeAndLetGo(page: Page, text: string, number = 1, down = 0.2) {
  await write(page, text, number, down);
  await page.keyboard.press("Escape");
}

/** Comes to the page, and writes what is given in the book: then closes it. */
async function make(page: Page, title: string, text = "") {
  await page.goto("/");
  await name(page, title);
  await open(page);
  if (text) await write(page, text);
  await expect(saved(page)).toHaveText("Saved");
  await close(page);
}

/** Gives the book its title, which it takes once it has its figure: opened and closed once. */
async function name(page: Page, title: string) {
  await open(page);
  await close(page);
  await titleField(page).fill(title);
  await titleField(page).press("Enter");
}

/** What the database holds, read behind the app's back. */
const stored = (page: Page, store: "books" | "pages" | "settings") =>
  page.evaluate(
    (store) =>
      new Promise<Record<string, unknown>[]>((resolve, reject) => {
        const open = indexedDB.open("asterism");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const all = open.result.transaction(store).objectStore(store).getAll();
          all.onsuccess = () => {
            open.result.close();
            resolve(all.result);
          };
        };
      }),
    store,
  );

test("a reload keeps what was written, the title, and the page it lies open at", engines, async ({ page }) => {
  await page.goto("/");
  await name(page, "Tides");
  await open(page);
  await writeAndLetGo(page, "Low water at nine");
  await page.getByRole("button", { name: "Next page" }).click();
  await page.getByRole("button", { name: "Next page" }).click();
  const at = await counter(page).getAttribute("aria-label");
  await expect(saved(page)).toHaveText("Saved");
  await close(page);

  await page.reload();
  await expect(titleField(page)).toHaveValue("Tides");
  await open(page);
  await expect(counter(page)).toHaveAttribute("aria-label", at!);
  while (await page.getByRole("button", { name: "Previous page" }).isEnabled()) {
    const before = await counter(page).getAttribute("aria-label");
    await page.getByRole("button", { name: "Previous page" }).click();
    await expect(counter(page)).not.toHaveAttribute("aria-label", before!);
  }
  await expect(page.getByRole("group", { name: "Low water at nine" })).toBeVisible();
  expect(await stored(page, "books")).toHaveLength(1);
  expect(await stored(page, "pages")).toHaveLength(12);
  expect(await stored(page, "settings")).toHaveLength(1);
});

test("what is still being typed is written as soon as the page is hidden", engines, async ({ page }) => {
  await page.goto("/");
  await open(page);
  await expect(saved(page)).toHaveText("Saved");
  const box = (await emptyPage(page).boundingBox())!;
  await page.mouse.click(box.x + box.width * 0.2, box.y + box.height * 0.2);
  await page.keyboard.type("half a line");
  // Read in the same turn: sooner than a write under way could end.
  const kept = await page.evaluate(
    () =>
      new Promise<string>((resolve, reject) => {
        window.dispatchEvent(new Event("pagehide"));
        const open = indexedDB.open("asterism");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const all = open.result.transaction("pages").objectStore("pages").getAll();
          all.onsuccess = () => resolve((open.result.close(), JSON.stringify(all.result)));
        };
      }),
  );
  expect(kept).toContain("half a line");
});

test("what was just typed is kept when the page is left", engines, async ({ page, browserName }) => {
  await page.goto("/");
  await open(page);
  const box = (await emptyPage(page).boundingBox())!;
  await page.mouse.click(box.x + box.width * 0.2, box.y + box.height * 0.2);
  await page.keyboard.type("half a line");
  // WebKit drops what is asked of the database while the page is being left, so there the last
  // write has to have been asked before. It has: each change is written without a pause.
  if (browserName === "webkit") await page.waitForTimeout(200);
  await page.reload();
  await open(page);
  await expect(page.getByRole("group", { name: "half a line" })).toBeVisible();
});

test("a reload with the book open lands on the closed one, and Back still leads away", async ({ page }) => {
  await page.goto("about:blank");
  await page.goto("/");
  await open(page);
  await expect(saved(page)).toHaveText("Saved");
  await page.reload();
  await expect(openButton(page)).toBeVisible();
  await expect(openBook(page)).toHaveCount(0);
  await page.waitForFunction(() => history.state?.asterism !== "book");
  await page.goBack();
  await expect(page).toHaveURL("about:blank");
});

test("a book open in one tab is not opened in another until it is closed there", engines, async ({ page, context }) => {
  await make(page, "Tides");
  const other = await context.newPage();
  await other.addInitScript(withoutGraphics);
  await other.goto("/");
  await expect(titleField(other)).toHaveValue("Tides");

  await open(page);
  await openButton(other).click();
  await expect(notice(other, ELSEWHERE)).toBeVisible();
  await expect(openBook(other)).toHaveCount(0);

  await write(page, "Only here");
  await expect(saved(page)).toHaveText("Saved");
  await close(page);
  await open(other);
  // Read again as it is taken: what the first tab wrote is there.
  await expect(other.getByRole("group", { name: "Only here" })).toBeVisible();
  await expect(notice(other, ELSEWHERE)).toHaveCount(0);
});

test("a tab with an old copy never writes over what another tab saved", async ({ page, context }) => {
  await make(page, "Old name");
  const other = await context.newPage();
  await other.addInitScript(withoutGraphics);
  await other.goto("/");
  await expect(titleField(other)).toHaveValue("Old name");

  // Renamed and written in the second tab, while the first still shows what it read before.
  await titleField(other).fill("New name");
  await titleField(other).press("Enter");
  await open(other);
  await write(other, "From the second tab");
  await expect(saved(other)).toHaveText("Saved");
  await close(other);

  await open(page);
  await expect(page.getByRole("group", { name: "From the second tab" })).toBeVisible();
  await close(page);
  await expect(titleField(page)).toHaveValue("New name");
  expect(await stored(page, "books")).toMatchObject([{ title: "New name" }]);
});

/** Lets the test say that the browser has no room, from the next page on. */
async function fillable(page: Page) {
  await page.addInitScript(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (this: IDBObjectStore, ...args: Parameters<IDBObjectStore["put"]>) {
      if ((window as { full?: boolean }).full) throw new DOMException("no room", "QuotaExceededError");
      return put.apply(this, args);
    };
  });
  return (value: boolean) => page.evaluate((value) => void ((window as { full?: boolean }).full = value), value);
}

test("a full browser is said, keeps the change, and writes it once there is room", async ({ page }) => {
  const full = await fillable(page);
  await page.goto("/");
  await open(page);
  await expect(saved(page)).toHaveText("Saved");

  await full(true);
  await writeAndLetGo(page, "Not yet kept");
  await expect(notice(page, FULL)).toBeVisible();
  await expect(saved(page)).toHaveText("Not saved");
  await expect(page.getByRole("group", { name: "Not yet kept" })).toBeVisible();
  // It stays until it is dismissed, and the visitor can go on.
  await page.getByRole("button", { name: "Dismiss" }).click();
  await expect(notice(page, FULL)).toHaveCount(0);

  await full(false);
  await write(page, "Kept", 1, 0.5);
  await expect(saved(page)).toHaveText("Saved");
  await page.reload();
  await open(page);
  await expect(page.getByRole("group", { name: "Not yet kept" })).toBeVisible();
  await expect(page.getByRole("group", { name: "Kept", exact: true })).toBeVisible();
});

test("a browser that keeps nothing is said, and the visitor can go on", async ({ page }) => {
  await page.addInitScript(() => {
    IDBFactory.prototype.open = () => {
      throw new DOMException("not here", "SecurityError");
    };
    // Where site data is blocked, the locks are refused along with the database.
    LockManager.prototype.request = () => Promise.reject(new DOMException("not here", "SecurityError"));
  });
  await page.goto("/");
  await expect(notice(page, REFUSED)).toBeVisible();
  await name(page, "For now");
  await open(page);
  await write(page, "Gone with the tab");
  await expect(saved(page)).toHaveText("Not saved");
  await close(page);
  await expect(titleField(page)).toHaveValue("For now");
  await open(page);
  await expect(page.getByRole("group", { name: "Gone with the tab" })).toBeVisible();
  await close(page);
  await page.getByRole("button", { name: "Dismiss" }).click();
  await expect(notice(page, REFUSED)).toHaveCount(0);
});

test("the database is given up to a newer release in another tab", async ({ page }) => {
  await make(page, "Tides");
  const asked = await page.evaluate(
    () =>
      new Promise<string>((resolve) => {
        const newer = indexedDB.open("asterism", 2);
        newer.onsuccess = () => resolve((newer.result.close(), "given"));
        newer.onblocked = () => resolve("held on to");
      }),
  );
  expect(asked).toBe("given");
});

test("a book that cannot be read is said, left as it is, and gives way to a new one", async ({ page }) => {
  await make(page, "Sound");
  const [{ id }] = await stored(page, "books");
  await page.evaluate(
    (id) =>
      new Promise<void>((resolve) => {
        const open = indexedDB.open("asterism");
        open.onsuccess = () => {
          const transaction = open.result.transaction("books", "readwrite");
          transaction.objectStore("books").put({ id, title: 7 });
          transaction.oncomplete = () => resolve(open.result.close());
        };
      }),
    id,
  );
  await page.reload();
  await expect(notice(page, DAMAGED)).toBeVisible();
  await expect(titleField(page)).toBeDisabled();
  await openButton(page).click();
  await expect(openBook(page)).toHaveCount(0);

  await page.getByRole("button", { name: "Start a new one" }).click();
  await expect(notice(page, DAMAGED)).toHaveCount(0);
  await open(page);
  await expect(saved(page)).toHaveText("Saved");
  expect(await stored(page, "books")).toContainEqual({ id, title: 7 });
  expect(await stored(page, "books")).toHaveLength(2);
});

const newBookControl = (page: Page) => page.getByRole("button", { name: "Start a new book" });
const question = (page: Page) => page.getByRole("alertdialog");
const unopened = (page: Page) => page.getByText("Join the stars to open it.", { exact: true });

/** "Start a new book" under the closed book, and in the question that answers. */
async function startOver(page: Page) {
  await newBookControl(page).click();
  await question(page).getByRole("button", { name: "Start a new book" }).click();
}

test("a new book takes the old one's place, and a reload shows it", engines, async ({ page }) => {
  await make(page, "Tides", "Low water");
  const [{ id }] = await stored(page, "books");

  await newBookControl(page).click();
  await expect(question(page)).toContainText("‘Tides’ and its 1 filled page are gone for good.");
  await question(page).getByRole("button", { name: "Keep this one" }).click();
  await expect(question(page)).toHaveCount(0);
  await expect(titleField(page)).toHaveValue("Tides");

  await startOver(page);
  await expect(unopened(page)).toBeVisible();
  await expect(titleField(page)).toHaveCount(0);
  const books = await stored(page, "books");
  expect(books).toHaveLength(1);
  expect(books[0].id).not.toBe(id);
  expect(await stored(page, "pages")).toHaveLength(12);
  expect(JSON.stringify(await stored(page, "pages"))).not.toContain("Low water");

  await page.reload();
  await expect(unopened(page)).toBeVisible();
  await open(page);
  await expect(emptyPage(page)).toBeVisible();
});

test("on a low window the words under the closed book stay in sight", async ({ page }) => {
  await make(page, "Tides");
  // A short laptop window, and a phone held sideways.
  for (const size of [{ width: 1366, height: 650 }, { width: 844, height: 390 }]) {
    await page.setViewportSize(size);
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight))
      .toBeLessThanOrEqual(0);
    await expect(newBookControl(page)).toBeInViewport({ ratio: 1 });
  }
});

test("a full browser keeps the old book, and says why", async ({ page }) => {
  const full = await fillable(page);
  await make(page, "Tides", "Low water");
  const before = [await stored(page, "books"), await stored(page, "pages")];

  await full(true);
  await startOver(page);
  await expect(notice(page, FULL)).toBeVisible();
  await expect(question(page)).toHaveCount(0);
  await expect(titleField(page)).toHaveValue("Tides");
  expect([await stored(page, "books"), await stored(page, "pages")]).toEqual(before);

  await page.reload();
  await expect(titleField(page)).toHaveValue("Tides");
});

test("a book open in one tab is not replaced from another, which shows the new one later", engines, async ({ page, context }) => {
  await make(page, "Tides");
  const other = await context.newPage();
  await other.addInitScript(withoutGraphics);
  await other.goto("/");
  await expect(titleField(other)).toHaveValue("Tides");

  await open(page);
  await startOver(other);
  await expect(notice(other, ELSEWHERE)).toBeVisible();
  await expect(titleField(other)).toHaveValue("Tides");
  await close(page);

  await startOver(other);
  await expect(unopened(other)).toBeVisible();
  // The first tab comes back into view.
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(unopened(page)).toBeVisible();
  await expect(titleField(page)).toHaveCount(0);
});
