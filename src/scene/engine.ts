/**
 * The one engine (docs/ARCHITECTURE.md, "Sky, cover, scene"): one canvas and one renderer for
 * the closed book and the open one, the canvas standing wherever the book that is shown stands,
 * with a copy of the last frame left where it stood. A frame is drawn only when something moves.
 */
import { breathe, closedStage } from "./closed";
import { createCanvas, stagingReadout } from "./canvas";
import { token } from "./css";
import { durationOf, easeOf } from "./ease";
import type { Tiles } from "./grain.worker";
import { createRenderer, smoothFor } from "./graphics";
import type { Mesh, Object3D } from "three/webgpu";
import { skinOf } from "./leather";
import type { Toward } from "./motion";
import { createMovement, type MovementView } from "./movement";
import { openBook, type SheetSpec, type TurnHandle, type View } from "./open";
import { createRun, openingScore, type Moment, type Way } from "./opening";
import { budgetFor, ratioAt, stepFor } from "./quality";

export type { SheetSpec, Sides, TurnHandle, View } from "./open";
export type { Lifted, MovementView } from "./movement";
export type { Moment, Way } from "./opening";

/** A movement of the book under way. */
export type Movement = {
  /** The rest of it runs by quickly, and ends as the whole movement would have. */
  hurry(): void;
  /** Ends it at once, in the same state. */
  finish(): void;
  /** Goes the other way from where it stands. */
  turn(way: Way): void;
};

/** Told each moment as it is drawn, and at the end which way it went. */
export type Told = { moment(moment: Moment): void; done(way: Way): void };

export type Scene = {
  readonly backend: "webgpu" | "webgl2";
  /** The closed book stands in `frame`, which it fills. Resolves once it has drawn it there. */
  stand(frame: HTMLElement): Promise<void>;
  /** Another sheet of gold for the closed book (src/cover/gold.ts), drawn at once. */
  dress(gold: HTMLCanvasElement): void;
  /** The pointer is here, as the book sees it, while the book holds still: the light goes to it. */
  light(x: number, y: number): void;
  /** The pointer is here: the book turns a little toward it. */
  tilt(x: number, y: number): void;
  /** The one slow sway of arriving by touch. */
  sway(): void;
  /** From now on the open book is drawn, in `host`. */
  open(host: HTMLElement): void;
  /** Gets everything a movement of this view shows built and sent, ahead of it. */
  ready(view: MovementView): Promise<void>;
  /**
   * The shut book in the open book's host opens: the whole movement from the first star where
   * the figure is still to be gilded, from the clasp where it is not. The first frame is drawn
   * at once, where the shut book stood.
   */
  opening(view: MovementView, told: Told): Movement;
  /** The open book shuts, and stands closed in `view.frame` again. */
  closing(view: MovementView, told: Told): Movement;
  /** Draws the open book at rest. */
  show(view: View): void;
  /** Hands pictures to the graphics card ahead of a turn. */
  prepare(pictures: HTMLCanvasElement[]): void;
  /**
   * Lays the sheet over the page it starts on, in its exact colours, and draws it at once.
   * `done` is told, in the frame that shows the result, whether the page was turned.
   */
  turn(spec: SheetSpec, done: (turned: boolean) => void): TurnHandle;
  /** The theme mode changed. */
  theme(): void;
  dispose(): void;
};

/** The grain of the leather is fine enough at this, on every device. */
const GRAIN = 512;

