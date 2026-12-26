// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { constellationOf, NO_FIGURE, step } from "@/book/constellation";
import { newBook, newTextBox } from "@/book/new";
import { recordOf } from "@/book/record";
import { createMemoryStorage } from "@/storage/memory";
import { createMemoryLocks } from "@/store/memory-locks";
import { Stage } from "./stage";

vi.mock("@/page/typefaces", () => ({
  fontOf: () => "400 28px serif",
  loadTypeface: () => Promise.resolve(),
}));
/** A device that cannot draw the book (PRD NFR-09): there is something to see at once. */
vi.mock("./use-scene", () => ({ useScene: () => ({ scene: null, graphics: "none" }) }));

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
});
afterAll(() => void vi.restoreAllMocks());
beforeEach(() => {
  storage = createMemoryStorage();
  locks = createMemoryLocks();
  window.history.replaceState(null, "");
  localStorage.clear();
  Object.values(sky).forEach((asked) => asked.mockClear());
  delete document.documentElement.dataset.figure;
});
afterEach(cleanup);

const figure = constellationOf([0, 4, 7].reduce(step, NO_FIGURE));

/** A book kept before this visit, its figure joined, left at its fifth page. */
async function kept(title: string, lastPage = 4) {
  let next = 0;
  const book = newBook({ title, now: 1, makeId: () => `id${next++}` });
  book.constellation = figure;
  book.mostFilledPages = 1;
  book.pages[4].items.push(newTextBox({ id: "t", x: 500, y: 300, width: 400, text: "Sea air", lines: ["Sea air"] }));
  await storage.saveBook({ ...recordOf(book), lastPage }, book.pages);
  storage.written.length = 0;
}

const button = (name: string | RegExp | ((name: string) => boolean)) =>
  screen.getByRole<HTMLButtonElement>("button", { name });
/** The cover once it has gold, or the control that ends a figure: one of them at a time. */
const openButton = () => button("Open the book");
const star = (number: number) => button((name) => name.startsWith(`Star ${number},`));
const join = (...numbers: number[]) => numbers.forEach((number) => fireEvent.click(star(number)));
const count = () => screen.getByRole("status").textContent;
const onCover = () => document.querySelector(".closed-book-title")!.textContent;
/** The book has been read: the cover knows whether it has a figure. */
const read = () => waitFor(() => expect(screen.queryByRole("textbox", { name: "Title" })).toBeNull());
const openBook = () => screen.queryByRole("region", { name: "Open book" });
const titleField = () => screen.getByRole<HTMLInputElement>("textbox", { name: "Title" });

/** Presses the closed book, and waits for the open one to be the view. */
async function open() {
  await waitFor(() => expect(openButton()).toBeDefined());
  fireEvent.click(openButton());
  await waitFor(() => expect(openBook()?.getAttribute("data-live")).toBe("true"));
}

/** The open book has faded away: at once here, where no fade runs. */
const faded = () => waitFor(() => expect(openBook()).toBeNull());

describe("whoever arrives", () => {
  it("sees the unopened book with its stars, what to do, and ways to the mode and to us", async () => {
    render(<Stage />);
    await read();
    expect(screen.getAllByRole("button", { name: /^Star / })).toHaveLength(16);
    expect(screen.getByText("Join the stars to open it.")).toBeDefined();
    expect(button("Draw one for me")).toBeDefined();
    expect(screen.queryByRole("button", { name: "Open the book" })).toBeNull();
    // The name is what the page is headed by, and it is in sight: not for a screen reader alone.
    const heading = screen.getByRole("heading", { level: 1, name: "Asterism" });
    expect(heading.classList.contains("sr-only")).toBe(false);
    expect(heading.querySelectorAll(".sky-logo")).toHaveLength(2);
    // Behind one button on a phone, and in sight on wider screens: the styles say which.
    expect(screen.getByRole("button", { name: "More" })).toBeDefined();
    expect(screen.getByRole("group", { name: "Theme mode", hidden: true })).toBeDefined();
    expect(screen.getByRole("link", { name: "Report a problem", hidden: true }).getAttribute("href")).toBe("https://piloo.site/#contacts");
    expect(storage.stores.books.size).toBe(0);
  });

  it("finds their figure in gold on the cover, its title on it and below it", async () => {
    await kept("Summer");
    render(<Stage />);
    await waitFor(() => expect(titleField().value).toBe("Summer"));
    expect(onCover()).toBe("Summer");
    expect(document.documentElement.dataset.figure).toBe("gold");
    expect(document.querySelectorAll("[data-gold] .gold-star")).toHaveLength(3);
    expect(screen.queryByRole("button", { name: /^Star / })).toBeNull();
    expect(screen.queryByRole("button", { name: "Draw one for me" })).toBeNull();
    // Kept beside the book for the next first paint, as numbers only.
    expect(JSON.parse(localStorage.getItem("asterism.figure")!)).toEqual([
      figure.stars.flatMap(({ x, y }) => [x, y]),
      [0, 1, 1, 2],
    ]);
  });

  it("is shown the stars when the database holds no figure, whatever else was kept", async () => {
    localStorage.setItem("asterism.figure", "[[1,2,3,4,5,6],[0,1,1,2]]");
    document.documentElement.dataset.figure = "gold";
    render(<Stage />);
    await waitFor(() => expect(localStorage.getItem("asterism.figure")).toBeNull());
    expect(document.documentElement.dataset.figure).toBeUndefined();
    expect(screen.getAllByRole("button", { name: /^Star / })).toHaveLength(16);
  });
});

