"use client";

/**
 * Where everyone arrives: the closed book in the middle (PRD FR-01). While it is unopened its
 * stars are joined there (PRD FR-38); once it has its figure its title is below it, and the open
 * book comes over them when it is opened.
 */
import Ellipsis from "lucide-react/icons/ellipsis";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import { CLOSED_BOOK } from "@/book/closed-book";
import type { Constellation } from "@/book/constellation";
import { filledPages } from "@/book/filled";
import { ClosedBook, type ClosedBookHandle } from "@/cover/closed-book";
import { rememberFigure } from "@/cover/first-paint";
import { UNJOINED, type Joining } from "@/cover/joining";
import { readStars, rememberStars, starsScript } from "@/sky/page-stars";
import { SkyPlate } from "@/sky/plate";
import { createSky, type Sky } from "@/sky/sky";
import { WORDMARK } from "@/sky/wordmark";
import { newBook } from "@/book/new";
import { createIndexedStorage } from "@/storage/indexed-db";
import { createLocks } from "@/store/locks";
import { createVisitorBook } from "@/store/visitor-book";
import { SkyHoldControl } from "@/ui/sky-hold-control";
import { ThemeModeControl } from "@/ui/theme-mode-control";
import { TitleField } from "@/ui/title-field";
import { JoiningControls } from "./joining-controls";
import { lazyPictures } from "./lazy-pictures";
import { NewBookDialog } from "./new-book-dialog";
import { Notices } from "./notices";
import { useBookPath } from "./use-book-path";
import { useClosedScene } from "./use-closed-scene";
import { useNewBook } from "./use-new-book";
import { useWarmUp } from "./use-movement";
import { useScene } from "./use-scene";

/** The contact section of the main application, where a problem is reported. */
const CONTACT = "https://piloo.site/#contacts";

/** Theme mode and the way to us: a quiet row, on a phone all behind one button. */
function QuietRow() {
  return (
    <div className="quiet-row">
      <button type="button" className="quiet-more" popoverTarget="more" aria-label="More" data-keep-clear>
        <Ellipsis size={20} strokeWidth={1.75} aria-hidden="true" />
      </button>
      <div id="more" popover="auto" className="quiet-menu" data-keep-clear>
        <a href={CONTACT} className="quiet-link">
          Report a problem
        </a>
        <ThemeModeControl />
        <SkyHoldControl inMenu />
      </div>
    </div>
  );
}

const calm = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

/** The closed book's measure, for the styles: the book and the sky are both placed by it. */
const MEASURE = {
  "--cover-ratio": CLOSED_BOOK.width / CLOSED_BOOK.height,
  "--height-share": CLOSED_BOOK.heightShare,
  "--width-share": CLOSED_BOOK.widthShare,
} as CSSProperties;

/** The pages of a book that has none yet: what is made ready from it serves any book. */
function blankBook() {
  let next = 0;
  return newBook({ title: "", now: 0, makeId: () => `blank${next++}` });
}

/** The open book is asked for while the figure is still being joined, so that it is there. */
const fetchAhead = () => void import("./book-view").catch(() => {});

