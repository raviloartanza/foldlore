"use client";

/**
 * The open book: the 3D binding behind, the flat pages over it, and the ways of turning,
 * wired together. It covers the window. The cover's movement leads to it and back; without one,
 * under less motion or without graphics, it gives way by a cross-fade. Until it is shown, and as
 * it goes, it is out of reach.
 */
import ArrowLeft from "lucide-react/icons/arrow-left";
import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type Ref } from "react";
import { flushSync } from "react-dom";
import { openBookLayout, viewOf, type Viewport } from "@/book/open-book";
import { createPictures, type Pictures } from "@/page/pictures";
import { cleanTitle } from "@/book/title";
import { FlatPage } from "@/page/flat-page";
import { useEditing } from "@/page/use-editing";
import type { Session } from "@/store/visitor-book";
import { ArrangeControls } from "@/ui/arrange-controls";
import { Button } from "@/ui/button";
import { FlatBookFrame } from "@/ui/flat-book-frame";
import { SaveStatus } from "@/ui/save-status";
import { TitleField } from "@/ui/title-field";
import { TurnControls } from "@/ui/turn-controls";
import type { Scene, Way } from "@/scene";
import { useMovement, type ClosedSide } from "./use-movement";
import type { Graphics } from "./use-scene";
import { useTurnInput } from "./use-turn-input";
import { useTurning } from "./use-turning";

export type BookHandle = {
  /** Puts what is being written into the book, lands any turn, and tells where it lies open. */
  settle(): void;
  /** Whether a movement of the cover is under way, so that it can be turned back. */
  underway(): boolean;
  /** The movement under way goes toward the open book, or back to the closed one. */
  turn(way: Way): void;
};