describe("joining the stars", () => {
  it("counts them, and offers to open the book from the third", async () => {
    render(<Stage />);
    await read();
    expect(count()).toBe("");
    join(1);
    expect(count()).toBe("1 star joined.");
    expect(screen.getByText("Two more stars.")).toBeDefined();
    expect(button("Take back")).toBeDefined();
    join(5);
    expect(screen.getByText("One more star.")).toBeDefined();
    expect(screen.queryByRole("button", { name: "Open the book" })).toBeNull();
    join(8);
    expect(count()).toBe("3 stars joined.");
    expect(openButton()).toBeDefined();
    expect(screen.queryByText("One more star.")).toBeNull();
  });

  it("takes the last step back by its button and by Backspace", async () => {
    render(<Stage />);
    await read();
    join(1, 5, 8);
    fireEvent.click(button("Take back"));
    expect(count()).toBe("2 stars joined.");
    fireEvent.keyDown(star(1), { key: "Backspace" });
    fireEvent.keyDown(star(1), { key: "Backspace" });
    expect(count()).toBe("No star joined.");
    expect(screen.getByText("Join the stars to open it.")).toBeDefined();
    expect(button("Draw one for me")).toBeDefined();
  });

  it("draws one on request, and another, and keeps none of them yet", async () => {
    render(<Stage />);
    await read();
    fireEvent.click(button("Draw one for me"));
    await waitFor(() => expect(openButton()).toBeDefined());
    await waitFor(() => expect(button("Draw another")).toBeDefined());
    fireEvent.click(button("Draw another"));
    await waitFor(() => expect(openButton()).toBeDefined());
    expect(storage.stores.books.size).toBe(0);
    expect(localStorage.getItem("asterism.figure")).toBeNull();
  });

  it("opens the book with the figure finished, which is kept from then on", async () => {
    render(<Stage />);
    await read();
    join(1, 5, 8);
    fireEvent.click(openButton());
    await waitFor(() => expect(openBook()?.getAttribute("data-live")).toBe("true"));
    await waitFor(async () => {
      const loaded = await storage.loadBook();
      expect(loaded.ok && loaded.value?.constellation).toEqual(figure);
      expect(loaded.ok && loaded.value?.pages).toHaveLength(12);
    });
    expect(localStorage.getItem("asterism.figure")).not.toBeNull();
    await act(async () => fireEvent.click(button("Close the book")));
    await faded();
    // Gold, and the one button now: the book is opened by it from here on.
    expect(document.documentElement.dataset.figure).toBe("gold");
    // The focus is moved by an effect, which may run after the open book is out of the page.
    await waitFor(() => expect(document.activeElement).toBe(openButton()));
    expect(titleField()).toBeDefined();
  });

  it("keeps a figure that was finished when Back is taken during the wave", async () => {
    document.documentElement.style.setProperty("--duration-gilding", ".3s");
    render(<Stage />);
    await read();
    join(1, 5, 8);
    fireEvent.click(openButton());
    act(() => window.history.back());
    await waitFor(() => expect(document.documentElement.dataset.figure).toBe("gold"));
    await waitFor(async () => {
      const loaded = await storage.loadBook();
      expect(loaded.ok && loaded.value?.constellation).toEqual(figure);
    });
    // The wave's end finds the way back taken: the book stays closed.
    await act(() => new Promise((resolve) => setTimeout(resolve, 400)));
    expect(openBook()).toBeNull();
    document.documentElement.style.removeProperty("--duration-gilding");
  });

  it("leaves the figure as thread when the book is in another tab", async () => {
    await locks.take("asterism.book");
    render(<Stage />);
    await read();
    join(1, 5, 8);
    fireEvent.click(openButton());
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("Your book is open in another tab. Fill it there."));
    expect(openBook()).toBeNull();
    // The wave ends, and the gold goes with it: the thread is as it was.
    await waitFor(() => expect(document.documentElement.dataset.figure).toBeUndefined());
    expect(count()).toBe("3 stars joined.");
    await waitFor(() => expect(document.activeElement).toBe(openButton()));
    expect(localStorage.getItem("asterism.figure")).toBeNull();
    await waitFor(() => expect(window.history.state?.asterism).not.toBe("book"));
  });
});

