import { describe, expect, it } from "vitest";
import { newBook, newTextBox } from "@/book/new";
import { recordOf } from "@/book/record";
import type { Book } from "@/book/types";
import { createMemoryStorage } from "./memory";

function book(id = "b", title = "Diary"): Book {
  let next = 0;
  const made = newBook({ title, now: 5, makeId: () => `${id}-${next++}` });
  made.pages[1].items.push(newTextBox({ id: "t", x: 540, y: 120, width: 600, text: "one", lines: ["one"] }));
  return made;
}

async function filled(made: Book) {
  const storage = createMemoryStorage();
  await storage.saveBook(recordOf(made), made.pages);
  return storage;
}

const value = <T>(result: { ok: true; value: T } | { ok: false }) => (result.ok ? result.value : undefined);

describe("storage", () => {
  it("has no book before one is saved", async () => {
    expect(await createMemoryStorage().loadBook()).toEqual({ ok: true, value: null });
  });

  it("gives back the visitor's book, as a copy of its own", async () => {
    const made = book();
    const storage = await filled(made);
    const loaded = value(await storage.loadBook())!;
    expect(loaded).toEqual(made);
    expect(loaded.pages[0]).not.toBe(made.pages[0]);
  });

  it("names the book saved last as the visitor's, and leaves the one before as it is", async () => {
    const [one, two] = [book("a"), book("b", "Second")];
    const storage = await filled(one);
    await storage.saveBook(recordOf(two), two.pages);
    expect(value(await storage.loadBook())).toEqual(two);
    expect(storage.stores.books.has(one.id)).toBe(true);
    expect(storage.stores.pages.size).toBe(24);
  });

  it("writes one page without the others", async () => {
    const made = book();
    const storage = await filled(made);
    const changed = { ...made.pages[2], paper: { kind: "lined" as const, tone: "white" as const } };
    await storage.savePage(changed);
    expect(value(await storage.loadBook())!.pages[2]).toEqual(changed);
    expect(storage.written.at(-1)).toEqual([`page ${changed.id}`]);
  });

  it.each([
    ["a record that does not fit", (storage: ReturnType<typeof createMemoryStorage>) => storage.stores.books.set("b-0", { ...recordOf(book()), title: 7 })],
    ["a page that does not fit", (storage: ReturnType<typeof createMemoryStorage>) => storage.stores.pages.set("b-2", { id: "b-2", bookId: "b-0", paper: null, items: [] })],
    ["a page of another book", (storage: ReturnType<typeof createMemoryStorage>) => storage.stores.pages.set("b-2", { id: "b-2", bookId: "x", paper: { kind: "plain", tone: "white" }, items: [] })],
    ["a missing page", (storage: ReturnType<typeof createMemoryStorage>) => storage.stores.pages.delete("b-2")],
    ["a name that is none", (storage: ReturnType<typeof createMemoryStorage>) => storage.stores.settings.set("book", { name: "book", value: 7 })],
  ])("will not give a book with %s, and leaves what is stored as it was", async (_, spoil) => {
    const storage = await filled(book());
    spoil(storage);
    const before = structuredClone([...storage.stores.books, ...storage.stores.pages]);
    expect(await storage.loadBook()).toEqual({ ok: false, failure: "damaged" });
    expect([...storage.stores.books, ...storage.stores.pages]).toEqual(before);
  });

  it("writes nothing when it is full, and still reads", async () => {
    const made = book();
    const storage = await filled(made);
    storage.fail("full");
    const other = book("c");
    expect(await storage.saveBook(recordOf(other), other.pages)).toEqual({ ok: false, failure: "full" });
    expect(await storage.savePage(made.pages[0])).toEqual({ ok: false, failure: "full" });
    expect(storage.stores.books.size).toBe(1);
    expect(value(await storage.loadBook())).toEqual(made);
  });

  it("puts a new book in the place of the visitor's, and keeps nothing of the old one", async () => {
    const [one, two] = [book("a"), book("c", "Second")];
    const storage = await filled(one);
    expect(await storage.replaceBook(two)).toEqual({ ok: true, value: undefined });
    expect(value(await storage.loadBook())).toEqual(two);
    expect([...storage.stores.books.keys()]).toEqual([two.id]);
    expect([...storage.stores.pages.keys()].sort()).toEqual(two.pages.map((page) => page.id).sort());
  });

  it("leaves another book's record where it is, as one that could not be read is left", async () => {
    const [damaged, one, two] = [book("a"), book("c"), book("d")];
    const storage = await filled(damaged);
    await storage.saveBook(recordOf(one), one.pages);
    await storage.replaceBook(two);
    expect([...storage.stores.books.keys()].sort()).toEqual([damaged.id, two.id]);
    expect(storage.stores.pages.size).toBe(24);
  });

  it.each(["full", "refused"] as const)("leaves the old book as it was where the browser is %s", async (how) => {
    const made = book("a");
    const storage = await filled(made);
    storage.fail(how);
    expect(await storage.replaceBook(book("c"))).toEqual({ ok: false, failure: how });
    storage.fail(null);
    expect(value(await storage.loadBook())).toEqual(made);
    expect(storage.stores.books.size).toBe(1);
    expect(storage.stores.pages.size).toBe(12);
  });

  it("answers nothing when the browser refuses it", async () => {
    const storage = createMemoryStorage();
    storage.fail("refused");
    const refused = { ok: false, failure: "refused" };
    expect(await storage.loadBook()).toEqual(refused);
    expect(await storage.savePage(book().pages[0])).toEqual(refused);
  });
});