export function BookView({
  scene,
  graphics,
  session,
  live,
  closed,
  pictures,
  onReady,
  onClose,
  onGone,
  ref,
}: {
  /** The one scene, closed book and open, once it is there; and what it draws with. */
  scene: Scene | null;
  graphics: Graphics;
  /** The book, taken to be changed. */
  session: Session;
  /** Whether it is the view: shown, and within reach. */
  live: boolean;
  /** The closed book it opens from, where there is one to move from. */
  closed?: ClosedSide;
  /** Where painted pages are kept, if others paint them too. */
  pictures?: Pictures;
  /** There is something to show. */
  onReady: () => void;
  /** The visitor asks for it to be closed. */
  onClose: () => void;
  /** It has gone, by the movement or by the cross-fade. */
  onGone?: () => void;
  ref?: Ref<BookHandle>;
}) {
  const { store, saver } = session;
  const book = useSyncExternalStore(store.subscribe, store.book, store.book)!;
  const saved = useSyncExternalStore(saver.subscribe, saver.state, saver.state);
  const [start] = useState(book.lastPage);
  const editing = useEditing(store);
  const root = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const [viewport, setViewport] = useState<Viewport | null>(null);
  const layout = useMemo(() => viewport && openBookLayout(viewport), [viewport]);
  const [painted] = useState(() => pictures ?? createPictures(16));

  /** The scene whose canvas is here. */
  const here = useRef<Scene | null>(null);
  const bring = useCallback(() => {
    here.current = scene;
    scene?.open(host.current!);
  }, [scene]);
  const first = useRef(start);
  const shown = useRef<() => void>(() => {});
  const ended = useCallback(
    (way: Way) => {
      if (way === "close") return onGone?.();
      shown.current();
      onReady();
    },
    [onReady, onGone],
  );
  const movement = useMovement({ scene, closed, live, layout, book, first, pictures: painted, root, open: bring, ended });
  const { moves, playing, due, underway, turn: turnBack } = movement;
  // The scene's canvas comes over from the closed book: before anything asks it to show. A
  // movement brings it itself, in the frame it begins with.
  useLayoutEffect(() => {
    if (!moves && here.current !== scene) bring();
  }, [scene, moves, bring]);

  const turns = useTurning({
    scene,
    book,
    layout,
    finishWriting: () => editing.finish(),
    start,
    pictures: painted,
    held: due !== null,
  });
  // The sky gives way while the book moves: an opening, a closing, a sheet in the air.
  const bookMoves = playing || turns.turning !== null;
  const sky = closed?.sky;
  useEffect(() => {
    if (!bookMoves) return;
    const behind = sky?.current;
    behind?.busy(true);
    return () => behind?.busy(false);
  }, [bookMoves, sky]);
  useLayoutEffect(() => {
    first.current = turns.first;
    shown.current = turns.shown;
  });
  // A book that is not shown is not turned.
  const { begin: turn } = turns;
  const begin = useCallback<typeof turn>((...move) => live && turn(...move), [live, turn]);
  const input = useTurnInput({ ...turns, begin, layout, turning: turns.turning !== null });

  // Where a movement leads here, it says when it has arrived.
  const ready = layout !== null && !moves && (graphics === "none" || turns.drawn);
  useEffect(() => {
    if (ready) onReady();
  }, [ready, onReady]);

  // What is being typed is saved as the book would have it; the book itself changes once.
  const { pending, selection } = editing;
  useEffect(() => session.sketch(pending()), [session, pending, selection, book]);
  // And the page it lies open at, which is where it opens next.
  useEffect(() => {
    if (layout) session.see(turns.first);
  }, [session, layout, turns.first]);

  const current = useRef({ editing, turns });
  useLayoutEffect(() => {
    current.current = { editing, turns };
  });

  useLayoutEffect(() => {
    const measure = () => {
      const element = root.current!;
      const next = {
        width: element.clientWidth,
        height: element.clientHeight,
        dpr: window.devicePixelRatio || 1,
      };
      setViewport((was) => {
        if (was && was.width === next.width && was.dpr === next.dpr) {
          // A keyboard that shrinks the window must not shrink the page being written.
          const writing = current.current.editing.current()?.draft;
          if (was.height === next.height || (writing && next.height < was.height)) return was;
        }
        return next;
      });
    };
    const resize = () => {
      current.current.turns.finish();
      measure();
    };
    measure();
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);

  useImperativeHandle(
    ref,
    () => ({
      settle() {
        flushSync(() => current.current.editing.finish());
        session.see(current.current.turns.rest());
      },
      underway,
      turn: turnBack,
    }),
    [session, underway, turnBack],
  );

  useEffect(() => {
    if (live) root.current!.focus({ preventScroll: true });
  }, [live]);

  // Once it has been the view and is no more, it is gone when no fade is left to run. Not told
  // by the fade's own end: one closed before it was ever painted has none, and sends no event.
  const wasLive = useRef(false);
  useEffect(() => {
    if (live) wasLive.current = true;
    // A closing movement says itself when the book has gone.
    if (live || !wasLive.current || moves) return;
    let going = true;
    const fades = root.current!.getAnimations?.() ?? [];
    void Promise.allSettled(fades.map((fade) => fade.finished)).then(() => going && onGone?.());
    return () => {
      going = false;
    };
  }, [live, moves, onGone]);

  // Pages that are turned away take the focus with them: it stays in the book, so that the
  // keyboard goes on from there.
  useEffect(() => {
    if (!live) return;
    const focused = document.activeElement;
    if (focused === document.body || focused?.closest("[inert]")) root.current?.focus({ preventScroll: true });
  }, [turns.first, turns.turning, live]);

  const count = book.pages.length;
  // A box that is selected and not being written gets the buttons that arrange it.
  const chosen = editing.selection && !editing.selection.draft ? editing.selection : null;
  const views = [turns.first, ...(turns.leaving === null ? [] : [turns.leaving])];

  return (
    <div
      ref={root}
      role="region"
      aria-label="Open book"
      tabIndex={-1}
      data-graphics={graphics}
      data-turning={turns.turning !== null}
      data-live={live}
      data-moving={playing}
      // Still on view while the closing is made ready.
      data-held={due === "close" && !playing}
      inert={!live}
      className="open-book fixed inset-0 touch-pinch-zoom overflow-hidden outline-none select-none"
      {...input}
    >
      <div ref={host} data-scene-host aria-hidden="true" className="absolute inset-0" />
      {/* Over the open book: the way back, its title, and whether it is saved. */}
      <div data-chrome className="book-top">
        <Button aria-label="Close the book" className="size-11" onClick={onClose}>
          <ArrowLeft size={20} strokeWidth={1.75} aria-hidden="true" />
        </Button>
        <TitleField
          title={book.title}
          onRename={(title) => store.apply({ type: "set-title", title: cleanTitle(title) })}
          onDone={() => {}}
        />
        <SaveStatus state={saved} />
      </div>
      {layout && !turns.drawn && !playing && <FlatBookFrame layout={layout} />}
      {layout && (
        <div className={turns.turning === null && !playing ? undefined : "invisible"}>
          {views.flatMap((first, age) => {
            const view = viewOf(first, layout.shown, count);
            const pages = [
              { index: view.left, rect: layout.left, spine: "right" as const },
              { index: view.right, rect: layout.right, spine: "left" as const },
            ];
            return pages.map(
              ({ index, rect, spine }) =>
                index !== null &&
                rect && (
                  <div
                    key={book.pages[index].id}
                    className={age ? "fading pointer-events-none" : undefined}
                    inert={age > 0}
                  >
                    <FlatPage
                      page={book.pages[index]}
                      number={index + 1}
                      rect={rect}
                      pixels={layout.page}
                      spine={spine}
                      editing={editing}
                    />
                  </div>
                ),
            );
          })}
        </div>
      )}
      {layout && chosen && (
        <ArrangeControls onStep={(step) => editing.arrange(chosen.pageId, chosen.itemId, step)} />
      )}
      {layout && !chosen && (
        <TurnControls
          first={turns.first + 1}
          last={Math.min(count, turns.first + layout.shown)}
          count={count}
          shown={layout.shown}
          onTurn={(direction) => void turns.begin(direction, "bottom", "play")}
        />
      )}
    </div>
  );
}
