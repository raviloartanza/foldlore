import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { applyCommand, type Command } from "@/book/commands";
import { newBook, newTextBox } from "@/book/new";
import { recordOf } from "@/book/record";
import type { Book } from "@/book/types";
import { createMemoryStorage } from "@/storage/memory";
import { createSaver } from "./saver";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

function fresh(): Book {
  let next = 0;
  return newBook({ title: "Diary", now: 5, makeId: () => `id${next++}` });
}

const text = (value: string) => newTextBox({ id: "t", x: 540, y: 120, width: 600, text: value, lines: [value] });
const with_ = (book: Book, command: Command) => applyCommand(book, command).book;
/** The book with `value` in the one text box of page `page`. */
function written(book: Book, value: string, page = 0) {
  const { id, items } = book.pages[page];
  return with_(book, { type: items.length ? "change-item" : "add-item", pageId: id, item: text(value) });
}

/** A saver for a book that is stored already. */
async function saving(book = fresh()) {
  const storage = createMemoryStorage();
  await storage.saveBook(recordOf(book), book.pages);
  storage.written.length = 0;
  const saver = createSaver({ storage, book, stored: book });
  return { storage, saver, book };
}

const textIn = async (storage: ReturnType<typeof createMemoryStorage>, book: Book, page = 0) =>
  (storage.stores.pages.get(book.pages[page].id) as Book["pages"][number]).items.map((item) => item.text);

/** Writes that are held until let through, one at a time, in the order they were asked. */
function held(storage: ReturnType<typeof createMemoryStorage>) {
  const waiting: (() => void)[] = [];
  const gate = () => new Promise<void>((resolve) => waiting.push(resolve));
  const { saveBook, savePage } = storage;
  const asked: string[] = [];
  vi.spyOn(storage, "saveBook").mockImplementation(async (record, pages) => {
    asked.push("book");
    await gate();
    return saveBook(record, pages);
  });
  vi.spyOn(storage, "savePage").mockImplementation(async (page) => {
    asked.push("page");
    await gate();
    return savePage(page);
  });
  const land = async () => {
    waiting.shift()!();
    await vi.advanceTimersByTimeAsync(0);
  };
  /** How many writes have been asked and not yet let through. */
  return { asked, holds: () => waiting.length, land };
}

