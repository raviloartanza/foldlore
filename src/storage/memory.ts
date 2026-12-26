/** The in-memory twin of the database, for tests: it can be told to be full, or to refuse. */
import { recordOf } from "@/book/record";
import type { Page } from "@/book/types";
import { done, failed, loaded, NAMED, namedBook, type Failure, type Storage } from "./storage";

export function createMemoryStorage() {
  const books = new Map<string, unknown>();
  const pages = new Map<string, unknown>();
  const settings = new Map<string, unknown>();
  let failing: Exclude<Failure, "damaged"> | null = null;
  /** What each write that went through held, the latest last. */
  const written: string[][] = [];
  let kept = 0;

  const writing = (change: () => string[]) => {
    if (failing) return failed(failing);
    written.push(change());
    return done;
  };

  const put = (page: Page) => {
    pages.set(page.id, structuredClone(page));
    return `page ${page.id}`;
  };

  return {
    stores: { books, pages, settings },
    written,
    /** How often the browser was asked to keep what is kept. */
    kept: () => kept,
    fail(how: typeof failing) {
      failing = how;
    },
    async loadBook() {
      if (failing === "refused") return failed("refused");
      const named = namedBook(settings.get(NAMED));
      if (!named.ok || named.value === null) return named.ok ? { ok: true as const, value: null } : named;
      return loaded(structuredClone(books.get(named.value)), structuredClone(pages));
    },
    saveBook: async (record, its = []) =>
      writing(() => {
        books.set(record.id, structuredClone(record));
        settings.set(NAMED, { name: NAMED, value: record.id });
        return [`book ${record.id}`, ...its.map(put)];
      }),
    savePage: async (page) => writing(() => [put(page)]),
    replaceBook: async (book) =>
      writing(() => {
        const old = namedBook(settings.get(NAMED));
        if (old.ok && old.value !== null) {
          books.delete(old.value);
          for (const [id, page] of pages) if ((page as Page).bookId === old.value) pages.delete(id);
        }
        books.set(book.id, structuredClone(recordOf(book)));
        settings.set(NAMED, { name: NAMED, value: book.id });
        return [`book ${book.id}`, ...book.pages.map(put)];
      }),
    keep: () => void (kept += 1),
  } satisfies Storage & Record<string, unknown>;
}