export function Stage({ nonce }: { nonce?: string }) {
  const [visitor] = useState(() => createVisitorBook({ storage: createIndexedStorage(), locks: createLocks() }));
  const keptTitle = useSyncExternalStore(visitor.subscribe, () => visitor.book()?.title ?? "", () => "");
  const damaged = useSyncExternalStore(visitor.subscribe, visitor.damaged, () => false);
  const { at, opened, stalled, unstall, openBook, open, close, ready, gone } = useBookPath(visitor);
  const keptFigure = useSyncExternalStore(visitor.subscribe, () => visitor.book()?.constellation, () => undefined);
  /** The filled pages of the most filled the book ever was; null until it is known. */
  const keptMost = useSyncExternalStore(
    visitor.subscribe,
    () => visitor.book()?.mostFilledPages ?? (visitor.answered() ? 0 : null),
    () => null,
  );
  /** There is a book to show, or it is known that there is none. */
  const known = useSyncExternalStore(visitor.subscribe, () => visitor.answered() || visitor.book() !== null, () => false);
  /** The pages of the book that hold something, as a new book's question names them. */
  const written = useSyncExternalStore(
    visitor.subscribe,
    () => {
      const book = visitor.book();
      return book ? filledPages(book) : 0;
    },
    () => 0,
  );
  const [joining, setJoining] = useState<Joining>(UNJOINED);
  const cover = useRef<ClosedBookHandle>(null);
  const openFigure = useRef<HTMLButtonElement>(null);
  /** A figure could not be kept: the keyboard goes back to the button that ends it. */
  const [lost, setLost] = useState(0);
  const wasOpen = useRef(false);
  const stage = useRef<HTMLElement>(null);
  const flight = useRef<HTMLDivElement>(null);
  // One scene for the closed book and the open one: made when the page is idle, or at the
  // first star, so that it is there when the figure is finished.
  const [wanted, setWanted] = useState(false);
  const { scene, graphics } = useScene(joining.joined.length > 0 || at !== "closed" || wanted);
  const renewal = useNewBook({ visitor, scene, cover, stage, flight });
  // While a new book takes the old one's place, the closed book shows the old one.
  const { title, constellation, filled } = renewal.held ?? { title: keptTitle, constellation: keptFigure, filled: keptMost };
  /** Whether the cover has its figure; null until the book has been read. */
  const gold = constellation ? true : known ? false : null;
  /** Whether the cover's movement leads between the two books, or a cross-fade does. */
  const moves = scene !== null && !calm();
  const { gilded: intoLeather, take: dress } = useClosedScene(scene, cover, {
    here: at === "closed" || (at === "closing" && !moves),
    figured: gold === true,
    title,
    figure: constellation,
  });
  /** Painted pages, for the movement made ready ahead and for the open book alike. */
  const [pictures] = useState(() => lazyPictures(16));
  useWarmUp(scene, at === "closed", { cover, book: () => visitor.book() ?? blankBook(), pictures });
  /** The gilding runs in the leather of the 3D book, where there is, or may yet be, one. */
  const inScene = useCallback(() => graphics !== "none" && !calm(), [graphics]);
  const skyHost = useRef<HTMLDivElement>(null);
  const alive = useRef<Sky | null>(null);
  /** How many stars the sky was last told of, and whether the book was open since. */
  const burning = useRef<number | null>(null);
  const wentIn = useRef(false);

  // The book is read once the page is here, and again whenever it comes back into view, another
  // tab having had its say; what is not written yet goes out as the page is hidden.
  useEffect(() => {
    void visitor.read();
    const turned = () => void (document.visibilityState === "hidden" ? visitor.flush() : visitor.read());
    const leaving = () => visitor.flush();
    document.addEventListener("visibilitychange", turned);
    window.addEventListener("pagehide", leaving);
    return () => {
      document.removeEventListener("visibilitychange", turned);
      window.removeEventListener("pagehide", leaving);
    };
  }, [visitor]);

  useEffect(() => {
    const made = createSky(skyHost.current!);
    alive.current = made;
    return () => {
      made.dispose();
      alive.current = null;
    };
  }, []);

  // The sky does not follow a pointer while a figure is being joined, nor behind the open book.
  const held = at !== "closed" || (gold !== true && joining.joined.length > 0);
  useEffect(() => alive.current?.hold(held), [held]);

  // Behind the open book it is dim and slow. A movement says how on its own clock; without
  // one, the sky eases there by itself.
  useEffect(() => {
    if (at === "open") alive.current?.dim(1);
    else if (at === "closed" || (at === "closing" && !moves)) alive.current?.dim(0);
  }, [at, moves]);

  // A star for each filled page, the new ones lit as the book is closed on them (PRD FR-41).
  useEffect(() => {
    if (at === "open") wentIn.current = true;
    if (at !== "closed" || filled === null) return;
    const before = burning.current ?? readStars();
    if (wentIn.current && before !== null && filled > before) alive.current?.light(before, filled);
    else alive.current?.show(filled);
    wentIn.current = false;
    burning.current = filled;
    rememberStars(filled);
  }, [at, filled]);

  // The book's figure on the cover, and beside the book for the next first paint.
  useEffect(() => {
    if (gold === null) return;
    cover.current?.show(constellation ?? null);
    rememberFigure(constellation ?? null);
  }, [gold, constellation]);

  // The light that ran along the figure stops once the open book is there, or is left.
  useEffect(() => {
    if (at === "open" || at === "closed") cover.current?.settle();
  }, [at]);

  useEffect(() => {
    if (lost) openFigure.current?.focus({ preventScroll: true });
  }, [lost]);

  const onStar = useCallback((next: Joining) => {
    setJoining(next);
    if (next.joined.length) fetchAhead();
  }, []);

  const onFinish = useCallback(
    (made: Constellation, gilded: Promise<void>, byScene: boolean) => {
      if (!byScene) intoLeather(gilded);
      void open({
        constellation: made,
        gilded,
        byScene,
        lost: () => {
          cover.current?.unfinish();
          setLost((times) => times + 1);
        },
      });
    },
    [open, intoLeather],
  );

  // A new book: the keyboard is on its stars. After the cover has been given it, above.
  useEffect(() => {
    if (renewal.started) cover.current?.focusStar();
  }, [renewal.started]);

  // Back at the closed book, the keyboard is on it.
  useEffect(() => {
    if (at === "closing") wasOpen.current = true;
    if (at !== "closed" || !wasOpen.current) return;
    wasOpen.current = false;
    cover.current?.focus();
  }, [at]);

  return (
    <>
      {/* Beside both books, and ahead of them: whoever wants the sky to stand finds it first.
          The stars' script, further down, must find it laid out to keep clear of it. */}
      <SkyHoldControl />
      <main
        ref={stage}
        className="closed-stage"
        style={MEASURE}
        data-at={at}
        data-renewing={renewal.renewing || undefined}
        data-renewed={renewal.started > 0 || undefined}
        inert={at === "open" || at === "closing" || renewal.renewing}
        onKeyDown={(event) => {
          // In the title field Backspace takes a letter away, not a star.
          if (event.key === "Backspace" && !(event.target instanceof HTMLInputElement)) cover.current?.take();
        }}
      >
        <div ref={skyHost} className="sky" aria-hidden="true">
          <SkyPlate />
        </div>
        <h1 className="sky-name" data-keep-clear>
          <span className="sky-mark" aria-hidden="true">
            <span className="sky-logo" />
            <span className="sky-logo" />
          </span>
          <svg
            className="sky-word"
            viewBox={WORDMARK.viewBox}
            style={{ width: `${WORDMARK.width}em`, height: `${WORDMARK.height}em` }}
            aria-hidden="true"
            focusable="false"
          >
            <path d={WORDMARK.d} />
          </svg>
          <span className="sr-only">Asterism</span>
        </h1>
        <QuietRow />
        <ClosedBook
          ref={cover}
          title={title}
          gold={gold}
          busy={at === "opening"}
          nonce={nonce}
          onOpen={() => void open()}
          onStar={onStar}
          onFinish={onFinish}
          inScene={inScene}
        />
        {filled ? <p className="sr-only">{filled === 1 ? "1 filled page." : `${filled} filled pages.`}</p> : null}
        <JoiningControls
          joining={joining}
          hidden={gold === true}
          openRef={openFigure}
          onOpen={() => cover.current?.finish()}
          onTake={() => cover.current?.take()}
          onDraw={() => cover.current?.draw()}
        />
        {/* The title is written once the cover has gold, and a new book can be started from then
            on; the styles hide both until it shows. */}
        {gold !== false && (
          <div className="book-words">
            <TitleField
              title={title}
              disabled={damaged}
              onRename={(next) => void visitor.rename(next)}
              onDone={() => void visitor.settle()}
            />
            {!damaged && (
              <button
                type="button"
                className="quiet-link new-book-open"
                data-keep-clear
                onClick={() => {
                  setWanted(true);
                  renewal.ask();
                }}
              >
                Start a new book
              </button>
            )}
          </div>
        )}
        {/* The stars of the last visit, placed round what is laid out above. */}
        <script nonce={nonce} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: starsScript() }} />
      </main>
      {opened && (
        <opened.View
          scene={scene}
          graphics={graphics}
          ref={openBook}
          session={opened.session}
          live={at === "open"}
          closed={{ cover, stage, sky: alive, gilding: opened.gilding, dress }}
          pictures={pictures}
          onReady={ready}
          onClose={close}
          onGone={gone}
        />
      )}
      <Notices visitor={visitor} stalled={stalled} onDismissStalled={unstall} />
      <div ref={flight} className="new-book-flight" aria-hidden="true" />
      <p className="sr-only" aria-live="polite">
        {renewal.said}
      </p>
      {renewal.asking && (
        <NewBookDialog
          title={title}
          filled={written}
          busy={renewal.busy}
          onStart={() => void renewal.start({ title, constellation, filled })}
          onKeep={renewal.keep}
        />
      )}
    </>
  );
}
