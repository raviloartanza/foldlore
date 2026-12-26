/**
 * The opening and the closing of the book, in the open book's stage: the shut book lent to it,
 * the two leaves that lift with the cover, the light from between the pages, the flecks of
 * leaf, and the camera that goes from where the shut book is seen to straight down
 * (docs/ARCHITECTURE.md, "Motion"). It is stood at a moment of the timeline (opening.ts);
 * nothing is made while it plays.
 */
import {
  DoubleSide,
  InstancedMesh,
  Matrix4,
  Mesh,
  PlaneGeometry,
  Quaternion,
  Shape,
  ShapeGeometry,
  Color,
  MeshBasicNodeMaterial,
  SRGBColorSpace,
  CanvasTexture,
  Vector3,
  Vector2,
  type Object3D,
} from "three/webgpu";
import { lights } from "three/tsl";
import type { Constellation, Point } from "@/book/constellation";
import { gildingPath, headAt, type GildingPath } from "@/book/gilding";
import { BOARD_TOP, endpaperUv, HEIGHT, reachOf, TURNED_IN } from "./binding";
import { CLOSED_Z, type ClosedStage } from "./closed";
import { foldFor, newFold, pathAt, type Sheet, type Target } from "./curl";
import { createFlecks, flashOf, fleckPose, onCover } from "./flecks";
import { aim, between, closedFraming, framing, openFraming, spread, widen } from "./framing";
import { glowSheets } from "./light";
import { paperPage } from "./materials";
import type { Lent, View } from "./open";
import type { Moment } from "./opening";
import { sheetMesh } from "./sheet";
import { colourOf } from "./tokens";
import { BOOK } from "./view";

/** The pictures of the two leaves that lift with the cover (src/page/leaf-pictures.ts). */
export type Lifted = {
  first: { front: HTMLCanvasElement; back: HTMLCanvasElement };
  second: { front: HTMLCanvasElement; back: HTMLCanvasElement };
  /** What lies on the right while the second leaf is up. */
  under: HTMLCanvasElement;
};

export type MovementView = View & {
  leaves: Lifted;
  /** The star chart the endpapers are printed with. */
  chart: HTMLCanvasElement;
  /** Where the shut book stands on the page. */
  frame: HTMLElement;
  /** The figure the wave runs over, or none where the book has its gold already. */
  gilding: { figure: Constellation; wave: HTMLCanvasElement } | null;
};

/** A passing leaf is drawn coarser than a page turned by hand. */
const LEAF: [number, number] = [44, 30];
/** How far over the pages each leaf lies flat, the first on top. */
const LAID = [0.0009, 0.0005];
/** How much further off the book is seen at the height of the swing, which would else leave the window. */
const STEP_BACK = 0.2;
/** How far open the cover is when the open book's right side takes the shut one's place. */
const TAKEN = 0.75;
/** And when the whole of it has: the cover is within a few degrees of flat, and still moving. */
const LANDED = 0.985;
/** How far out the pages wait under the shut cover, so that none shows past the spine's shoulder. */
const WAITING = 0.03;
/** Of a turned corner's rise, what a lifted leaf's foot has. */
const AHEAD = 0.25;
/** The outline of a fleck of leaf, in scene units: about a fiftieth of a page across. */
const TORN: [number, number][] = [
  [-0.012, 0.003],
  [-0.005, 0.01],
  [0.001, 0.006],
  [0.008, 0.008],
  [0.012, -0.001],
  [0.003, -0.003],
  [0.005, -0.009],
  [-0.008, -0.006],
];

/** Where on its way over the first leaf is let go of, and by where it falls on its own. */
const LETS_GO = { from: 0.35, to: 0.7 };

