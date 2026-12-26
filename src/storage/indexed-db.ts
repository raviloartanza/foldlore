/**
 * The book in the browser's own database (docs/ARCHITECTURE.md, Data Model): `asterism`,
 * with five stores and no unique index but the keys, because a Safari lost the old record of a
 * write that failed on one. A write is asked for without a pause where the database is open,
 * so that what is written as the page is hidden goes out with it.
 */
import { recordOf } from "@/book/record";
import type { Page } from "@/book/types";
import { done, failed, loaded, NAMED, namedBook, type Failure, type Result, type Storage } from "./storage";

const NAME = "asterism";
const VERSION = 1;

type Name = "books" | "pages" | "settings";
type Stores = (name: Name) => IDBObjectStore;

/** All five stores are made in the first version, those of later parts among them. */
function make(database: IDBDatabase) {
  database.createObjectStore("books", { keyPath: "id" });
  database.createObjectStore("pages", { keyPath: "id" }).createIndex("bookId", "bookId");
  database.createObjectStore("photos", { keyPath: "id" });
  database.createObjectStore("cutouts", { keyPath: "id" });
  database.createObjectStore("settings", { keyPath: "name" });
}

const failureOf = (problem: unknown): Failure =>
  (problem as DOMException | null)?.name === "QuotaExceededError" ? "full" : "refused";

export function createIndexedStorage(): Storage {
  let open: IDBDatabase | null = null;
  let opening: Promise<IDBDatabase> | null = null;

  const forget = (gone: IDBDatabase) => {
    if (open !== gone) return;
    open = null;
    opening = null;
  };

  const connect = () =>
    (opening ??= new Promise<IDBDatabase>((resolve, reject) => {
      // Where storage is blocked, asking for it throws: the promise is refused with it.
      const request = indexedDB.open(NAME, VERSION);
      request.onupgradeneeded = () => make(request.result);
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const database = (open = request.result);
        // A newer release in another tab needs the database: this connection gives way, once
        // what has been asked of it is written.
        database.onversionchange = () => {
          database.close();
          forget(database);
        };
        database.onclose = () => forget(database);
        resolve(database);
      };
    }).catch((problem: unknown) => {
      opening = null;
      throw problem;
    }));

  /** One transaction: `work` asks, and what it gives back is read once all is done. */
  async function run<T>(
    names: Name[],
    mode: IDBTransactionMode,
    work: (stores: Stores) => () => T,
    { commit = false, again = true } = {},
  ): Promise<Result<T>> {
    try {
      const database = open ?? (await connect());
      let transaction: IDBTransaction;
      try {
        transaction = database.transaction(names, mode);
      } catch (problem) {
        // A connection the browser has closed by itself: one new one is tried.
        forget(database);
        if (again) return run(names, mode, work, { commit, again: false });
        throw problem;
      }
      const ended = new Promise<void>((resolve, reject) => {
        transaction.oncomplete = () => resolve();
        transaction.onabort = () => reject(transaction.error);
      });
      let result: () => T;
      try {
        result = work((name) => transaction.objectStore(name));
        // Told that nothing more is asked of it, it commits without waiting to be sure.
        if (commit) transaction.commit?.();
      } catch (problem) {
        ended.catch(() => {});
        transaction.abort();
        throw problem;
      }
      await ended;
      return { ok: true, value: result() };
    } catch (problem) {
      return failed(failureOf(problem));
    }
  }

  /**
   * Writes in one transaction. What is asked is asked at once, with `commit`, unless some of
   * it waits on an answer: then the transaction commits by itself once all of it is done.
   */
  const write = async (names: Name[], work: (stores: Stores) => void, commit = true) => {
    const result = await run(
      names,
      "readwrite",
      (stores) => {
        work(stores);
        return () => {};
      },
      { commit },
    );
    return result.ok ? done : result;
  };

  return {
    async loadBook() {
      const result = await run(["settings", "books", "pages"], "readonly", (stores) => {
        const setting = stores("settings").get(NAMED);
        let named: ReturnType<typeof namedBook> = { ok: true, value: null };
        let record: IDBRequest | undefined;
        let pages: IDBRequest | undefined;
        setting.onsuccess = () => {
          named = namedBook(setting.result);
          if (!named.ok || named.value === null) return;
          record = stores("books").get(named.value);
          pages = stores("pages").index("bookId").getAll(named.value);
        };
        return () => {
          if (!named.ok) return named;
          return loaded(record?.result, new Map(((pages?.result ?? []) as Page[]).map((page) => [page.id, page])));
        };
      });
      return result.ok ? result.value : result;
    },

    saveBook: (record, pages = []) =>
      write(["books", "pages", "settings"], (stores) => {
        for (const page of pages) stores("pages").put(page);
        stores("books").put(record);
        stores("settings").put({ name: NAMED, value: record.id });
      }),

    savePage: (page) => write(["pages"], (stores) => void stores("pages").put(page)),

    replaceBook: (book) =>
      write(
        ["books", "pages", "settings"],
        (stores) => {
          // Asked before the new name is written, so that it answers with the old one.
          const setting = stores("settings").get(NAMED);
          setting.onsuccess = () => {
            const old = namedBook(setting.result);
            if (!old.ok || old.value === null) return;
            stores("books").delete(old.value);
            const theirs = stores("pages").index("bookId").getAllKeys(old.value);
            theirs.onsuccess = () => theirs.result.forEach((key) => stores("pages").delete(key));
          };
          for (const page of book.pages) stores("pages").put(page);
          stores("books").put(recordOf(book));
          stores("settings").put({ name: NAMED, value: book.id });
        },
        false,
      ),

    keep() {
      void navigator.storage?.persist?.().catch(() => {});
    },
  };
}
