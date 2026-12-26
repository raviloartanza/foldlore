// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { constellationOf, NO_FIGURE, step } from "@/book/constellation";
import { newBook, newTextBox } from "@/book/new";
import { recordOf } from "@/book/record";
import type { Leaving, Rising } from "@/scene";
import { createMemoryStorage } from "@/storage/memory";
import { createMemoryLocks } from "@/store/memory-locks";
import { Stage } from "./stage";

// All paint on a canvas, which jsdom has not, and have tests of their own.
vi.mock("@/cover/gold", () => ({ drawGold: vi.fn(), drawWave: vi.fn(), drawLeaving: vi.fn() }));
vi.mock("@/page/typefaces", () => ({
  fontOf: () => "400 28px serif",
  loadTypeface: () => Promise.resolve(),
}));

/** The new book's movement the fake scene was asked for. */
type Played = { leaving: Leaving; told: { moment(moment: Rising): void; done(): void }; finish: ReturnType<typeof vi.fn> };
let played: Played[] = [];
/** The scene, or none where the device cannot draw the book (PRD NFR-09). */
let scene: unknown = null;
const fake = {
  stand: vi.fn(async () => {}),
  dress: vi.fn(),
  light: vi.fn(),
  tilt: vi.fn(),
  sway: vi.fn(),
  theme: vi.fn(),
  ready: vi.fn(async () => {}),
  readyRenewal: vi.fn(async () => {}),
  renewal: vi.fn((leaving: Leaving, told: Played["told"]) => {
    const made: Played = { leaving, told, finish: vi.fn(() => told.done()) };
    played.push(made);
    return made;
  }),
};
vi.mock("./use-scene", () => ({ useScene: () => ({ scene, graphics: scene ? "webgl2" : "none" }) }));

/** The browser this tab is in. */
let storage = createMemoryStorage();
let locks = createMemoryLocks();
vi.mock("@/storage/indexed-db", () => ({ createIndexedStorage: () => storage }));
vi.mock("@/store/locks", () => ({ createLocks: () => locks }));
/** What the sky was asked to do. */
const sky = { show: vi.fn(), light: vi.fn(), hold: vi.fn(), dim: vi.fn(), busy: vi.fn(), dispose: vi.fn() };
vi.mock("@/sky/sky", () => ({ createSky: () => sky }));

beforeAll(() => {
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1440);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(900);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  // jsdom has the element and not what makes it modal. As in a browser, closing it gives the
  // keyboard back to where it was, so long as it is still in the page.
  const from = new WeakMap<HTMLDialogElement, Element | null>();
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    from.set(this, document.activeElement);
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    this.open = false;
    if (this.isConnected) (from.get(this) as HTMLElement | null)?.focus();
  };
});
afterAll(() => void vi.restoreAllMocks());
beforeEach(() => {
  storage = createMemoryStorage();
  locks = createMemoryLocks();
  scene = null;
  played = [];
  window.history.replaceState(null, "");
  localStorage.clear();
  Object.values(sky).forEach((asked) => asked.mockClear());
  delete document.documentElement.dataset.figure;
  vi.unstubAllGlobals();
});
afterEach(cleanup);

const figure = constellationOf([0, 4, 7].reduce(step, NO_FIGURE));

/** A book kept before this visit, its figure joined, with `filled` pages written on. */
async function kept(title: string, filled = 2) {
  let next = 0;
  const book = newBook({ title, now: 1, makeId: () => `id${next++}` });
  book.constellation = figure;
  book.mostFilledPages = filled;
  for (let page = 0; page < filled; page++) {
    book.pages[page].items.push(newTextBox({ id: `t${page}`, x: 500, y: 300, width: 400, text: "Sea air", lines: ["Sea air"] }));
  }
  await storage.saveBook(recordOf(book), book.pages);
  return book;
}

const button = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name });
const startButton = () => screen.queryByRole("button", { name: "Start a new book" });
const titleField = () => screen.queryByRole<HTMLInputElement>("textbox", { name: "Title" });
const dialog = () => screen.queryByRole("alertdialog");
const main = () => document.querySelector("main")!;
const onCover = () => document.querySelector(".closed-book-title")!.textContent;

/** The page, once it has read the book it keeps. */
async function arrive(title = "Summer in Bandung", filled = 2) {
  const book = await kept(title, filled);
  render(<Stage />);
  await waitFor(() => expect(titleField()!.value).toBe(title));
  return book;
}

/** "Start a new book" pressed under the closed book. */
const ask = async () =>
  act(async () => {
    startButton()!.focus();
    fireEvent.click(startButton()!);
  });
/** And "Start a new book" pressed in the dialog that answers. */
const confirm = async () =>
  act(async () => fireEvent.click(Array.from(dialog()!.querySelectorAll("button")).find((one) => one.textContent === "Start a new book")!));

/** The unopened book, blank, its stars to be joined, as it stands after. */
async function expectNewBook() {
  await waitFor(() => expect(document.documentElement.dataset.figure).toBeUndefined());
  expect(onCover()).toBe("");
  expect(titleField()).toBeNull();
  expect(startButton()).toBeNull();
  expect(screen.getByText("Join the stars to open it.")).toBeDefined();
  expect(screen.getAllByRole("button", { name: /^Star / })).toHaveLength(16);
}

