/**
 * The visitor's book in this tab (docs/ARCHITECTURE.md, Data Model and Two tabs): the one the
 * settings name. A tab changes it only while it holds it by its lock, and reads it again as it
 * takes it, so that an old copy is never written over what another tab saved (PRD FR-37).
 */
import { applyCommand, type Command } from "@/book/commands";
import type { Constellation } from "@/book/constellation";
import { newBook } from "@/book/new";
import { recordOf } from "@/book/record";
import { cleanTitle } from "@/book/title";
import type { Book } from "@/book/types";
import { done, failed, type Failure, type Storage } from "@/storage/storage";
import { createBookStore, type BookStore } from "./book-store";
import type { Locks, Release } from "./locks";
import { createSaver, type Saver } from "./saver";

/** What the visitor is to be told (DESIGN.md, Voice and Tone). */
export type Notice = "full" | "refused" | "damaged" | "elsewhere";

/** Why the book is not given: another tab has it, or it could not be read. */
export type Refusal = "elsewhere" | "damaged" | "failed";

/** The book as this tab holds it, to be changed. */
export type Session = {
  store: BookStore;
  saver: Pick<Saver, "state" | "subscribe">;
  /** It is opened: now is the last time it was. */
  opened(): void;
  /** The page it lies open at. */
  see(page: number): void;
  /** What writing would change if it ended now: saved, though the book itself has not changed. */
  sketch(command: Command | null): void;
  /** Writes what is left, and gives the book up once all of it is written. */
  close(): Promise<void>;
};

export type VisitorBook = ReturnType<typeof createVisitorBook>;

const LOCK = "asterism.book";

