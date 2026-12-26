/**
 * The one engine (docs/ARCHITECTURE.md, "Sky, cover, scene"): one canvas and one renderer for
 * the closed book and the open one, the canvas standing wherever the book that is shown stands,
 * with a copy of the last frame left where it stood. A frame is drawn only when something moves.
 */
import { breathe, closedStage } from "./closed";
import { createCanvas, stagingReadout } from "./canvas";
import { token } from "./css";
import { durationOf, easeOf } from "./ease";
import { aim, closedFraming, framing, spread } from "./framing";
import type { Tiles } from "./grain.worker";
import { createRenderer, smoothFor } from "./graphics";
import type { Mesh, Object3D } from "three/webgpu";
import { skinOf } from "./leather";
import type { Toward } from "./motion";
import { createMovement, type MovementView } from "./movement";
import { openBook, type SheetSpec, type TurnHandle, type View } from "./open";
import { createRun, openingScore, type Moment, type Way } from "./opening";
import { createJudge, QUALITY, ratioAt } from "./quality";
import { createRenewal } from "./renewal";
import { risingScore, type Rising } from "./rising";

export type { SheetSpec, Sides, TurnHandle, View } from "./open";
export type { Lifted, MovementView } from "./movement";
export type { Moment, Way } from "./opening";
export type { Rising } from "./rising";

/** What the new book's movement is played over. */
export type Leaving = {
  /** Over the whole window: the canvas goes there while it plays. */
  host: HTMLElement;
  /** Where the closed book stands. */
  frame: HTMLElement;
  /** The sheet of the gold that leaves, the blank cover's pressing in its blue (cover/gold.ts, `drawLeaving`). */
  sheet: HTMLCanvasElement;
};

