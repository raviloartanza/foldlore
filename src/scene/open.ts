/**
 * The open book as the scene holds it: its light, its camera, and the page that turns. The
 * camera looks straight down and is placed by the book's layout, so that the flat page lies
 * exactly over the 3D one. A frame is drawn only when something moves.
 */
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import {
  CanvasTexture,
  DirectionalLight,
  LinearMipmapLinearFilter,
  Mesh,
  type Object3D,
  PerspectiveCamera,
  PlaneGeometry,
  PMREMGenerator,
  Scene as Stage,
  SRGBColorSpace,
  type SpotLight,
  type WebGPURenderer,
} from "three/webgpu";
import type { Layout } from "@/book/open-book";
import { HEIGHT, openBinding } from "./binding";
import { foldFor, follow, newFold, pathAt, progressAt, type Sheet, type Target } from "./curl";
import { smoothFor } from "./graphics";
import type { Skin } from "./leather";
import { gapLamp } from "./light";
import { exactness, paperPage } from "./materials";
import { QUALITY, ratioAt } from "./quality";
import { sheetMesh } from "./sheet";
import { tableSheet } from "./table";
import { fibreNormals } from "./textures";
import { colourOf, motionTokens } from "./tokens";

/** The pictures of the pages that lie open. */
export type Sides = { left: HTMLCanvasElement | null; right: HTMLCanvasElement | null };

export type View = {
  layout: Layout;
  pages: Sides;
  /** How far through the book, 0 to 1. */
  read: number;
};

export type SheetSpec = {
  /** 1 turns toward the end of the book, -1 toward its start. */
  direction: 1 | -1;
  held: "top" | "bottom";
  front: HTMLCanvasElement;
  back: HTMLCanvasElement;
  /** The resting pages before the turn, under the sheet, and after it. */
  before: Sides;
  under: Sides;
  after: Sides;
  /** How far through the book once the sheet has landed, turned or fallen back. */
  read: { before: number; after: number };
};

/** What a movement of the book borrows of the open book (movement.ts). */
export type Lent = {
  stage: Stage;
  camera: PerspectiveCamera;
  binding: ReturnType<typeof openBinding>;
  table: ReturnType<typeof tableSheet>;
  fibre: ReturnType<typeof fibreNormals>;
  exact: ReturnType<typeof exactness>;
  /** The lamp in the gap, on a screen broad enough to have one. */
  lamp: SpotLight | null;
  /** The open book's key. */
  key: DirectionalLight;
  /** Sets the resting right page `by` scene units further from the spine. */
  shift(by: number): void;
  pictureOf(picture: HTMLCanvasElement): CanvasTexture;
  /** Lays these pictures on the resting pages. */
  lay(pages: Sides): void;
  /** The faces of the sheet that turns: built with the movement, though nothing lifts them yet. */
  turned: Object3D[];
};

export type TurnHandle = {
  /** The page turns by itself. */
  play(): void;
  /** The held corner goes to this point, in CSS pixels of the view. */
  drag(x: number, y: number): void;
  /** Let go, moving at `velocity` CSS pixels each millisecond, rightward positive. */
  release(velocity: number): void;
  /** Lands at once. */
  finish(): void;
};

const FOV = 22;
/** How quickly the held corner reaches the pointer: the paper lags a little. */
const LAG = 40;
/** A flick this fast, in page widths a millisecond, turns the page whatever its place. */
const FLICK = 0.0006;

/** What the open book asks of the scene that holds it. */
export type Holder = {
  canvas: HTMLCanvasElement;
  /** The quality step the device is held at. */
  step(): number;
  /** A frame of a movement, drawn as one, `elapsed` ms after the one before it. */
  counted(elapsed: number): void;
  /** A movement is over: the step for the next is taken. */
  over(): void;
  /** Nothing is moving any more. */
  rest(): void;
};