/** `gilding` is how long the wave takes, in milliseconds. */
export function createMovement(closed: ClosedStage, open: Lent, gilding: number) {
  const { stage, camera, binding, table, fibre, exact, lamp, key, pictureOf } = open;
  const laptop = window.innerWidth >= 1024;

  // ——— The leaves ———

  const blank = document.createElement("canvas");
  blank.width = blank.height = 2;
  const leaves = [0, 1].map((leaf) => {
    const front = paperPage({ picture: pictureOf(blank), normals: fibre, exact, face: "front" });
    const back = paperPage({ picture: pictureOf(blank), normals: fibre, exact, face: "back" });
    const mesh = sheetMesh(front.material, back.material, LEAF);
    // The light from the gap is not for a leaf that passes right by it: it would burn a spot.
    front.material.lightsNode = back.material.lightsNode = lights([key]);
    for (const face of mesh.faces) {
      // Lying almost flat, a leaf would shade itself in stripes.
      face.receiveShadow = false;
      face.position.set(0, -HEIGHT / 2, LAID[leaf]);
      face.visible = false;
      stage.add(face);
    }
    return { front, back, mesh, bent: -1 };
  });

  // ——— The inside of the cover, printed as the open book's endpapers are ———

  const inside = new Mesh(new PlaneGeometry(1, 1), binding.endpaper);
  inside.visible = false;
  inside.receiveShadow = true;
  closed.cover.add(inside);
  let insideFor = -1;
  /** Over the inside of the front board, turned in from its three outer edges, to lie as the left endpaper does once over. */
  const layInside = (gutter: number) => {
    if (insideFor === gutter) return;
    insideFor = gutter;
    // Right up to the hinge, so that nothing of the spine is seen between it and the pages.
    const [from, to] = [0, BOOK.width - TURNED_IN];
    const half = BOARD_TOP - TURNED_IN;
    const geometry = new PlaneGeometry(to - from, 2 * half);
    geometry.rotateY(Math.PI);
    geometry.translate((from + to) / 2, 0, -BOOK.board - 0.0004);
    const at = geometry.getAttribute("position");
    const uv = geometry.getAttribute("uv");
    const spot = new Vector2();
    for (let i = 0; i < at.count; i++) {
      endpaperUv(-at.getX(i), at.getY(i), -1, reachOf(gutter), spot);
      uv.setXY(i, spot.x, spot.y);
    }
    // The cover's parts are placed from its hinge.
    geometry.translate(-closed.hinge.x, 0, -closed.hinge.z);
    inside.geometry.dispose();
    inside.geometry = geometry;
  };

  let chart: { picture: HTMLCanvasElement; texture: CanvasTexture } | null = null;
  const print = (picture: HTMLCanvasElement) => {
    if (chart?.picture === picture) return chart.texture;
    chart?.texture.dispose();
    const texture = new CanvasTexture(picture);
    texture.colorSpace = SRGBColorSpace;
    texture.anisotropy = 8;
    chart = { picture, texture };
    binding.print(texture);
    return texture;
  };

  // ——— The light, and the flecks ———

  const sheets = glowSheets(laptop);
  stage.add(...sheets.meshes);

  const count = window.innerWidth < 768 ? 24 : 60;
  // A scrap of leaf, torn not cut.
  const scrap = new ShapeGeometry(new Shape(TORN.map(([x, y]) => new Vector2(x, y))));
  // Leaf is so thin and bright that its own colour is what is seen, dull or flashing.
  const leafGold = new MeshBasicNodeMaterial({ side: DoubleSide });
  const flying = new InstancedMesh(scrap, leafGold, count);
  flying.frustumCulled = false;
  flying.visible = false;
  // Leaf flashes as gold does, not as paper would.
  const [dull, glint, shade] = [colourOf("brass").lerp(colourOf("gold"), 0.5), colourOf("gold").lerp(colourOf("white"), 0.45).multiplyScalar(1.7), new Color()];
  for (let i = 0; i < count; i++) flying.setColorAt(i, dull);
  stage.add(flying);
  const pose = fleckPose();
  const [placed, turned, sized, spot, axis] = [new Matrix4(), new Quaternion(), new Vector3(), new Vector3(), new Vector3()];

  // ——— What a view brings ———

  let view: MovementView | null = null;
  /** Which of the pages were last laid flat, so that a frame lays them only where that changes. */
  let laid = -1;
  let path: GildingPath | null = null;
  let flecks: ReturnType<typeof createFlecks> | null = null;
  const [wide, straight, now, small] = [framing(), framing(), framing(), framing()];
  const shape: Sheet = { width: 1, height: HEIGHT, gutter: 0.008 };
  const fold = newFold();
  const corner: Target = { x: 0, y: 0 };
  const head: Point = { x: 0, y: 0 };
  const onBoard: Point = { x: 0, y: 0 };

  /**
   * Bends a leaf as far over as `progress`: turned by its foot corner, as a hand turns it, or
   * lifted by its whole edge, as the air takes it, the foot a little ahead. A leaf that is
   * left to `falls` comes down through the air, bent and lagging at its free edge.
   */
  const bend = (leaf: (typeof leaves)[number], progress: number, lifted = false, falls = false) => {
    if (leaf.bent === progress) return;
    leaf.bent = progress;
    pathAt(shape, 0, progress, corner);
    if (lifted) corner.y *= AHEAD;
    // The hand lets go on the way over: the turn by the corner gives way to the fall.
    const loose = falls ? Math.min(1, Math.max(0, (progress - LETS_GO.from) / (LETS_GO.to - LETS_GO.from))) : 0;
    leaf.mesh.bend(shape, foldFor(shape, 0, corner, fold), progress, loose * loose * (3 - 2 * loose));
  };

  const show = (leaf: (typeof leaves)[number], visible: boolean) => {
    for (const face of leaf.mesh.faces) face.visible = visible;
  };

  return {
    /** Lays out the movement for this view; the closed book is not yet lent. */
    set(next: MovementView, share = 1) {
      view = next;
      const { layout } = next;
      const box = next.frame.getBoundingClientRect();
      closedFraming(small);
      small.z += CLOSED_Z;
      small.plane += CLOSED_Z;
      spread(small, box, { width: layout.viewport.width, height: layout.viewport.height }, wide);
      openFraming(layout, straight);
      shape.gutter = (layout.gutter * layout.viewport.dpr) / layout.page.width;
      layInside(shape.gutter);
      print(next.chart);
      binding.shape(shape.gutter, next.read);
      laid = -1;
      const pictures = [next.leaves.first, next.leaves.second];
      leaves.forEach((leaf, i) => {
        leaf.front.sample.value = pictureOf(pictures[i].front);
        leaf.back.sample.value = pictureOf(pictures[i].back);
        leaf.bent = -1;
        bend(leaf, 0);
      });
      pictureOf(next.leaves.under);
      path = next.gilding && gildingPath(next.gilding.figure);
      flecks = next.gilding && createFlecks(next.gilding.figure, Math.round(count * share), gilding);
      closed.waveMap(next.gilding?.wave ?? null);
    },

    /** Every picture the movement shows that the graphics card has to have first. */
    textures() {
      if (!view) return [];
      const { leaves: lifted, pages } = view;
      const of = [lifted.first.front, lifted.first.back, lifted.second.front, lifted.second.back, lifted.under, pages.left, pages.right];
      return [...of.flatMap((picture) => (picture ? [pictureOf(picture)] : [])), chart!.texture, ...closed.textures()];
    },

    /** Everything of its own that has a program to be built. */
    meshes(): Object3D[] {
      return [...leaves.flatMap(({ mesh }) => mesh.faces), inside, flying, ...sheets.meshes];
    },

    /** The shut book comes over, and its pages wait under its cover. */
    start() {
      closed.lift(stage);
      // The endpaper lies flat on its board, which throws the only shadow of the two: its own
      // would be a draw per light for nothing, and the opening has 40 to spend at its peak.
      inside.castShadow = false;
    },

    /** Stands everything at a moment, `time` milliseconds from the first star. */
    pose(moment: Moment, time: number) {
      if (!view) return;
      const { layout, pages, leaves: lifted } = view;
      between(wide, straight, moment.camera, now);
      widen(now, 1 + STEP_BACK * Math.sin(Math.PI * moment.cover));
      aim(camera, now);

      if (path) onCover(headAt(path, Math.min(1, moment.wave), head), onBoard);
      closed.pose(moment, time, onBoard, !!path);

      const opening = moment.cover > 0;
      const arrived = moment.camera >= 1;
      const coverDown = moment.cover >= LANDED;
      // Until the cover stands well open, the shut book's own back board and block are what
      // lies there: the open book's would stand out past its spine. They change places while
      // the cover is at its fastest, which the eye follows.
      const taken = moment.cover >= TAKEN;
      binding.group.visible = taken;
      binding.stage(coverDown ? 1 : 0);
      closed.show(!coverDown, !taken, !arrived);
      binding.shade(moment.arrive);
      table.fade(moment.arrive);
      exact.value = moment.exact;
      inside.visible = opening && !coverDown;

      // Two pages: the first leaf goes over to the left, the second lifts and falls back.
      // One page: both lift and fall back.
      const two = layout.shown === 2;
      const landed = two && moment.turned >= 1;
      bend(leaves[0], two ? moment.turned : moment.lift * 1.25, !two, two);
      bend(leaves[1], two ? moment.lift : moment.lift * 0.7, true);
      show(leaves[0], opening && !landed && !arrived);
      show(leaves[1], opening && !arrived);
      const lying = (landed ? 1 : 0) + (arrived ? 2 : 0);
      if (lying !== laid) {
        laid = lying;
        open.lay({ left: landed ? pages.left : null, right: arrived ? pages.right : lifted.under });
      }
      const waiting = WAITING * (1 - moment.cover);
      open.shift(waiting);
      for (const { mesh } of leaves) for (const face of mesh.faces) face.position.x = waiting;

      sheets.set(moment.glow, lamp, moment.cover);
      binding.glow.value = moment.glow * 0.7;

      // Each fleck where the time has it.
      let any = false;
      if (flecks) {
        flying.count = flecks.count;
        for (let i = 0; i < flecks.count; i++) {
          if (flecks.place(i, time, pose)) {
            any = true;
            flying.setColorAt(i, shade.copy(dull).lerp(glint, flashOf(pose)));
            turned.setFromAxisAngle(axis.set(pose.ax, pose.ay, pose.az), pose.angle);
            placed.compose(spot.set(pose.x, pose.y, pose.z + CLOSED_Z), turned, sized.setScalar(pose.scale));
          } else {
            placed.makeScale(0, 0, 0);
          }
          flying.setMatrixAt(i, placed);
        }
        flying.instanceMatrix.needsUpdate = true;
        flying.instanceColor!.needsUpdate = true;
      }
      flying.visible = any;
    },

    /** Puts everything of the movement away: the open book at rest, the shut one at home. */
    end() {
      closed.show(true, true, true);
      closed.settle();
      binding.group.visible = true;
      binding.stage(1);
      binding.shade(1);
      table.fade(1);
      exact.value = 1;
      inside.visible = false;
      flying.visible = false;
      for (const leaf of leaves) show(leaf, false);
      sheets.set(0, lamp);
      binding.glow.value = 0;
      open.shift(0);
      if (view) open.lay(view.pages);
    },

    theme: () => sheets.theme(),

    dispose() {
      for (const leaf of leaves) {
        leaf.mesh.dispose();
        leaf.front.material.dispose();
        leaf.back.material.dispose();
      }
      inside.geometry.dispose();
      chart?.texture.dispose();
      sheets.dispose();
      scrap.dispose();
      leafGold.dispose();
      flying.dispose();
    },
  };
}
