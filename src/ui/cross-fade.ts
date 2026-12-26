/**
 * The one picture giving way to the other in 150 ms (DESIGN.md, Motion: Reduced motion), as the
 * change of theme does it (theme-mode.ts, sky.css); at once where the browser cannot.
 */
import { flushSync } from "react-dom";

export function crossFade(change: () => void) {
  if (!document.startViewTransition) return change();
  const root = document.documentElement;
  root.dataset.turning = "calm";
  const transition = document.startViewTransition(() => flushSync(change));
  void transition.finished.finally(() => delete root.dataset.turning);
}