describe("the closed book", () => {
  it("opens at the page last left, as a step Back leads out of", async () => {
    await kept("Summer");
    render(<Stage />);
    await open();
    expect(screen.getByRole("status").getAttribute("aria-label")).toBe("Page 5–6 of 12");
    expect(window.history.state?.asterism).toBe("book");
    expect(document.querySelector("main")!.hasAttribute("inert")).toBe(true);
  });

  it("is closed again by the close button, with the keyboard back on it", async () => {
    await kept("");
    render(<Stage />);
    await open();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Close the book" })));
    await faded();
    await waitFor(() => expect(document.activeElement).toBe(openButton()));
    expect(document.querySelector("main")!.hasAttribute("inert")).toBe(false);
  });

  it("is closed again by the browser's Back button, with what was being written kept", async () => {
    await kept("", 0);
    render(<Stage />);
    await open();
    fireEvent.keyDown(screen.getByRole("group", { name: "Page 1. Press Enter to write." }), { key: "Enter" });
    fireEvent.change(screen.getByRole("textbox", { name: "Text" }), { target: { value: "Sea air" } });
    act(() => window.history.back());
    await faded();
    await waitFor(async () => {
      const loaded = await storage.loadBook();
      expect(loaded.ok && loaded.value?.pages[0].items.map((item) => item.text)).toEqual(["Sea air"]);
    });
  });

  it("is where a reload with the book open lands, with no empty step behind it", async () => {
    window.history.pushState({ asterism: "book" }, "");
    render(<Stage />);
    await waitFor(() => expect(window.history.state?.asterism).not.toBe("book"));
    expect(openBook()).toBeNull();
  });

  it("stays closed, and says so, when another tab has the book", async () => {
    await kept("");
    await locks.take("asterism.book");
    render(<Stage />);
    await waitFor(() => expect(openButton()).toBeDefined());
    fireEvent.click(openButton());
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("Your book is open in another tab. Fill it there."));
    expect(openBook()).toBeNull();
    await waitFor(() => expect(window.history.state?.asterism).not.toBe("book"));
  });
});

describe("the sky round the closed book", () => {
  it("has a star for each filled page, says how many, and keeps the number for the first paint", async () => {
    await kept("");
    render(<Stage />);
    await waitFor(() => expect(screen.getByText("1 filled page.")).toBeDefined());
    expect(sky.show).toHaveBeenLastCalledWith(1);
    expect(sky.light).not.toHaveBeenCalled();
    expect(localStorage.getItem("asterism.stars")).toBe("1");
  });

  it("says nothing of pages, and has no star, for a book with none", async () => {
    render(<Stage />);
    await read();
    await waitFor(() => expect(sky.show).toHaveBeenLastCalledWith(0));
    expect(screen.queryByText(/filled page/)).toBeNull();
  });

  it("holds still while stars are joined, and goes on when they are taken back", async () => {
    render(<Stage />);
    await read();
    expect(sky.hold).toHaveBeenLastCalledWith(false);
    join(1);
    expect(sky.hold).toHaveBeenLastCalledWith(true);
    fireEvent.click(button("Take back"));
    expect(sky.hold).toHaveBeenLastCalledWith(false);
  });

  it("lights the stars of the pages gained, when the book is closed again", async () => {
    await kept("", 0);
    render(<Stage />);
    await open();
    expect(sky.hold).toHaveBeenLastCalledWith(true);
    fireEvent.keyDown(screen.getByRole("group", { name: "Page 1. Press Enter to write." }), { key: "Enter" });
    fireEvent.change(screen.getByRole("textbox", { name: "Text" }), { target: { value: "Sea air" } });
    expect(sky.light).not.toHaveBeenCalled();
    await act(async () => window.history.back());
    await faded();
    await waitFor(() => expect(sky.light).toHaveBeenLastCalledWith(1, 2));
    expect(screen.getByText("2 filled pages.")).toBeDefined();
    expect(localStorage.getItem("asterism.stars")).toBe("2");
  });
});

describe("the title below the closed book", () => {
  it("is kept once written, and shows on the book", async () => {
    await kept("");
    render(<Stage />);
    await waitFor(() => expect(document.documentElement.dataset.figure).toBe("gold"));
    fireEvent.focus(titleField());
    fireEvent.change(titleField(), { target: { value: "Winter" } });
    await waitFor(() => expect(onCover()).toBe("Winter"));
    fireEvent.blur(titleField());
    await waitFor(async () => {
      const loaded = await storage.loadBook();
      expect(loaded.ok && loaded.value?.title).toBe("Winter");
    });
  });
});

describe("a book that cannot be read", () => {
  it("is said, takes no title, and gives way to a new one when asked", async () => {
    await kept("Summer");
    storage.stores.books.set("id0", { id: "id0", title: 7 } as never);
    render(<Stage />);
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("Your book can't be read. Nothing was deleted."));
    expect(titleField().disabled).toBe(true);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Start a new one" })));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    // An unopened book: it has its stars, and no title yet.
    await waitFor(() => expect(screen.queryByRole("textbox", { name: "Title" })).toBeNull());
    expect(screen.getAllByRole("button", { name: /^Star / })).toHaveLength(16);
  });
});