export function openBook(renderer: WebGPURenderer, skin: Skin, { canvas, step, counted, over, rest }: Holder) {
  const stage = new Stage();
  const camera = new PerspectiveCamera(FOV, 1, 0.1, 100);
  // From the upper left.
  const key = new DirectionalLight(colourOf("white").lerp(colourOf("gold"), 0.12), 2.6);
  key.position.set(-1.5, 1.9, 2.3);
  key.castShadow = true;
  const shadow = key.shadow;
  /** The finest this window is given; a quality step may give it less. */
  const finest = window.innerWidth < 768 ? 1024 : 2048;
  shadow.mapSize.setScalar(finest);
  Object.assign(shadow.camera, { left: -1.6, right: 1.6, top: 1.3, bottom: -1.3, near: 0.5, far: 7 });
  shadow.radius = 5;
  shadow.bias = -0.0002;
  shadow.normalBias = 0.004;
  stage.add(key);
  const lamp = window.innerWidth >= 1024 ? gapLamp() : null;
  if (lamp) stage.add(lamp, lamp.target);

  const prefilter = new PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  const environment = prefilter.fromScene(room, 0.04);
  stage.environment = environment.texture;
  stage.environmentIntensity = 0.42;
  room.dispose();
  prefilter.dispose();

  const fibre = fibreNormals();
  const table = tableSheet(key);
  const binding = openBinding(colourOf, fibre, skin);
  stage.add(table.mesh, binding.group);

  // Pictures of pages, each made into a texture once.
  const textures = new Map<HTMLCanvasElement, CanvasTexture>();
  const pictureOf = (picture: HTMLCanvasElement) => {
    let made = textures.get(picture);
    if (!made) {
      made = new CanvasTexture(picture);
      made.colorSpace = SRGBColorSpace;
      made.minFilter = LinearMipmapLinearFilter;
      made.anisotropy = renderer.getMaxAnisotropy();
      textures.set(picture, made);
    }
    return made;
  };

  const blank = document.createElement("canvas");
  blank.width = blank.height = 2;
  const exact = exactness();
  const leaf = () => paperPage({ picture: pictureOf(blank), normals: fibre, exact, face: "flat" });
  const flat = [leaf(), leaf()];
  const plane = new PlaneGeometry(1, HEIGHT);
  const resting = flat.map(({ material }) => {
    const mesh = new Mesh(plane, material);
    mesh.receiveShadow = true;
    mesh.visible = false;
    return mesh;
  });
  binding.leaves.left.add(resting[0]);
  binding.leaves.right.add(resting[1]);

  const front = paperPage({ picture: pictureOf(blank), normals: fibre, exact, face: "front" });
  const back = paperPage({ picture: pictureOf(blank), normals: fibre, exact, face: "back" });
  const sheet = sheetMesh(front.material, back.material);
  for (const face of sheet.faces) {
    face.position.y = -HEIGHT / 2;
    face.visible = false;
    stage.add(face);
  }

  let layout: Layout | null = null;
  let built = false;
  let kept: HTMLCanvasElement[] = [];
  const size = { width: 0, height: 0, resolution: 0 };
  const shape: Sheet = { width: 1, height: HEIGHT, gutter: 0.008 };
  const fold = newFold();

  /** The device's pixels for each of the page's, as the canvas is laid out. */
  const deviceRatio = () => layout?.viewport.dpr ?? window.devicePixelRatio;
  /** The drawing buffer: the device's own pixels at rest, fewer while moving if need be. */
  const resolution = (ratio: number) => {
    if (!size.width || size.resolution === ratio) return;
    size.resolution = ratio;
    smoothFor(renderer, ratio);
    const share = ratio / deviceRatio();
    renderer.setSize(Math.round(size.width * share), Math.round(size.height * share), false);
  };
  const moving = () => ratioAt(step(), deviceRatio());
  const draw = () => renderer.render(stage, camera);

  /** Places the camera so that the pages fall on the very pixels the flat pages cover. */
  const place = (next: Layout) => {
    layout = next;
    const { dpr } = next.viewport;
    // The canvas over the whole window, at the device's own pixels.
    const across = Math.round(next.viewport.width * dpr);
    const up = Math.round(next.viewport.height * dpr);
    if (across !== size.width || up !== size.height) {
      size.width = across;
      size.height = up;
      size.resolution = 0;
      canvas.style.width = `${across / dpr}px`;
      canvas.style.height = `${up / dpr}px`;
    }
    resolution(dpr);

    const unit = next.page.width;
    const distance = up / unit / 2 / Math.tan((FOV * Math.PI) / 360);
    const spine = next.spine * dpr;
    const middle = (next.right.y + next.right.height / 2) * dpr;
    camera.aspect = across / up;
    camera.position.set((across / 2 - spine) / unit, (middle - up / 2) / unit, distance);
    camera.near = distance / 2;
    camera.far = distance + 2;
    // A movement looks through a window of its own (framing.ts).
    camera.clearViewOffset();
    camera.fov = FOV;
    camera.rotation.set(0, 0, 0);
    camera.updateProjectionMatrix();

    shape.gutter = (next.gutter * dpr) / unit;
    resting.forEach((mesh, side) => mesh.position.set((side === 0 ? -1 : 1) * (shape.gutter + 0.5), 0, 0));
  };

  const lay = (pages: Sides) => {
    [pages.left, pages.right].forEach((picture, side) => {
      resting[side].visible = picture !== null;
      if (picture) flat[side].sample.value = pictureOf(picture);
    });
  };

  /** Lets go of textures that no page on view, or about to be, uses. */
  const prune = () => {
    const used = new Set([
      ...kept,
      blank,
      ...[...flat, front, back].map(({ sample }) => sample.value.image as HTMLCanvasElement),
    ]);
    for (const [picture, texture] of textures) {
      if (used.has(picture)) continue;
      texture.dispose();
      textures.delete(picture);
    }
  };

  // ——— The turn ———

  let request = 0;
  let turning: {
    spec: SheetSpec;
    done: (turned: boolean) => void;
    cornerY: number;
    start: number;
    end: number;
    at: Target;
    goal: Target;
    from: Target;
    phase: "held" | "play" | "drag" | "settle" | "land";
    since: number;
    last: number;
    duration: number;
    turned: boolean;
    motion: ReturnType<typeof motionTokens>;
  } | null = null;
  const path: Target = { x: 0, y: 0 };

  const bend = () => {
    if (!turning) return;
    sheet.bend(shape, foldFor(shape, turning.cornerY, turning.at, fold));
  };

  const land = () => {
    const ended = turning;
    if (!ended || !layout) return;
    turning = null;
    cancelAnimationFrame(request);
    request = 0;
    for (const face of sheet.faces) face.visible = false;
    lay(ended.turned ? ended.spec.after : ended.spec.before);
    // The page block is as thick on each side as it will stay.
    binding.shape(shape.gutter, ended.turned ? ended.spec.read.after : ended.spec.read.before);
    exact.value = 1;
    resolution(layout.viewport.dpr);
    draw();
    rest();
    over();
    prune();
    ended.done(ended.turned);
  };

  const tick = (now: number) => {
    request = 0;
    const turn = turning;
    if (!turn) return;
    let travelling = true;
    // Frame times are judged as they are; motion is never let jump more than a few frames.
    const elapsed = turn.last ? now - turn.last : 0;
    // Only frames drawn as the movement is: not those at all the device's pixels.
    if (exact.value === 0) counted(elapsed);
    const passed = elapsed > 0 ? Math.min(64, elapsed) : 16;
    turn.last = now;
    const { handover, turnEase } = turn.motion;
    const light = handover ? passed / handover : 1;

    if (turn.phase === "play" || turn.phase === "settle") {
      const t = Math.min(1, (now - turn.since) / turn.duration);
      const eased = turnEase(t);
      if (turn.phase === "play") {
        pathAt(shape, turn.cornerY, turn.start + (turn.end - turn.start) * eased, turn.at);
      } else {
        pathAt(shape, turn.cornerY, turn.turned ? turn.end : turn.start, path);
        const toMiddle = turn.cornerY === 0 ? 1 : -1;
        const far = Math.min(1, Math.abs(path.x - turn.from.x) / shape.width);
        turn.at.x = turn.from.x + (path.x - turn.from.x) * eased;
        turn.at.y =
          turn.from.y + (path.y - turn.from.y) * eased + toMiddle * 0.1 * far * Math.sin(Math.PI * eased);
      }
      if (t >= 1) turn.phase = "land";
    } else if (turn.phase === "drag") {
      travelling = follow(turn.at, turn.goal, 1 - Math.exp(-passed / LAG));
    }

    if (turn.phase === "land") {
      exact.value = Math.min(1, exact.value + light);
      if (exact.value >= 1) return land();
    } else if (turn.phase !== "held") {
      exact.value = Math.max(0, exact.value - light);
    }
    // Whenever the page's own colours show, they show in all the device's pixels.
    resolution(exact.value > 0 ? layout!.viewport.dpr : moving());
    bend();
    draw();
    // A corner held still, its sheet already in the room's light, has nothing more to show.
    if (turn.phase === "drag" && !travelling && exact.value === 0) return rest();
    request = requestAnimationFrame(tick);
  };

  /** The loop goes on from here, whether it was running or at rest. */
  const wake = () => {
    if (!turning || request) return;
    turning.last = 0;
    request = requestAnimationFrame(tick);
  };

  const run = () => {
    cancelAnimationFrame(request);
    request = 0;
    wake();
  };

  const sheetPoint = (x: number, y: number, out: Target) => {
    const { viewport, page, spine, right } = layout!;
    out.x = ((x - spine) * viewport.dpr) / page.width;
    out.y = HEIGHT / 2 - ((y - (right.y + right.height / 2)) * viewport.dpr) / page.width;
  };

  return {
    show(view: View) {
      if (turning) land();
      size.resolution = 0;
      place(view.layout);
      binding.shape(shape.gutter, view.read);
      lay(view.pages);
      exact.value = 1;
      // The first time, the sheet is drawn too, though nothing lifts it: its programs are
      // built while the book is still coming, and not in the first turn.
      if (!built) {
        built = true;
        for (const face of sheet.faces) face.visible = true;
        draw();
      }
      for (const face of sheet.faces) face.visible = false;
      draw();
      rest();
      prune();
    },

    prepare(pictures: HTMLCanvasElement[]) {
      kept = pictures;
      for (const picture of pictures) renderer.initTexture(pictureOf(picture));
    },

    turn(spec: SheetSpec, done: (turned: boolean) => void): TurnHandle {
      if (turning) land();
      const cornerY = spec.held === "bottom" ? 0 : HEIGHT;
      const start = spec.direction === 1 ? 0 : 1;
      turning = {
        spec,
        done,
        cornerY,
        start,
        end: 1 - start,
        at: pathAt(shape, cornerY, start),
        goal: pathAt(shape, cornerY, start),
        from: { x: 0, y: 0 },
        phase: "held",
        since: 0,
        last: 0,
        duration: 0,
        turned: false,
        motion: motionTokens(),
      };
      const own = turning;
      front.sample.value = pictureOf(spec.front);
      back.sample.value = pictureOf(spec.back);
      lay(spec.under);
      for (const face of sheet.faces) face.visible = true;
      exact.value = 1;
      bend();
      draw();

      return {
        play() {
          if (turning !== own) return;
          Object.assign(own, { phase: "play", turned: true, since: performance.now(), duration: own.motion.turn });
          run();
        },
        drag(x: number, y: number) {
          if (turning !== own) return;
          sheetPoint(x, y, own.goal);
          if (own.phase !== "drag") {
            own.phase = "drag";
            run();
          } else wake();
        },
        release(velocity: number) {
          if (turning !== own || !layout) return;
          const flick = (velocity * layout.viewport.dpr) / layout.page.width;
          // Judged where the pointer is, not where the lagging paper has got to.
          const over = progressAt(shape, own.goal.x);
          const toward = spec.direction === 1 ? -flick : flick;
          const past = spec.direction === 1 ? over : 1 - over;
          own.turned = toward > FLICK || (past > 0.5 && toward > -FLICK);
          own.from.x = own.at.x;
          own.from.y = own.at.y;
          pathAt(shape, cornerY, own.turned ? own.end : own.start, path);
          const share = Math.abs(path.x - own.at.x) / (2 * (shape.width + shape.gutter));
          own.duration = own.motion.turn * Math.min(1, Math.max(0.3, share));
          own.since = performance.now();
          own.phase = "settle";
          run();
        },
        finish() {
          if (turning !== own) return;
          if (own.phase === "held" || own.phase === "drag") own.turned = false;
          land();
        },
      };
    },

    theme() {
      table.theme();
    },

    lend: (): Lent => ({
      stage,
      camera,
      binding,
      turned: sheet.faces,
      table,
      fibre,
      exact,
      lamp,
      key,
      pictureOf,
      lay,
      shift: (by) => void (resting[1].position.x = shape.gutter + 0.5 + by),
    }),

    /** The canvas over the window for a movement, at the pixels it can move at. */
    hold(layout: Layout) {
      if (turning) land();
      size.resolution = 0;
      place(layout);
      resolution(moving());
    },

    draw,

    /** The canvas goes elsewhere: a page in the air lands at once. */
    leave() {
      if (turning) land();
      cancelAnimationFrame(request);
      request = 0;
    },

    /** It comes back, its canvas of any size: sized afresh when next shown. */
    enter() {
      size.width = size.height = size.resolution = 0;
      layout = null;
    },

    /** The frame as it stands, drawn again. */
    redraw() {
      if (turning || !layout) return;
      draw();
      rest();
    },

    /** Softer shadows where the device cannot hold fine ones, and fine ones again where it can. */
    settle(to: number) {
      const side = Math.min(finest, QUALITY[to].shadow);
      if (side === shadow.mapSize.x) return;
      shadow.mapSize.setScalar(side);
      shadow.map?.dispose();
      shadow.map = null;
      shadow.needsUpdate = true;
    },

    dispose() {
      cancelAnimationFrame(request);
      turning = null;
      binding.dispose();
      table.dispose();
      sheet.dispose();
      plane.dispose();
      [...flat, front, back].forEach(({ material }) => material.dispose());
      textures.forEach((texture) => texture.dispose());
      textures.clear();
      fibre.dispose();
      environment.dispose();
      shadow.map?.dispose();
      lamp?.dispose();
    },
  };
}