describe("Start a new book", () => {
  it("stands below a closed book that has its figure", async () => {
    await arrive();
    expect(startButton()).not.toBeNull();
  });

  it("is not on an unopened book", async () => {
    render(<Stage />);
    await waitFor(() => expect(titleField()).toBeNull());
    expect(startButton()).toBeNull();
  });

  it.each([
    ["Summer in Bandung", 2, "‘Summer in Bandung’ and its 2 filled pages are gone for good."],
    ["Summer in Bandung", 1, "‘Summer in Bandung’ and its 1 filled page are gone for good."],
    ["Summer in Bandung", 0, "‘Summer in Bandung’ is gone for good."],
    ["", 3, "This book and its 3 filled pages are gone for good."],
    ["", 0, "This book is gone for good."],
  ])("asks first, naming the book '%s' and its %i filled pages", async (title, filled, said) => {
    await arrive(title, filled);
    await ask();
    expect(dialog()!.getAttribute("aria-labelledby")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Start a new book?" })).toBeDefined();
    expect(dialog()!.textContent).toContain(said);
    // The safe answer has the keyboard.
    expect(document.activeElement).toBe(button("Keep this one"));
  });

  it.each([
    ["Keep this one", async () => act(async () => fireEvent.click(button("Keep this one")))],
    ["Escape", async () => act(async () => void fireEvent(dialog()!, new Event("cancel", { cancelable: true })))],
  ])("changes nothing when answered by %s", async (_, answer) => {
    const book = await arrive();
    await ask();
    await answer();
    expect(dialog()).toBeNull();
    expect(document.activeElement).toBe(startButton());
    expect(titleField()!.value).toBe("Summer in Bandung");
    expect([...storage.stores.books.keys()]).toEqual([book.id]);
  });
});

describe("a new book, where the book cannot be drawn", () => {
  it("takes the old one's place: blank, unnamed, unlit, its page stars out", async () => {
    const book = await arrive();
    await ask();
    await confirm();
    await expectNewBook();
    expect(dialog()).toBeNull();
    expect(storage.stores.books.has(book.id)).toBe(false);
    expect(storage.stores.books.size).toBe(1);
    expect(sky.show).toHaveBeenLastCalledWith(0);
    // What the next first paint reads says the same.
    expect(localStorage.getItem("asterism.stars")).toBe("0");
    expect(localStorage.getItem("asterism.figure")).toBeNull();
    // It is said, and the keyboard is on the book, where its stars are.
    await waitFor(() => expect(document.activeElement?.getAttribute("aria-label")).toMatch(/^Star 1,/));
    expect(screen.getByText("A new book. Join the stars to open it.").getAttribute("aria-live")).toBe("polite");
  });

  it("keeps the old one, and says why, where the browser is full", async () => {
    const book = await arrive();
    await ask();
    storage.fail("full");
    await confirm();
    expect(dialog()).toBeNull();
    expect(screen.getByText("This browser has no room left. Your last change isn't saved.")).toBeDefined();
    expect(titleField()!.value).toBe("Summer in Bandung");
    expect(document.documentElement.dataset.figure).toBe("gold");
    expect(localStorage.getItem("asterism.figure")).not.toBeNull();
    storage.fail(null);
    expect([...storage.stores.books.keys()]).toEqual([book.id]);
  });

  it("is not started over a book that is open in another tab, and the tab says so", async () => {
    const book = await arrive();
    await locks.take("asterism.book");
    await ask();
    await confirm();
    expect(screen.getByText("Your book is open in another tab. Fill it there.")).toBeDefined();
    expect(titleField()!.value).toBe("Summer in Bandung");
    expect([...storage.stores.books.keys()]).toEqual([book.id]);
  });
});

/** A moment of the movement, as the scene tells it. */
const moment = (over: Partial<Rising>): Rising => ({ gone: 0, clasp: 0, poise: 0, rise: 0, front: -1, blank: 0, stars: 0, glow: 0, ...over });

describe("a new book, on the closed book in the scene", () => {
  beforeEach(() => void (scene = fake));

  it("is shown by the movement: the old one stays until the gold has risen", async () => {
    const book = await arrive();
    await ask();
    await confirm();
    expect(played).toHaveLength(1);
    // The book is stored before anything moves.
    expect(storage.stores.books.has(book.id)).toBe(false);
    expect(localStorage.getItem("asterism.figure")).toBeNull();
    expect(dialog()).toBeNull();
    // What stands round the movement is the old book's still, and answers nothing.
    expect(main().hasAttribute("inert")).toBe(true);
    expect(main().hasAttribute("data-renewing")).toBe(true);
    expect(titleField()!.value).toBe("Summer in Bandung");
    expect(document.documentElement.dataset.figure).toBe("gold");
    act(() => played[0].told.moment(moment({ gone: 0.5, stars: 0.25 })));
    expect(main().style.getPropertyValue("--gone")).toBe("0.5");
    expect(main().style.getPropertyValue("--stars-out")).toBe("0.25");
    // A press neither skips it nor is kept for later.
    fireEvent.pointerDown(window);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(played[0].finish).not.toHaveBeenCalled();

    act(() => played[0].told.done());
    await expectNewBook();
    expect(main().hasAttribute("inert")).toBe(false);
    expect(main().hasAttribute("data-renewing")).toBe(false);
    expect(main().style.getPropertyValue("--gone")).toBe("");
    await waitFor(() => expect(document.activeElement?.getAttribute("aria-label")).toMatch(/^Star 1,/));
  });

  it("is at its end at once when the window changes size", async () => {
    await arrive();
    await ask();
    await confirm();
    act(() => void fireEvent(window, new Event("resize")));
    expect(played[0].finish).toHaveBeenCalled();
    await expectNewBook();
  });

  it("is a cross-fade with reduced motion", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("reduce"), addEventListener() {}, removeEventListener() {} }));
    await arrive();
    await ask();
    await confirm();
    expect(fake.renewal).not.toHaveBeenCalledWith(expect.anything(), expect.anything());
    expect(played).toHaveLength(0);
    await expectNewBook();
  });
});