/** The leather's tiles, made beside the page. */
const tiles = () =>
  new Promise<Tiles>((resolve, reject) => {
    const worker = new Worker(new URL("./grain.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = ({ data }: MessageEvent<Tiles>) => {
      worker.terminate();
      resolve(data);
    };
    worker.onerror = (error) => {
      worker.terminate();
      reject(error);
    };
    worker.postMessage(GRAIN);
  });

export async function createScene(onLost: () => void): Promise<Scene> {
  const [{ renderer, canvas, backend, rest, unlisten }, made] = await Promise.all([createRenderer(onLost), tiles()]);
  renderer.setClearColor(0x000000, 0);
  await breathe();
  const skin = skinOf(made);
  await breathe();
  const closed = await closedStage(renderer, skin);

  let mode: "closed" | "open" | null = null;
  let opened: ReturnType<typeof openBook> | null = null;
  let frame: HTMLElement | null = null;
  let still: HTMLCanvasElement | null = null;
  let built: Promise<unknown> | null = null;
  let drawable = false;
  let gone = false;
  let request = 0;
  let last = 0;
  let step = 0;
  const times = new Float32Array(60);
  let timed = 0;
  let readout: HTMLElement | null = null;

  const report = (rate: number | null) => {
    if (readout) readout.textContent = `${rate ?? "–"} fps · step ${step} · ${backend}`;
  };

  /** Steps quality down, never up: what a device could not hold once it will not later. */
  const settle = (to: number) => {
    if (to <= step) return;
    step = to;
    opened?.settle(step);
    report(null);
  };
  const judge = (frames: Float32Array, count: number) => {
    if (count < 6) return;
    const judged = Math.min(count, frames.length);
    let total = 0;
    for (let i = 0; i < judged; i++) total += frames[i];
    const each = total / judged;
    settle(stepFor(step, each, budgetFor(window.innerWidth)));
    report(Math.round(1000 / each));
  };

  // ——— The movement from the one to the other ———

  let movement: ReturnType<typeof createMovement> | null = null;
  let playing: { run: ReturnType<typeof createRun>; view: MovementView; told: Told } | null = null;
  let score: ReturnType<typeof openingScore> | null = null;

  const scored = () => {
    const ms = (name: string) => durationOf(token(`--duration-${name}`));
    const curve = (name: string) => easeOf(token(`--ease-${name}`));
    score ??= openingScore(
      { gilding: ms("gilding"), clasp: ms("clasp"), cover: ms("cover"), handover: ms("handover"), closing: ms("closing") },
      { clasp: curve("clasp"), cover: curve("cover"), camera: curve("camera") },
    );
    return score;
  };

  const openStage = () => (opened ??= openBook(renderer, skin, { canvas, step: () => step, judge, rest }));
  const moves = () =>
    (movement ??= createMovement(closed, openStage().lend(), durationOf(token("--duration-gilding"))));

  const render = () => {
    const { run, told } = playing!;
    const moment = scored().at(run.time);
    movement!.pose(moment, run.time);
    opened!.draw();
    told.moment(moment);
  };

  /** The movement is over: the book it ends at stands where it belongs, and at rest. */
  const end = () => {
    const ended = playing;
    if (!ended) return;
    playing = null;
    stop();
    movement!.end();
    const { run, view, told } = ended;
    if (run.way === "open") {
      opened!.show(view);
      judge(times, timed);
      told.done("open");
    } else {
      void stand(view.frame).then(() => told.done("close"));
    }
  };

  const roll = (now: number) => {
    request = 0;
    if (!playing) return;
    const elapsed = last ? now - last : 0;
    if (elapsed) times[timed++ % times.length] = elapsed;
    last = now;
    // A slow device keeps the movement's length and loses frames, not the other way about.
    playing.run.step(elapsed || 16);
    if (playing.run.done) return end();
    render();
    request = requestAnimationFrame(roll);
  };

  const begin = (way: Way, view: MovementView, told: Told): Movement => {
    stop();
    mode = "open";
    const open = openStage();
    open.hold(view.layout);
    const moving = moves();
    moving.set(view);
    for (const texture of moving.textures()) renderer.initTexture(texture);
    const run = createRun(scored(), way, { gilded: !view.gilding });
    playing = { run, view, told };
    const own = playing;
    moving.start();
    last = 0;
    timed = 0;
    render();
    request = requestAnimationFrame(roll);
    return {
      hurry() {
        if (playing === own) run.hurry();
      },
      finish() {
        if (playing !== own) return;
        run.finish();
        render();
        end();
      },
      turn(next) {
        if (playing !== own) return;
        run.turn(next);
        if (run.done) {
          render();
          end();
        }
      },
    };
  };

  /**
   * Every program of the movement built, a mesh at a time, and then one frame of it drawn and at
   * once drawn over, so that shadows and pictures are ready too and nothing of it is seen.
   */
  const ready = async (view: MovementView) => {
    const open = openStage();
    const moving = moves();
    const { stage, camera, table, binding, turned } = open.lend();
    const busy = () => gone || playing !== null || mode !== "closed" || !drawable;
    if (busy()) return;
    moving.set(view);
    for (const texture of moving.textures()) renderer.initTexture(texture);
    await breathe();
    binding.shape((view.layout.gutter * view.layout.viewport.dpr) / view.layout.page.width, view.read);
    // The sheet that turns too: the open book shows itself at the movement's end.
    const meshes: Object3D[] = [...moving.meshes(), table.mesh, ...turned];
    binding.group.traverse((thing) => void ((thing as Mesh).isMesh && meshes.push(thing)));
    closed.stage.traverse((thing) => void ((thing as Mesh).isMesh && meshes.push(thing)));
    for (const mesh of meshes) {
      if (busy()) return;
      // Seen for as long as it takes to be listed, which is at once.
      const was = mesh.visible;
      mesh.visible = true;
      if (mesh === table.mesh) table.fade(0.5);
      // WebGPU builds a program for a number of samples: the movement's, whatever a frame at
      // rest may have left. WebGL's programs do without it.
      if (backend === "webgpu") smoothFor(renderer, ratioAt(step, window.devicePixelRatio));
      const built = renderer.compileAsync(mesh, camera, stage);
      mesh.visible = was;
      if (mesh === table.mesh) table.fade(1);
      await built;
      await breathe();
    }
    if (busy()) return;
    // One frame in the thick of it and the one it ends on: some things are drawn only at one of
    // the two, and what is first drawn during the movement is built during it.
    moving.start();
    for (const at of [scored().clasp + 700, scored().total]) {
      moving.pose(scored().at(at), at);
      open.draw();
    }
    moving.end();
    redraw();
  };

  // ——— The closed book ———

  /** The drawing buffer for the frame's size, at so many device pixels to one of the page's. */
  const fit = (ratio: number) => {
    smoothFor(renderer, ratio);
    const width = Math.round(frame!.clientWidth * ratio);
    const height = Math.round(frame!.clientHeight * ratio);
    if (width && height && (canvas.width !== width || canvas.height !== height)) renderer.setSize(width, height, false);
  };
  const draw = () => renderer.render(closed.stage, closed.camera);
  const redraw = () => {
    if (mode === "open") return opened!.redraw();
    if (mode !== "closed" || !drawable) return;
    fit(window.devicePixelRatio);
    draw();
    rest();
  };

  const tick = (now: number) => {
    request = 0;
    if (mode !== "closed" || !drawable) return;
    const passed = last ? Math.min(64, now - last) : 16;
    if (last) times[timed++ % times.length] = now - last;
    last = now;
    const moving = closed.step(passed);
    fit(moving ? ratioAt(step, window.devicePixelRatio) : window.devicePixelRatio);
    draw();
    if (moving) request = requestAnimationFrame(tick);
    else {
      rest();
      judge(times, timed);
    }
  };
  const wake = () => {
    if (mode !== "closed" || request || !drawable) return;
    last = 0;
    timed = 0;
    request = requestAnimationFrame(tick);
  };
  const stop = () => {
    cancelAnimationFrame(request);
    request = 0;
  };

  const sized = new ResizeObserver(() => {
    if (!request) redraw();
  });

  /** The canvas goes to `host`; where it was, what it last showed stays. */
  const place = (host: HTMLElement) => {
    const from = canvas.parentElement;
    if (from === host) return;
    still?.remove();
    still = null;
    if (from) {
      // Drawn again and copied in one go: a canvas keeps no frame once it has been shown.
      redraw();
      still = createCanvas();
      still.width = canvas.width;
      still.height = canvas.height;
      still.style.cssText = canvas.style.cssText;
      still.getContext("2d")!.drawImage(canvas, 0, 0);
      from.prepend(still);
    }
    host.prepend(canvas);
    readout ??= stagingReadout(host);
    if (readout) {
      host.append(readout);
      report(null);
    }
  };

  async function stand(element: HTMLElement) {
    opened?.leave();
    place(element);
    mode = "closed";
    frame = element;
    sized.disconnect();
    sized.observe(element);
    Object.assign(canvas.style, { width: "100%", height: "100%" });
    if (readout) Object.assign(readout.style, { top: "", bottom: "6px" });
    closed.still();
    // The programs are built before the first frame, a few at a time, at the pixels of a
    // movement, so that nothing larger is held for them.
    fit(ratioAt(step, window.devicePixelRatio));
    built ??= breathe().then(closed.compile);
    await built;
    if (gone || mode !== "closed") return;
    drawable = true;
    redraw();
  }

  return {
    backend,

    stand,

    ready,

    opening: (view, told) => begin("open", view, told),

    closing: (view, told) => begin("close", view, told),

    dress(gold) {
      closed.dress(gold);
      if (!request) redraw();
    },

    light(x, y) {
      closed.light({ x, y } satisfies Toward);
      wake();
    },

    tilt(x, y) {
      closed.tilt({ x, y });
      wake();
    },

    sway() {
      closed.sway();
      wake();
    },

    open(host) {
      stop();
      sized.disconnect();
      place(host);
      mode = "open";
      const open = openStage();
      open.settle(step);
      open.enter();
      if (readout) Object.assign(readout.style, { top: "6px", bottom: "auto" });
    },

    show(view) {
      if (mode === "open") opened!.show(view);
    },

    prepare(pictures) {
      opened?.prepare(pictures);
    },

    turn(spec, done) {
      return opened!.turn(spec, done);
    },

    theme() {
      closed.theme();
      opened?.theme();
      movement?.theme();
      if (playing) render();
      else if (!request) redraw();
    },

    dispose() {
      gone = true;
      playing = null;
      stop();
      sized.disconnect();
      rest();
      unlisten();
      movement?.dispose();
      closed.dispose();
      opened?.dispose();
      skin.dispose();
      renderer.dispose();
      canvas.remove();
      still?.remove();
      readout?.remove();
    },
  };
}