export function createVisitorBook({
  storage,
  locks,
  now = Date.now,
  makeId = () => crypto.randomUUID(),
}: {
  storage: Storage;
  locks: Locks;
  now?: () => number;
  makeId?: () => string;
}) {
  /** The book as it was last read or given up. */
  let known: Book | null = null;
  let notices: readonly Notice[] = [];
  /** Whether the database has ever said what it holds. */
  let answered = false;
  /** The record that is named does not fit a book: it is left as it is. */
  let damaged = false;
  /** What writes are failing for, until one goes through: said once each time. */
  const failing = new Set<Failure>();
  let asked = false;
  let mine: { session: Session; saver: Saver; release: Release; closed: boolean } | null = null;
  /** The lock is being asked for. */
  let taking: Promise<Session | Refusal> | null = null;
  /** How often the book has been asked for. */
  let asks = 0;
  /** Another book is taking its place: the one held is neither given up nor asked for. */
  let replacing = false;
  const listeners = new Set<() => void>();
  const tell = () => listeners.forEach((listener) => listener());

  const raise = (notice: Notice) => {
    if (notices.includes(notice)) return;
    notices = [...notices, notice];
    tell();
  };

  const dismiss = (notice: Notice) => {
    if (!notices.includes(notice)) return;
    notices = notices.filter((other) => other !== notice);
    tell();
  };

  const fail = (failure: Failure) => {
    if (failing.has(failure)) return;
    failing.add(failure);
    if (failure !== "damaged") raise(failure);
  };

  const unreadable = () => {
    if (damaged) return;
    damaged = true;
    raise("damaged");
    tell();
  };

  /** The database answered with the book it holds. */
  const readable = (book: Book | null) => {
    answered = true;
    known = book;
    damaged = false;
    dismiss("damaged");
    tell();
  };

  const fresh = () => newBook({ title: "", now: now(), makeId });

  const keep = () => {
    if (asked) return;
    asked = true;
    storage.keep();
  };

  /** A closed book is given up once nothing of it is left to write. */
  const letGo = () => {
    if (replacing || !mine?.closed || mine.saver.pending()) return;
    known = mine.session.store.book();
    const { release } = mine;
    mine = null;
    release();
  };

  const ended = (failure: Failure | null) => {
    if (failure) return fail(failure);
    failing.clear();
    letGo();
  };

  function take(book: Book, stored: Book | null, release: Release, into: Storage) {
    const store = createBookStore();
    store.open(book);
    const saver = createSaver({ storage: into, book, stored, ended });
    let seen: number | null = null;
    let sketched: Command | null = null;
    let before = book;

    /** The book as it is to be kept. */
    const compose = () => {
      let next = store.book()!;
      if (sketched) next = applyCommand(next, sketched).book;
      if (seen !== null && seen !== next.lastPage) next = { ...next, lastPage: seen };
      saver.change(next);
    };

    store.subscribe(() => {
      const next = store.book()!;
      if (next.title !== before.title || next.pages !== before.pages || next.constellation !== before.constellation) keep();
      before = next;
      // The book holds it now, or has moved on from it.
      sketched = null;
      compose();
      tell();
    });

    const held = {
      release,
      saver,
      closed: false,
      session: {
        store,
        saver,
        opened: () => store.open({ ...store.book()!, openedAt: now() }),
        see(page: number) {
          seen = page;
          compose();
        },
        sketch(command: Command | null) {
          sketched = command;
          if (command) keep();
          compose();
        },
        async close() {
          held.closed = true;
          sketched = null;
          compose();
          await saver.flush();
          letGo();
        },
      } satisfies Session,
    };
    mine = held;
    tell();
    if (!stored) {
      if (book.title) keep();
      void saver.flush();
    }
    return held.session;
  }

  async function claim(): Promise<Session | Refusal> {
    const release = await locks.take(LOCK);
    if (!release) {
      raise("elsewhere");
      return "elsewhere";
    }
    dismiss("elsewhere");
    const result = await storage.loadBook();
    if (result.ok) {
      readable(result.value);
      return take(result.value ?? fresh(), result.value, release, storage);
    }
    if (result.failure === "refused" && !answered) {
      // A browser that never let itself be read: the book lasts as long as the tab, and is never
      // written, since there may be a book there that was not seen.
      fail("refused");
      const nowhere = async () => failed("refused");
      return take(known ?? fresh(), null, release, { ...storage, saveBook: nowhere, savePage: nowhere });
    }
    release();
    if (result.failure === "damaged") {
      unreadable();
      // Said again each time it is asked for, dismissed or not.
      raise("damaged");
      return "damaged";
    }
    fail(result.failure);
    return "failed";
  }

  /** The book, taken to be changed: once, however many ask at the same time. */
  function hold(): Promise<Session | Refusal> {
    asks++;
    if (!mine) return (taking ??= claim().finally(() => (taking = null)));
    if (mine.closed) {
      mine.closed = false;
      const { store } = mine.session;
      // Undo and redo cover what is changed from here on (PRD FR-20).
      store.open({ ...store.book()! });
    }
    return Promise.resolve(mine.session);
  }

  return {
    /** The book as this tab has it, or as it was last read; null where there is none. */
    book: () => (mine ? mine.session.store.book() : known),
    /** Whether that answer is the database's: before it has spoken, nothing is known. */
    answered: () => answered,
    damaged: () => damaged,
    notices: () => notices,
    dismiss,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    hold,

    /** Reads the closed book again, without taking it. */
    async read() {
      if (mine) return;
      const result = await storage.loadBook();
      // Taken meanwhile: what is held is newer than what was read.
      if (mine) return;
      if (result.ok) readable(result.value);
      else if (result.failure === "damaged") unreadable();
      else fail(result.failure);
    },

    /** The figure finished on the cover becomes part of the book, which is taken to be opened. */
    async join(constellation: Constellation) {
      const session = await hold();
      if (typeof session !== "string") session.store.apply({ type: "set-constellation", constellation });
      return session;
    },

    /** Writes a title, on the closed book or the open one (PRD FR-08). */
    async rename(title: string) {
      const session = await hold();
      if (typeof session !== "string") session.store.apply({ type: "set-title", title: cleanTitle(title) });
    },

    /** The closed book has had its say: it is written, and given up unless asked for again. */
    async settle() {
      const before = asks;
      await taking;
      if (asks === before) await mine?.session.close();
    },

    /** In place of a book that cannot be read, which stays where it is. */
    async startNew() {
      const release = await locks.take(LOCK);
      if (!release) return raise("elsewhere");
      let result = await storage.loadBook();
      // Another tab may have started one already.
      if (!result.ok && result.failure === "damaged") {
        const book = fresh();
        const saved = await storage.saveBook(recordOf(book), book.pages);
        result = saved.ok ? { ok: true, value: book } : saved;
      }
      release();
      if (result.ok) readable(result.value);
      else fail(result.failure);
    },

    /**
     * A new book, or `next`, in the place of the visitor's (PRD FR-09): all of it or nothing.
     * True once it is there; false where it is not, the old one as it was, and why is said.
     */
    async replace(next: Book = fresh()): Promise<boolean> {
      await taking;
      if (replacing) return false;
      replacing = true;
      try {
        const held = mine;
        const release = held?.release ?? (await locks.take(LOCK));
        if (!release) {
          raise("elsewhere");
          return false;
        }
        dismiss("elsewhere");
        // Nothing of the old book is to be written after the new one: what has gathered stays
        // here, and what is under way lands first.
        held?.saver.stop();
        await held?.saver.flush();
        // A browser that never let itself be read: the new book lasts as long as the tab, as
        // the old one would have, and nothing is written over a book that may be there unseen.
        const result = answered ? await storage.replaceBook(next) : done;
        if (!result.ok) {
          held?.saver.resume();
          if (!held) release();
          failing.add(result.failure);
          // Said each time it is asked for, dismissed or not.
          raise(result.failure);
          return false;
        }
        mine = null;
        release();
        known = next;
        damaged = false;
        if (answered) {
          failing.clear();
          dismiss("full");
          dismiss("refused");
          dismiss("damaged");
        }
        tell();
        return true;
      } finally {
        replacing = false;
        letGo();
      }
    },

    /** Writes at once what is not yet written: the page is being hidden. */
    flush() {
      void mine?.saver.flush();
    },
  };
}
