/**
 * Saving by itself (docs/ARCHITECTURE.md, Data Flow): a change is written at once. While a
 * write is under way further changes gather, and go together as soon as it ends, so there is
 * never a queue. There is no pause before a write, because WebKit drops one asked for while
 * the page is being left; for the same reason a hidden page writes what has gathered without
 * waiting. One page is one write. What could not be written is kept, and goes again with the
 * next change.
 */
import { recordOf, type BookRecord } from "@/book/record";
import type { Book, Page } from "@/book/types";
import type { Failure, Storage } from "@/storage/storage";

/** How long a change waits, in milliseconds, before it is said to be saving. */
const NOTICED = 300;

/** What the visitor is told of the last change. */
export type SaveState = "saving" | "saved" | "failed";

/** What a record says of its book, apart from where it was left and when. */
const substance = ({ lastPage, openedAt, ...record }: BookRecord) => {
  void lastPage;
  void openedAt;
  return JSON.stringify(record);
};

export type Saver = ReturnType<typeof createSaver>;

export function createSaver({
  storage,
  book,
  stored,
  ended,
}: {
  storage: Storage;
  book: Book;
  /** The book as storage has it; null for one it does not have. */
  stored: Book | null;
  /** How each write ended: null where it went through. */
  ended?: (failure: Failure | null) => void;
}) {
  let latest = stored ?? book;
  /** What is not written yet: pages by id, and the record. */
  const pages = new Set<string>(stored ? [] : book.pages.map((page) => page.id));
  let record = !stored;
  /** Whether what is not written holds anything of the visitor's doing: words, not the page seen. */
  let content = !stored;
  let failing = false;
  let stopped = false;
  /** Whether a change has come since the last write was asked, to go as that one ends. */
  let gathered = false;
  /** Since when the content not yet asked of storage has waited; null where there is none. */
  let since: number | null = content ? Date.now() : null;
  /** The writes under way, and since when the content of each has waited; null without any. */
  const sending = new Map<Promise<void>, number | null>();
  const listeners = new Set<() => void>();
  let state: SaveState = content ? "saving" : "saved";
  let noticing: ReturnType<typeof setTimeout> | undefined;

  const unwritten = () => record || pages.size > 0;

  const tell = () => {
    clearTimeout(noticing);
    /** Since when each change of content that is not in storage has waited. */
    const waiting = [since, ...sending.values()].filter((from) => from !== null);
    const next: SaveState = failing && (unwritten() || sending.size) ? "failed" : waiting.length ? "saving" : "saved";
    if (next === state) return;
    if (next === "saving") {
      // Said only of a change that has waited long enough to be noticed: the status does not
      // flicker at every key, and a screen reader does not read it out each time.
      const left = Math.min(...waiting) + NOTICED - Date.now();
      if (left > 0) return void (noticing = setTimeout(tell, left));
    }
    state = next;
    listeners.forEach((listener) => listener());
  };

  /** Asks for the writes of all that is not yet written. */
  const send = () => {
    gathered = false;
    if (stopped || !unwritten()) return;
    const its = latest.pages.filter((page) => pages.has(page.id));
    const sent = { record, content, since };
    pages.clear();
    record = false;
    content = false;
    since = null;
    // The record goes with any pages that changed it, all or none; a page alone by itself.
    const asked = sent.record ? [storage.saveBook(recordOf(latest), its)] : its.map((page) => storage.savePage(page));
    const done: Promise<void> = Promise.all(asked).then((results) => {
      sending.delete(done);
      const failure = results.flatMap((result) => (result.ok ? [] : [result.failure]))[0] ?? null;
      failing = failure !== null;
      if (failure) {
        its.forEach((page) => pages.add(page.id));
        record ||= sent.record;
        content ||= sent.content;
        since = sent.since ?? since;
      }
      if (gathered && !sending.size) send();
      ended?.(failure);
      tell();
    });
    sending.set(done, sent.since);
    tell();
  };

  if (!stored) send();

  return {
    state: () => state,
    /** Whether anything is not yet in storage. */
    pending: () => unwritten() || sending.size > 0,
    failing: () => failing,
    /** The book as it now is. */
    change(next: Book) {
      if (next === latest) return;
      const was = new Map<string, Page>(latest.pages.map((page) => [page.id, page]));
      const changed = next.pages.filter((page) => was.get(page.id) !== page);
      const [before, after] = [recordOf(latest), recordOf(next)];
      latest = next;
      const moved = JSON.stringify(before) !== JSON.stringify(after);
      if (!changed.length && !moved) return;
      changed.forEach((page) => pages.add(page.id));
      record ||= moved;
      if (changed.length > 0 || substance(before) !== substance(after)) {
        content = true;
        since ??= Date.now();
      }
      if (sending.size) gathered = true;
      else send();
      tell();
    },
    /**
     * Writes what is left without waiting for the write under way, which a hidden page may
     * not outlive; true once all of it is in storage.
     */
    async flush() {
      send();
      await Promise.all(sending.keys());
      return !unwritten();
    },
    /** For a book that is being replaced: nothing more of it is asked of storage. */
    stop() {
      stopped = true;
    },
    /** It stays after all. */
    resume() {
      stopped = false;
      send();
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}
