/**
 * What keeps the visitor's book (docs/ARCHITECTURE.md, API Contracts), and how what was
 * kept is read back: through the schema, and never guessed at (docs/SECURITY.md, Trust
 * Boundaries). Every failure is told to whoever asked.
 */
import type { BookRecord } from "@/book/record";
import { readBook, readRecord } from "@/book/schema";
import type { Book, Page } from "@/book/types";

/** No room left; the browser will not have it; or what is stored does not fit a book. */
export type Failure = "full" | "refused" | "damaged";
export type Result<T = void> = { ok: true; value: T } | { ok: false; failure: Failure };

export const done: Result = { ok: true, value: undefined };
export const failed = (failure: Failure) => ({ ok: false, failure }) as const;

export type Storage = {
  /** The visitor's book, which the settings name, with its pages; null where there is none yet. */
  loadBook(): Promise<Result<Book | null>>;
  /** The visitor's record, any of its pages with it, and its name in the settings: all or none. */
  saveBook(record: BookRecord, pages?: readonly Page[]): Promise<Result>;
  savePage(page: Page): Promise<Result>;
  /**
   * The book in the place of the visitor's: its record, its pages, and its name written, and
   * the old record and its pages deleted, all or none.
   */
  replaceBook(book: Book): Promise<Result>;
  /** Asks the browser not to clear what is kept; some ask the visitor first. */
  keep(): void;
};

/** The setting that names the visitor's book. */
export const NAMED = "book";
export type Setting = { name: string; value: unknown };

/** The id the setting gives; null where nothing is named. */
export function namedBook(setting: unknown): Result<string | null> {
  if (setting === undefined) return { ok: true, value: null };
  const value = (setting as Setting).value;
  return typeof value === "string" ? { ok: true, value } : failed("damaged");
}

/** `pages` is whatever is stored under the book's page ids, by id. */
export function loaded(record: unknown, pages: ReadonlyMap<string, unknown>): Result<Book | null> {
  if (record === undefined) return { ok: true, value: null };
  const read = readRecord(record);
  if (!read.ok) return failed("damaged");
  const { pageIds, ...cover } = read.value;
  const book = readBook({ ...cover, pages: pageIds.map((id) => pages.get(id)) });
  return book.ok ? { ok: true, value: book.value } : failed("damaged");
}
