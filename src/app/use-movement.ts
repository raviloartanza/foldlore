"use client";

/**
 * The opening and the closing as the page lives them (DESIGN.md, Effects: Cover open;
 * docs/ARCHITECTURE.md, "Motion"): what they are played with is made ready, the scene is asked
 * to play, and the interface of both books gives way with it. Cut short by a press, it runs
 * on to its end quickly; it ends where the full movement would in every case.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { flushSync } from "react-dom";
import type { Constellation } from "@/book/constellation";
import { openBookLayout, type Layout } from "@/book/open-book";
import type { Book } from "@/book/types";
import type { ClosedBookHandle } from "@/cover/closed-book";
import type { Pictures } from "@/page/pictures";
import type { Movement, MovementView, Scene, Told, Way } from "@/scene";
import type { Sky } from "@/sky/sky";

/** The closed book, as a movement needs it. */
export type ClosedSide = {
  cover: RefObject<ClosedBookHandle | null>;
  /** The closed book's stage: its interface leaves and returns with the movement. */
  stage: RefObject<HTMLElement | null>;
  /** The sky round both books: it dims and slows on the movement's clock. */
  sky: RefObject<Sky | null>;
  /** The figure the opening is to gild, or none where the book has its gold already. */
  gilding: Constellation | null;
  /** Has the closed book in the scene hold its gold, and the drawing make way. */
  dress: () => void;
};

/** The keys that hurry a movement to its end; a click or a tap does too. */
const HURRIES = new Set(["Enter", " ", "Escape"]);

const calm = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

/** What a movement is painted with, fetched when it is first needed, and not with the page. */
const painting = () => import("./movement-view");

/** The click that goes with a press which hurried a movement reaches nothing. */
function swallowClick() {
  const swallow = (event: Event) => {
    event.stopPropagation();
    event.preventDefault();
  };
  window.addEventListener("click", swallow, true);
  // Once the press is over, its click has been: whatever comes after is the visitor's.
  const over = () => void setTimeout(() => window.removeEventListener("click", swallow, true));
  for (const type of ["pointerup", "pointercancel"]) window.addEventListener(type, over, { capture: true, once: true });
}