describe("saving a book by itself", () => {
  it("asks for the write of a change at once, and writes the one page that changed", async () => {
    const { storage, saver, book } = await saving();
    saver.change(written(book, "a", 2));
    // In the same turn: a page that is left has no later (WebKit drops what is asked then).
    // The page holds something for the first time, so the record counts it: one write.
    expect(storage.written).toEqual([[`book ${book.id}`, `page ${book.pages[2].id}`]]);
    await vi.advanceTimersByTimeAsync(0);
    expect(await textIn(storage, book, 2)).toEqual(["a"]);
  });

  it("writes a page alone where the record says the same", async () => {
    const { storage, saver, book } = await saving();
    const first = written(book, "a");
    saver.change(first);
    await vi.advanceTimersByTimeAsync(0);
    storage.written.length = 0;
    saver.change(written(first, "ab"));
    expect(storage.written).toEqual([[`page ${book.pages[0].id}`]]);
  });

  it("gathers what changes while a write is under way, and writes it in one as that ends", async () => {
    const { storage, saver, book } = await saving();
    const writes = held(storage);
    let now = written(book, "a");
    saver.change(now);
    for (const value of ["ab", "abc", "abcd"]) saver.change((now = written(now, value)));
    saver.change((now = written(now, "z", 1)));
    // Never a queue: one write under way, however much is typed.
    expect(writes.asked).toEqual(["book"]);
    await writes.land();
    // Two pages now, and the record that counts the second: all in one.
    expect(writes.asked).toEqual(["book", "book"]);
    expect(writes.holds()).toBe(1);
    await writes.land();
    expect(await textIn(storage, book, 0)).toEqual(["abcd"]);
    expect(await textIn(storage, book, 1)).toEqual(["z"]);
    expect(saver.pending()).toBe(false);
  });

  it("writes what has gathered at once when told to, beside the write under way", async () => {
    const { storage, saver, book } = await saving();
    const writes = held(storage);
    const first = written(book, "a");
    saver.change(first);
    saver.change(written(first, "ab"));
    // The page is being hidden: what waits for the first write may wait for ever.
    const all = saver.flush();
    expect(writes.asked).toEqual(["book", "page"]);
    await writes.land();
    await writes.land();
    await expect(all).resolves.toBe(true);
    expect(await textIn(storage, book)).toEqual(["ab"]);
  });

  it("says saving only once a change has waited long enough to be noticed", async () => {
    const { storage, saver, book } = await saving();
    const writes = held(storage);
    const told: string[] = [];
    saver.subscribe(() => told.push(saver.state()));
    saver.change(written(book, "a"));
    await vi.advanceTimersByTimeAsync(299);
    expect(saver.state()).toBe("saved");
    await vi.advanceTimersByTimeAsync(1);
    expect(saver.state()).toBe("saving");
    await vi.advanceTimersByTimeAsync(5000);
    expect(saver.state()).toBe("saving");
    await writes.land();
    expect(told).toEqual(["saving", "saved"]);
  });

  it("says nothing while typing whose every change is soon written", async () => {
    const { storage, saver, book } = await saving();
    const { saveBook, savePage } = storage;
    const slowly = () => new Promise((done) => setTimeout(done, 50));
    vi.spyOn(storage, "saveBook").mockImplementation(async (...args) => (await slowly(), saveBook(...args)));
    vi.spyOn(storage, "savePage").mockImplementation(async (page) => (await slowly(), savePage(page)));
    const told = vi.fn();
    saver.subscribe(told);
    // A key every 30 ms for three seconds: there is always something not yet written.
    let now = book;
    for (let key = 1; key <= 100; key++) {
      saver.change((now = written(now, "x".repeat(key))));
      await vi.advanceTimersByTimeAsync(30);
      expect(saver.pending()).toBe(true);
    }
    await vi.advanceTimersByTimeAsync(500);
    expect(told).not.toHaveBeenCalled();
    expect(await textIn(storage, book)).toEqual(["x".repeat(100)]);
  });

  it("says saved, once it has said saving, only when all is written", async () => {
    const { storage, saver, book } = await saving();
    const writes = held(storage);
    const first = written(book, "a");
    saver.change(first);
    await vi.advanceTimersByTimeAsync(400);
    saver.change(written(first, "ab"));
    await writes.land();
    // What gathered has not waited long, and yet it is not saved.
    expect(saver.state()).toBe("saving");
    await writes.land();
    expect(saver.state()).toBe("saved");
  });

  it("writes what changed during a write that failed, with what failed, and then stops trying", async () => {
    const { storage, saver, book } = await saving();
    const writes = held(storage);
    storage.fail("full");
    const first = written(book, "a");
    saver.change(first);
    saver.change(written(first, "b", 1));
    await writes.land();
    expect(writes.asked).toEqual(["book", "book"]);
    await writes.land();
    expect(saver.state()).toBe("failed");
    await vi.advanceTimersByTimeAsync(60_000);
    expect(writes.asked).toHaveLength(2);
    expect(saver.pending()).toBe(true);
  });

  it("keeps a change that could not be written, and writes it with the next one", async () => {
    const { storage, saver, book } = await saving();
    storage.fail("full");
    const first = written(book, "a", 0);
    saver.change(first);
    await vi.advanceTimersByTimeAsync(0);
    expect(saver.state()).toBe("failed");
    expect(saver.pending()).toBe(true);
    // No trying over and over by itself.
    await vi.advanceTimersByTimeAsync(60_000);
    storage.fail(null);
    expect(storage.written).toEqual([]);
    saver.change(written(first, "b", 1));
    // Not yet saved: what failed is still only in memory.
    expect(saver.state()).toBe("failed");
    await vi.advanceTimersByTimeAsync(0);
    expect(await textIn(storage, book, 0)).toEqual(["a"]);
    expect(await textIn(storage, book, 1)).toEqual(["b"]);
    expect(saver.state()).toBe("saved");
  });

  it("tells whoever asked how each write ended", async () => {
    const storage = createMemoryStorage();
    storage.fail("full");
    const ended = vi.fn();
    const saver = createSaver({ storage, book: fresh(), stored: null, ended });
    await saver.flush();
    expect(ended).toHaveBeenLastCalledWith("full");
    storage.fail(null);
    await saver.flush();
    expect(ended).toHaveBeenLastCalledWith(null);
  });

  it("writes a new book whole, record and pages in one", async () => {
    const storage = createMemoryStorage();
    const book = fresh();
    const saver = createSaver({ storage, book, stored: null });
    expect(saver.state()).toBe("saving");
    await saver.flush();
    expect(storage.written).toEqual([[`book ${book.id}`, ...book.pages.map((page) => `page ${page.id}`)]]);
  });

  it("keeps the page last seen without saying that it is saving", async () => {
    const { storage, saver, book } = await saving();
    saver.change({ ...book, lastPage: 4 });
    expect(saver.state()).toBe("saved");
    await vi.advanceTimersByTimeAsync(1000);
    expect(storage.written).toEqual([[`book ${book.id}`]]);
    expect(storage.stores.books.get(book.id)).toMatchObject({ lastPage: 4 });
  });

  it("asks for nothing more once stopped, and goes on with what is left when resumed", async () => {
    const { storage, saver, book } = await saving();
    const writes = held(storage);
    const first = written(book, "a");
    saver.change(first);
    saver.change(written(first, "ab"));
    // The book is about to be replaced: what has gathered is not to be written after that.
    saver.stop();
    await writes.land();
    void saver.flush();
    expect(writes.asked).toEqual(["book"]);
    // It was not replaced after all.
    saver.resume();
    expect(writes.asked).toEqual(["book", "page"]);
    await writes.land();
    expect(await textIn(storage, book)).toEqual(["ab"]);
  });

  it("writes nothing for a book that reads the same", async () => {
    const { storage, saver, book } = await saving();
    saver.change({ ...book });
    await vi.advanceTimersByTimeAsync(5000);
    expect(storage.written).toEqual([]);
  });
});