/** The new book's movement under way: always seen in full, unless the window changes. */
export type Renewal = { finish(): void };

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
  /**
   * The closed book gives way to a new one: its gold rises and it stands blank (rising.ts).
   * Told each moment, and at the end, when the canvas is back in `frame`. Null where the closed
   * book has not been drawn.
   */
  renewal(leaving: Leaving, told: { moment(moment: Rising): void; done(): void }): Renewal | null;
  /** Gets what the new book's movement draws built, ahead of it. */
  readyRenewal(): Promise<void>;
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

  let mode: "closed" | "open" | "renewing" | null = null;
  let opened: ReturnType<typeof openBook> | null = null;
  let frame: HTMLElement | null = null;
  let still: HTMLCanvasElement | null = null;
  let built: Promise<unknown> | null = null;
  let drawable = false;
  let gone = false;
  let request = 0;
  let last = 0;
  /** The quality step drawn at: the judge's, taken between one movement and the next. */
  let step = 0;
  const judge = createJudge();
  let readout: HTMLElement | null = null;

  const report = () => {
    const pace = judge.pace();
    if (readout) readout.textContent = `${pace ? Math.round(1000 / pace) : "–"} fps · step ${step} · ${backend}`;
  };

  /** A frame of a movement, `elapsed` ms after the one before it; none before the first. */
  const counted = (elapsed: number) => {
    if (elapsed) judge.frame(elapsed, window.innerWidth);
  };
  /** A movement is over: what its frames said of the pace is taken up. */
  const over = () => {
    step = judge.take();
    opened?.settle(step);
    report();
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

  const openStage = () => (opened ??= openBook(renderer, skin, { canvas, step: () => step, counted, over, rest }));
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
    over();
    if (run.way === "open") {
      opened!.show(view);
      told.done("open");
    } else {
      void stand(view.frame).then(() => told.done("close"));
    }
  };

  const roll = (now: number) => {
    request = 0;
    if (!playing) return;
    const elapsed = last ? now - last : 0;
    counted(elapsed);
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
    moving.set(view, QUALITY[step].flecks);
    for (const texture of moving.textures()) renderer.initTexture(texture);
    // Its pictures have just been given to the graphics card.
    judge.unsettle();
    const run = createRun(scored(), way, { gilded: !view.gilding });
    playing = { run, view, told };
    const own = playing;
    moving.start();
    last = 0;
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

  // ——— A new book: the gold rises ———

  let renewal: ReturnType<typeof createRenewal> | null = null;
  const renews = () => (renewal ??= createRenewal());
  let rising: {
    score: ReturnType<typeof risingScore>;
    time: number;
    from: { x: number; y: number };
    frame: HTMLElement;
    told: { moment(moment: Rising): void; done(): void };
  } | null = null;

  /** Its programs, built ahead: the movement's first frame waits for nothing. */
  const readyRenewal = async () => {
    const made = renews();
    for (const mesh of made.meshes) {
      if (gone || mode !== "closed" || !drawable) return;
      await renderer.compileAsync(mesh, closed.camera, closed.stage);
      await breathe();
    }
  };

  const paint = () => {
    const { score, time, from, told } = rising!;
    const moment = score.at(time);
    closed.rise(moment, from);
    renewal!.pose(time);
    draw();
    told.moment(moment);
  };

  /** The new book stands where the old one did, and the canvas is back in its frame. */
  const risen = () => {
    const ended = rising;
    if (!ended) return;
    ended.time = ended.score.total;
    paint();
    rising = null;
    stop();
    rest();
    over();
    closed.stage.remove(...renewal!.meshes);
    closed.unrise();
    aim(closed.camera, closedFraming(framing()));
    void stand(ended.frame).then(() => {
      // The copy left over the window as the canvas went back.
      still?.remove();
      still = null;
      ended.told.done();
    });
  };

  const rise = (now: number) => {
    request = 0;
    if (!rising) return;
    const elapsed = last ? now - last : 0;
    counted(elapsed);
    last = now;
    // A slow device keeps the movement's length and loses frames; a long stall is not gone
    // over, so that the whole of it is seen.
    rising.time += Math.min(100, elapsed || 16);
    if (rising.time >= rising.score.total) return risen();
    paint();
    request = requestAnimationFrame(rise);
  };
  // Put aside and come back to, it goes on from where it was; and the frames of the return say
  // nothing of the device.
  const aside = () => {
    if (rising) last = 0;
    judge.unsettle();
  };
  document.addEventListener("visibilitychange", aside);

  const renew = ({ host, frame: from_, sheet }: Leaving, told: NonNullable<typeof rising>["told"]): Renewal | null => {
    if (!drawable || mode !== "closed" || playing || rising) return null;
    stop();
    const from = closed.tilted();
    closed.still();
    sized.disconnect();
    const box = from_.getBoundingClientRect();
    place(host);
    mode = "renewing";
    const viewport = { width: host.clientWidth, height: host.clientHeight };
    const ratio = ratioAt(step, window.devicePixelRatio);
    smoothFor(renderer, ratio);
    renderer.setSize(Math.round(viewport.width * ratio), Math.round(viewport.height * ratio), false);
    const wide = spread(closedFraming(framing()), box, viewport, framing());
    aim(closed.camera, wide);
    const score = risingScore(durationOf(token("--duration-new-book")), easeOf(token("--ease-clasp")));
    const made = renews();
    made.theme();
    closed.dress(sheet);
    renderer.initTexture(closed.textures()[0]);
    made.set(sheet, wide, score, from, QUALITY[step].flecks);
    judge.unsettle();
    closed.stage.add(...made.meshes);
    rising = { score, time: 0, from, frame: from_, told };
    const own = rising;
    last = 0;
    paint();
    request = requestAnimationFrame(rise);
    return {
      finish() {
        if (rising === own) risen();
      },
    };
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
    counted(last ? now - last : 0);
    last = now;
    const moving = closed.step(passed);
    fit(moving ? ratioAt(step, window.devicePixelRatio) : window.devicePixelRatio);
    draw();
    if (moving) request = requestAnimationFrame(tick);
    else {
      rest();
      over();
    }
  };
  const wake = () => {
    if (mode !== "closed" || request || !drawable) return;
    last = 0;
    request = requestAnimationFrame(tick);
  };
  const stop = () => {
    cancelAnimationFrame(request);
    request = 0;
  };

  const sized = new ResizeObserver(() => {
    judge.unsettle();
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
      report();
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
    judge.unsettle();
    drawable = true;
    redraw();
  }

  return {
    backend,

    stand,

    ready,

    renewal: renew,

    readyRenewal,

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
      judge.unsettle();
      closed.theme();
      opened?.theme();
      movement?.theme();
      renewal?.theme();
      if (playing) render();
      else if (rising) paint();
      else if (!request) redraw();
    },

    dispose() {
      gone = true;
      playing = null;
      rising = null;
      document.removeEventListener("visibilitychange", aside);
      stop();
      sized.disconnect();
      rest();
      unlisten();
      movement?.dispose();
      renewal?.dispose();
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