export function useMovement({
  scene,
  closed,
  live,
  layout,
  book,
  first,
  pictures,
  root,
  open,
  ended,
}: {
  scene: Scene | null;
  /** None where there is no closed book to move from. */
  closed: ClosedSide | undefined;
  /** Whether the open book is the view. */
  live: boolean;
  layout: Layout | null;
  book: Book;
  /** The page it lies open at. */
  first: RefObject<number>;
  pictures: Pictures;
  root: RefObject<HTMLDivElement | null>;
  /** Puts the scene into the open book. */
  open: () => void;
  /** The movement is over, at this book. */
  ended: (way: Way) => void;
}) {
  /** A movement that could not be made ready: the views give way by a cross-fade instead. */
  const [failed, setFailed] = useState(false);
  const moves = scene !== null && closed !== undefined && !failed && !calm();

  const [wasLive, setWasLive] = useState(false);
  if (live && !wasLive) setWasLive(true);
  /** The movement that is due, if any: toward the open book until it has once been the view. */
  const due: Way | null = !moves || live ? null : wasLive ? "close" : "open";

  /** It is being played. */
  const [playing, setPlaying] = useState(false);
  const movement = useRef<{ made: Movement; way: Way } | null>(null);
  /** The due movement is not to be made any more, or has been. */
  const spent = useRef(false);
  /** Asked to be over before it could begin: how, once it does. */
  const asked = useRef<"hurry" | "finish" | null>(null);

  const latest = useRef({ closed, book, open, ended });
  useLayoutEffect(() => {
    latest.current = { closed, book, open, ended };
  });

  /** Both books' own interface is its own again. */
  const unmark = useCallback(() => {
    movement.current = null;
    latest.current.closed?.stage.current?.removeAttribute("data-moving");
  }, []);

  useEffect(() => {
    if (due === null) {
      spent.current = false;
      asked.current = null;
      return;
    }
    if (!layout || spent.current || movement.current) return;
    let gone = false;

    const begin = (view: MovementView) => {
      // Turned back before anything had moved.
      if (spent.current) return;
      const { closed } = latest.current;
      const stage = closed!.stage.current!;
      const element = root.current!;
      const told: Told = {
        moment({ arrive, leave, dim }) {
          element.style.setProperty("--arrive", String(arrive));
          stage.style.setProperty("--leave", String(leave));
          closed!.sky.current?.dim(dim);
        },
        done(way) {
          flushSync(() => {
            setPlaying(false);
            unmark();
            latest.current.ended(way);
          });
        },
      };
      spent.current = true;
      // All in one task: what the eye gets next is the movement's first frame.
      flushSync(() => setPlaying(true));
      stage.setAttribute("data-moving", "");
      closed!.dress();
      if (due === "open") latest.current.open();
      const made = due === "open" ? scene!.opening(view, told) : scene!.closing(view, told);
      movement.current = { made, way: due };
      if (asked.current) made[asked.current]();
    };

    void (async () => {
      try {
        const { closed, book } = latest.current;
        const figure = due === "open" ? closed!.gilding : null;
        const cover = closed!.cover.current!;
        const { movementView } = await painting();
        const view = await movementView(pictures, { book, layout, first: first.current, cover, figure });
        await scene!.ready(view);
        if (!gone) begin(view);
      } catch {
        if (!gone) setFailed(true);
      }
    })();
    return () => {
      gone = true;
    };
  }, [due, layout, scene, pictures, first, root, unmark]);

  // The scene is lost, or the view goes: nothing of a movement is left behind.
  useEffect(
    () => () => {
      const was = movement.current;
      if (!was) return;
      unmark();
      setPlaying(false);
      // The open book is told it is there by being able to draw; the closed one only by this.
      if (was.way === "close") queueMicrotask(() => latest.current.ended("close"));
    },
    [scene, unmark],
  );

  /** "hurry": the rest of it runs by quickly. "finish": it is at its end at once. */
  const cut = useCallback((how: "hurry" | "finish") => {
    if (movement.current) movement.current.made[how]();
    else if (asked.current !== "finish") asked.current = how;
  }, []);

  const waiting = due !== null || playing;
  useEffect(() => {
    if (!waiting) return;
    const press = (event: PointerEvent) => {
      event.stopPropagation();
      event.preventDefault();
      swallowClick();
      cut("hurry");
    };
    const key = (event: KeyboardEvent) => {
      if (!HURRIES.has(event.key) || event.repeat) return;
      event.stopPropagation();
      event.preventDefault();
      cut("hurry");
    };
    // It was laid out for the window as it was.
    const resized = () => cut("finish");
    window.addEventListener("pointerdown", press, true);
    window.addEventListener("keydown", key, true);
    window.addEventListener("resize", resized);
    return () => {
      window.removeEventListener("pointerdown", press, true);
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("resize", resized);
    };
  }, [waiting, cut]);

  /** Whether there is a movement to turn back: one under way, or a closing about to be. */
  const underway = useCallback(() => movement.current !== null || (due === "close" && !spent.current), [due]);

  const turn = useCallback(
    (way: Way) => {
      const now = movement.current;
      if (now) {
        now.way = way;
        now.made.turn(way);
      } else if (due === "close" && way === "open") {
        // Nothing has moved yet: the open book is still as it was.
        spent.current = true;
        latest.current.ended("open");
      }
    },
    [due],
  );

  return { moves, playing, due, underway, turn };
}

/** What the visitor does first: from then on the next opening may be made ready. */
const TOUCHES = ["pointermove", "pointerdown", "keydown"] as const;

/**
 * While the book waits closed and the visitor is there, the pages its cover will show and lift
 * are painted, and the scene gets everything built and sent, so that one click opens it at
 * once. Not before the visitor does anything: the first load owes that nothing.
 */
export function useWarmUp(
  scene: Scene | null,
  waiting: boolean,
  { cover, book, pictures }: { cover: RefObject<ClosedBookHandle | null>; book: () => Book; pictures: Pictures },
) {
  const latest = useRef({ book });
  useLayoutEffect(() => {
    latest.current = { book };
  });

  useEffect(() => {
    if (!scene || !waiting || calm()) return;
    let gone = false;
    let idle = 0;
    const warm = () => {
      stop();
      const run = async () => {
        if (gone) return;
        const book = latest.current.book();
        const viewport = {
          width: document.documentElement.clientWidth,
          height: window.innerHeight,
          dpr: window.devicePixelRatio || 1,
        };
        const layout = openBookLayout(viewport);
        const { movementView } = await painting();
        const view = await movementView(pictures, { book, layout, first: book.lastPage, cover: cover.current!, figure: null });
        if (!gone) await scene.ready(view);
      };
      // Readiness is a gain only: what fails here is tried again as the book is opened.
      const start = () => void run().catch(() => {});
      idle = window.requestIdleCallback?.(start) ?? window.setTimeout(start, 200);
    };
    const stop = () => TOUCHES.forEach((type) => window.removeEventListener(type, warm, true));
    TOUCHES.forEach((type) => window.addEventListener(type, warm, true));
    return () => {
      gone = true;
      stop();
      if (window.cancelIdleCallback) window.cancelIdleCallback(idle);
      else window.clearTimeout(idle);
    };
  }, [scene, waiting, cover, pictures]);
}
