"use client";

/**
 * Starting a new book (PRD FR-09; docs/ARCHITECTURE.md, Data Model): asked first, then stored
 * in one go, and only then seen. The gold rises from the closed book where the scene can draw
 * it; where it cannot, or motion is to be spared, the one book gives way to the other by a
 * cross-fade. Until then the closed book shows what it showed.
 */
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { flushSync } from "react-dom";
import type { Constellation } from "@/book/constellation";
import type { ClosedBookHandle } from "@/cover/closed-book";
import { rememberFigure } from "@/cover/first-paint";
import type { Renewal, Scene } from "@/scene";
import { rememberStars } from "@/sky/page-stars";
import type { VisitorBook } from "@/store/visitor-book";
import { crossFade } from "@/ui/cross-fade";

/** What the closed book shows of a book. */
export type Shown = { title: string; constellation: Constellation | undefined; filled: number | null };

const calm = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

/** What a movement tells the page of each moment, for what stands round the book. */
const TOLD = ["--gone", "--stars-out"] as const;

export function useNewBook({
  visitor,
  scene,
  cover,
  stage,
  flight,
}: {
  visitor: VisitorBook;
  scene: Scene | null;
  cover: RefObject<ClosedBookHandle | null>;
  /** The closed book's stage: what stands round the book gives way with the movement. */
  stage: RefObject<HTMLElement | null>;
  /** Over the whole window: the scene draws there while the gold rises. */
  flight: RefObject<HTMLDivElement | null>;
}) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  /** What the closed book still shows while the new one takes its place. */
  const [held, setHeld] = useState<Shown | null>(null);
  const [renewing, setRenewing] = useState(false);
  /** How many new books were started on this page: the keyboard goes to the stars after each. */
  const [started, setStarted] = useState(0);
  const [said, setSaid] = useState("");
  const movement = useRef<Renewal | null>(null);
  const starting = useRef(false);

  /** The new book is what is seen, and is said to be. */
  const settle = useCallback(() => {
    movement.current = null;
    for (const name of TOLD) stage.current?.style.removeProperty(name);
    setHeld(null);
    setAsking(false);
    setRenewing(false);
    setStarted((times) => times + 1);
    setSaid("A new book. Join the stars to open it.");
  }, [stage]);

  // What the movement draws is built while the question is read.
  useEffect(() => {
    if (asking) void scene?.readyRenewal().catch(() => {});
  }, [asking, scene]);

  // It was laid out for the window as it was.
  useEffect(() => {
    if (!renewing) return;
    const resized = () => movement.current?.finish();
    window.addEventListener("resize", resized);
    return () => window.removeEventListener("resize", resized);
  }, [renewing]);

  // The scene is lost while it plays: the new book is there all the same.
  useEffect(
    () => () => {
      if (movement.current) settle();
    },
    [scene, settle],
  );

  const ask = useCallback(() => {
    setSaid("");
    setBusy(false);
    setAsking(true);
    // What the question names is what is kept now.
    void visitor.read();
  }, [visitor]);

  const keep = useCallback(() => {
    if (!starting.current) setAsking(false);
  }, []);

  /** `shown` is what the closed book shows as this is asked. */
  const start = async (shown: Shown) => {
    if (starting.current) return;
    starting.current = true;
    setBusy(true);
    try {
      // What leaves the cover is drawn while the cover still holds it.
      let sheet: HTMLCanvasElement | null = null;
      if (scene && !calm()) {
        await cover.current!.lettering(shown.title);
        sheet = cover.current!.leaving(shown.title);
      }
      setHeld(shown);
      // Stored before anything moves; where that fails, nothing moves.
      if (!(await visitor.replace())) {
        setHeld(null);
        setAsking(false);
        return;
      }
      // Told to the next first paint at once: a reload from here on shows the new book.
      rememberFigure(null);
      rememberStars(0);
      flushSync(() => {
        setAsking(false);
        setRenewing(true);
      });
      movement.current =
        scene && sheet
          ? scene.renewal(
              { host: flight.current!, frame: cover.current!.frame(), sheet },
              {
                moment({ gone, stars }) {
                  stage.current!.style.setProperty("--gone", String(gone));
                  stage.current!.style.setProperty("--stars-out", String(stars));
                },
                done: () => flushSync(settle),
              },
            )
          : null;
      if (!movement.current) crossFade(settle);
    } finally {
      starting.current = false;
    }
  };

  return { asking, busy, held, renewing, started, said, ask, keep, start };
}
