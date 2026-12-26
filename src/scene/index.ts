/**
 * The scene's one way in (docs/ARCHITECTURE.md, Components). What draws is fetched only when it
 * is asked for, so that nothing of Three.js is in the first load.
 */
import type { Scene } from "./engine";

export { toward } from "./motion";
export type { Leaving, Lifted, Moment, Movement, MovementView, Renewal, Rising, Scene, SheetSpec, Sides, Told, TurnHandle, View, Way } from "./engine";

/** The book's one scene, closed and open. `onLost` is told when the graphics are taken away. */
export async function createScene(onLost: () => void): Promise<Scene> {
  const engine = await import("./engine");
  // The engine's own start stands apart from the building, so that the page answers between.
  await new Promise((resolve) => setTimeout(resolve));
  return engine.createScene(onLost);
}
