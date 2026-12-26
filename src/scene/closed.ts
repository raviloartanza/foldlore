/**
 * The closed book as the scene holds it: the model, the room it is lit in, its lights, the
 * camera that shows its cover where the drawing has it, and what moves. A museum's one soft
 * key from the upper left; a cool fill from the sky by night and the warm sheet's by day. It
 * holds still while its stars are joined, and then only a small lamp follows the pointer;
 * once it has its gold it turns a little toward the pointer, with weight (PRD FR-47).
 */
import {
  Color,
  CanvasTexture,
  DirectionalLight,
  Mesh,
  MeshBasicNodeMaterial,
  MeshStandardNodeMaterial,
  NoColorSpace,
  type Object3D,
  PerspectiveCamera,
  PlaneGeometry,
  PMREMGenerator,
  PointLight,
  Scene as Stage,
  type WebGPURenderer,
} from "three/webgpu";
import { color, float, fract, lights, mix, step, texture, uniform, uv } from "three/tsl";
import { CLOSED_BOOK } from "@/book/closed-book";
import { PAGE_WIDTH } from "@/book/types";
import { BANDS, CLASP, closedBookInPieces, SPINE_MIDDLE, strapShade, UNDER_CLASP } from "./closed-model";
import { studio } from "./environment";
import { leather, type Skin } from "./leather";
import { brass, engraved, gilt, shade } from "./metals";
import { createFollower, sway, tiltFor, type Toward } from "./motion";
import type { Moment } from "./opening";
import { PIVOT, stance, stanceAt, type Rising } from "./rising";
import { colourOf } from "./tokens";
import { aim, closedFraming, framing } from "./framing";
import { BOOK } from "./view";

/** How long the weight of the book, and of the lamp's light, take to answer. */
const WEIGHT = 130;
const LAMP = 90;
const SWAY = 2400;

const night = () => document.documentElement.dataset.theme !== "light";

/** In the open book's stage, the shut book's face stands this far over the pages. */
export const CLOSED_Z = BOOK.board + 0.002;

/**
 * Where its parts come to lie when it has been opened, so that each stands where the open
 * book has its like (binding.ts): the hinge of the cover, which leaves the joint for the fold;
 * and the back board, the block, and the spine, each by its depth's scale and shift.
 */
const HINGE = CLOSED_BOOK.spine.joint[1] / PAGE_WIDTH;
const OPENED = {
  // The joint comes over to the other side of the spine, and the board down to where the open
  // book's left board lies, endpaper to endpaper.
  hinge: { x: -HINGE, z: -0.045 - CLOSED_Z },
  back: { scale: 1.1765, z: 0.1202 },
  block: { scale: 0.171, z: -0.0312, across: 0.983, up: 0.977 },
  // Low enough that its bands stay under the two endpapers.
  spine: { scale: 0.186, z: -0.078, x: -0.09, broad: 1.4 },
  /** The clasp falls this far, goes on round under the board, and draws in beneath it. */
  clasp: { fallen: 2, under: Math.PI, z: -0.09, in: 0.1 },
};
/** How far open the cover is while its face is still seen. */
const SEEN = 0.35;
/** Where the lamp stands while the cover swings. */
const SWEEP = { x: -0.6, y: 0.15, z: 0.5 };
/** The open book's room, as much of it as the leather sees (open.ts). */
const OPEN_ROOM = 1.4;
/** The light the wave takes with it, and the one that falls on the clasp after. */
const WAVE_LAMP = 0.5;
const CLASP_LAMP = 0.8;
/** How much of its fall the clasp makes where it is only unlatched. */
const UNLATCHED = 0.55;

const between = (from: number, to: number, share: number) => from * (1 - share) + to * share;
const eased = (share: number) => {
  const at = Math.min(1, Math.max(0, share));
  return at * at * (3 - 2 * at);
};

const goldTexture = (canvas: HTMLCanvasElement) => {
  const made = new CanvasTexture(canvas);
  made.anisotropy = 8;
  return made;
};

/** The wave's map holds moments and no picture: it is read as it is, and never shrunk. */
const waveTexture = (canvas: HTMLCanvasElement) => {
  const made = new CanvasTexture(canvas);
  made.colorSpace = NoColorSpace;
  made.generateMipmaps = false;
  made.minFilter = made.magFilter;
  return made;
};

/** The silk of the head bands, as in the open book: two turns of one colour, two of the other. */
function silk() {
  const made = new MeshStandardNodeMaterial({ roughness: 0.42 });
  const pale = color(colourOf("ivory").multiplyScalar(0.9));
  // The cord carries 34 turns (closed-model.ts), eight and a half pairs of pairs.
  made.colorNode = mix(color(colourOf("rubric")), pale, step(0.5, fract(uv().x.mul(8.5))));
  made.aoNode = float(0.7);
  return made;
}

/** Lets the page answer between two pieces of the building, so that none of them holds it long. */
export const breathe = () => new Promise<void>((resolve) => setTimeout(resolve));

export type ClosedStage = Awaited<ReturnType<typeof closedStage>>;

export async function closedStage(renderer: WebGPURenderer, skin: Skin) {
  const stage = new Stage();
  const camera = new PerspectiveCamera();
  aim(camera, closedFraming(framing()));

  // The sheet of gold: none yet. Its size never changes, so another takes its place.
  const none = document.createElement("canvas");
  none.width = none.height = 4;
  const context = none.getContext("2d")!;
  context.fillRect(0, 0, 4, 4);
  let sheet = goldTexture(none);
  const gold = texture(sheet);
  let waved = waveTexture(none);
  const wave = { map: texture(waved), at: uniform(2) };
  const strap = uniform(1);
  const release = { front: uniform(-1), blank: uniform(0) };
  const fore = BOOK.width;
  const half = BOOK.height / 2;
  const tooled = { sheet: gold, spine: SPINE_MIDDLE, bands: BANDS, clasp: UNDER_CLASP, strap, wave, release };
  const gilded = leather(colourOf, skin, { fore, half }, tooled);
  // Turned in over the head band, where little light reaches.
  const cap = leather(colourOf, skin, { fore, half });
  cap.aoNode = float(0.85);
  const materials = {
    gilded,
    cap,
    leather: leather(colourOf, skin, { fore, half }),
    gilt: gilt(colourOf, skin.mottle, [-BOOK.board, -BOOK.board - BOOK.block]),
    brass: brass(colourOf, skin.mottle),
    engraved: engraved(colourOf, skin.mottle),
    silk: silk(),
    // A shadow, not a surface: whatever light it took, it would show as a flat grey piece.
    hollow: new MeshBasicNodeMaterial({ color: colourOf("leather").multiplyScalar(0.35) }),
  };
  const making = closedBookInPieces(materials);
  let made = making.next();
  while (!made.done) {
    await breathe();
    made = making.next();
  }
  const book = made.value;

  // The book turns about its own middle.
  book.group.position.set(-PIVOT[0], -PIVOT[1], -PIVOT[2]);
  const held = new Stage();
  held.position.set(...PIVOT);
  held.add(book.group);
  stage.add(held);

  const margin = CLOSED_BOOK.frame;
  const across = (CLOSED_BOOK.width + margin.left + margin.right) / PAGE_WIDTH;
  const tall = (CLOSED_BOOK.height + margin.top + margin.bottom) / PAGE_WIDTH;
  const plane = new PlaneGeometry(across, tall);
  const shaded = uniform(1);
  const shadeOf = shade(colourOf, [BOOK.width / 2, BOOK.height / 2], shaded);
  const under = new Mesh(plane, shadeOf);
  under.position.set(BOOK.width / 2, 0, -BOOK.thickness - 0.002);
  stage.add(under);

  // The key hangs near enough that its light falls off across the cover, as a gallery lamp's does.
  const key = new PointLight(0xffffff, 8, 0, 2);
  key.position.set(BOOK.width / 2 - 0.75, 1.25, 1.55);
  const fill = new DirectionalLight(0xffffff, 0.5);
  // A small lamp that goes where the pointer goes, near the leather.
  const pointed = colourOf("white").lerp(colourOf("gold"), 0.3);
  const [molten, warm] = [colourOf("gold").lerp(colourOf("ochre"), 0.4), colourOf("white").lerp(colourOf("ochre"), 0.5)];
  const lamp = new PointLight(pointed, 0, 0, 2);
  lamp.position.set(BOOK.width / 2, 0, 0.55);
  // By night a low light from behind finds the spine's round and the head, so that the book
  // stands clear of the sky. It is light on the leather, not an outline drawn round it.
  const back = new DirectionalLight(0xffffff, 0);
  back.position.set(-2, 0.7, -1.8);
  // The open book's key (open.ts), which takes over as the book opens: dark while it is shut.
  const landing = new DirectionalLight(colourOf("white").lerp(colourOf("gold"), 0.12), 0);
  landing.position.set(-1.5, 1.9, 2.3);
  stage.add(key, fill, lamp, back, landing);
  // The book is lit by these wherever it stands, and by no light of a stage it is lent to.
  const own = lights([key, fill, lamp, back, landing]);
  const lit3d = [gilded, cap, materials.leather, materials.gilt, materials.brass, materials.engraved, materials.silk];
  for (const material of lit3d) material.lightsNode = own;
  /** How bright each is, in the theme in force, with the book shut. */
  const full = { key: 0, fill: 0, back: 0, room: 0 };
  const filled = new Color();

  const prefilter = new PMREMGenerator(renderer);
  let room: ReturnType<PMREMGenerator["fromEquirectangular"]> | null = null;

  /** `picture` is the room of the theme in force, where it was painted beforehand. */
  const theme = (picture = studio(colourOf, night())) => {
    const dark = night();
    room?.dispose();
    const made = prefilter.fromEquirectangular(picture);
    picture.dispose();
    room = made;
    full.room = dark ? 0.85 : 0.8;
    for (const material of lit3d) {
      material.envMap = made.texture;
      material.envMapIntensity = full.room;
    }
    key.color.copy(colourOf("white").lerp(colourOf("gold"), dark ? 0.16 : 0.1));
    key.intensity = full.key = dark ? 9.5 : 9;
    fill.color.copy(filled.copy(dark ? colourOf("dusk") : colourOf("ivory").lerp(colourOf("ochre"), 0.12)));
    fill.intensity = full.fill = dark ? 0.75 : 0.6;
    fill.position.set(...((dark ? [2.2, 0.5, 0.7] : [0.6, -1.8, 1]) as [number, number, number]));
    back.color.copy(colourOf("dusk").lerp(colourOf("white"), 0.35));
    back.intensity = full.back = dark ? 4.5 : 0.5;
    under.visible = !dark;
  };

  const turn = createFollower(WEIGHT);
  const glow = createFollower(LAMP);
  /** How bright the lamp is, 0 to 1. */
  const lit = createFollower(LAMP * 3);
  let swaying: number | null = null;
  let tilting = false;

  // Written anew in every frame, so that a frame makes nothing.
  const tilt = { x: 0, y: 0 };
  const swung = { x: 0, y: 0 };

  const pose = () => {
    tiltFor(turn, tilt);
    held.rotation.set(tilt.x, tilt.y, 0);
    lamp.position.x = BOOK.width / 2 + glow.x * 1.3;
    lamp.position.y = -glow.y * 1.3;
    lamp.intensity = lit.x * 0.42;
  };

  // ——— Lent to the open book's stage, to be opened or shut there ———

  const { cover, spine, back: rear, block, bands, clasp } = book.parts;
  /** What moves with the back board's depth, or the block's. */
  const boarded = [rear];
  const leafed = [block, bands];
  const lifted: Object3D[] = [held, under];
  /** The pose it was left in, which it leaves gently. */
  const left = { x: 0, y: 0, lampX: 0, lampY: 0, lamp: 0 };
  let lent = false;

  /** Its parts as far opened as these say, the camera's way counted in `arrived`. */
  const unfold = (open: number, turned: number, arrived: number) => {
    const to = eased(turned);
    cover.position.set(between(HINGE, OPENED.hinge.x, to), 0, between(-BOOK.board / 2, OPENED.hinge.z, to));
    cover.rotation.y = -Math.PI * open;
    cover.scale.z = between(1, OPENED.back.scale, to);

    const flat = eased((turned - 0.1) / 0.8);
    spine.position.set(between(0, OPENED.spine.x, flat), 0, between(0, OPENED.spine.z, flat));
    spine.scale.set(between(1, 1 + OPENED.spine.broad, flat), 1, between(1, OPENED.spine.scale, flat));

    const settled = eased(arrived);
    for (const part of boarded) {
      part.position.z = between(0, OPENED.back.z, settled);
      part.scale.z = between(1, OPENED.back.scale, settled);
    }
    for (const part of leafed) {
      part.position.z = between(0, OPENED.block.z, settled);
      part.scale.set(between(1, OPENED.block.across, settled), between(1, OPENED.block.up, settled), between(1, OPENED.block.scale, settled));
    }
  };

  /** The clasp falls, and then goes on round, under the board. */
  const fall = (fallen: number, arrived: number) => {
    const tucked = eased(arrived);
    const { fallen: most, under: round, z, in: inward } = OPENED.clasp;
    clasp.rotation.y = fallen * most + tucked * (round - most);
    clasp.position.set(CLASP.hinge.x - tucked * inward, 0, between(CLASP.hinge.z, z, tucked));
  };

  /**
   * Which of its parts are still seen, the rest being the open book's by now: the cover and the
   * spine; the back board and the block; the clasp.
   */
  const show = (front: boolean, boards: boolean, buckle: boolean) => {
    cover.visible = spine.visible = front;
    rear.visible = block.visible = bands.visible = boards;
    clasp.visible = buckle;
  };

  const movable = [key, lamp];
  /** Written anew in every frame of the new book's movement. */
  const stood = stance();

  /** Put straight at once: nothing of a movement is left. */
  const still = () => {
    swaying = null;
    tilting = false;
    turn.put(0, 0);
    glow.put(0, 0);
    lit.put(0, 0);
    pose();
  };

  return {
    stage,
    camera,
    /** The front board, which what is printed inside the cover moves with. */
    cover,
    /** Where the cover's hinge stands while the book is shut: its parts are placed from it. */
    hinge: { x: HINGE, z: -BOOK.board / 2 },

    /** The gilding's map (src/cover/gold.ts), or none. */
    waveMap(canvas: HTMLCanvasElement | null) {
      const next = waveTexture(canvas ?? none);
      wave.map.value = next;
      waved.dispose();
      waved = next;
    },

    /** Every texture the book is drawn with that may be new since the last frame. */
    textures: () => [sheet, waved],

    /** The tilt the book holds now. */
    tilted: () => ({ x: held.rotation.x, y: held.rotation.y }),

    /**
     * The book at a moment of the new book's movement (rising.ts), `from` the tilt it had as
     * that began: risen, its clasp fallen, the gold come loose as far as the front has gone,
     * and a warm light going with it.
     */
    rise(moment: Rising, from: { x: number; y: number }) {
      const { x, y, up, near } = stanceAt(moment, from, stood);
      held.rotation.set(x, y, 0);
      held.position.set(PIVOT[0], PIVOT[1] + up, PIVOT[2] + near);
      // Unlatched and standing off the fore-edge, not fallen as far as for an opening: the
      // book is not to be opened.
      fall(moment.clasp * UNLATCHED, 0);
      strap.value = strapShade(moment.clasp * UNLATCHED);
      release.front.value = moment.front;
      release.blank.value = moment.blank;
      lamp.color.copy(molten);
      lamp.distance = 1.3;
      lamp.position.set(BOOK.width * 0.4, (0.5 - Math.max(0, moment.front)) * BOOK.height, 0.55 + near);
      // Held further off than the wave's own, so that it warms the leather and makes no spot.
      lamp.intensity = WAVE_LAMP * 1.2 * moment.glow;
      // The book stands off the sheet by day: its shadow spreads and pales.
      shaded.value = 1 - 0.35 * moment.rise;
      under.scale.setScalar(1 + 0.05 * moment.rise);
      lamp.updateMatrixWorld();
    },

    /**
     * Back where it lay, its clasp locked. The gold that left stays gone until another sheet is
     * laid on it (`dress`).
     */
    unrise() {
      held.position.set(...PIVOT);
      fall(0, 0);
      strap.value = 1;
      lamp.color.copy(pointed);
      lamp.distance = 0;
      lamp.position.set(BOOK.width / 2, 0, 0.55);
      shaded.value = 1;
      under.scale.setScalar(1);
      still();
      lamp.updateMatrixWorld();
    },

    /** The book goes into the open book's stage, its pose as it was left. */
    lift(into: Stage) {
      if (lent) return;
      lent = true;
      into.add(...lifted);
      for (const thing of [...lifted, ...movable]) thing.position.z += CLOSED_Z;
      cover.traverse((thing) => void (thing.castShadow = true));
      left.x = held.rotation.x;
      left.y = held.rotation.y;
      left.lampX = lamp.position.x;
      left.lampY = lamp.position.y;
      left.lamp = lamp.intensity;
    },

    /**
     * The shut book at a moment of the movement, `time` milliseconds from its start, the
     * wave's head at `head` on the cover.
     */
    pose(moment: Moment, time: number, head: { x: number; y: number }, gilding: boolean) {
      const settled = eased(time / 450);
      held.rotation.set(left.x * (1 - settled), left.y * (1 - settled), 0);
      // A light goes with the wave's head, and is out again once the wave has passed.
      const share = gilding ? Math.min(1, moment.wave / 1.1) : 0;
      const pulse = share > 0 && share < 1 ? Math.sin(Math.PI * share) ** 0.5 : 0;
      lamp.position.x = between(left.lampX, head.x, settled);
      lamp.position.y = between(left.lampY, head.y, settled);
      lamp.position.z = between(0.55, 0.26, eased(pulse)) + CLOSED_Z;
      // Until the cover is past there, its face is seen and keeps the shut book's light, so
      // that the gold on it still flashes as it swings.
      const handed = eased(Math.max(0, moment.cover - SEEN) / (1 - SEEN));
      // The wave is a light of the gold's own, close over the leather; then the lamp goes to
      // the clasp, which would else be seen by the room's blue alone as it falls.
      const clasped = eased(moment.clasp);
      lamp.color.copy(pointed).lerp(molten, pulse);
      lamp.distance = pulse > 0 ? 1.1 : 0;
      lamp.position.x += (BOOK.width + 0.34 - lamp.position.x) * clasped;
      lamp.position.y += (CLASP.y + 0.24 - lamp.position.y) * clasped;
      lamp.position.z += (0.52 + CLOSED_Z - lamp.position.z) * clasped;
      // And on to the other side, where the gold on the swinging cover catches it.
      const caught = eased(Math.min(1, moment.cover / SEEN));
      lamp.position.x += (SWEEP.x - lamp.position.x) * caught;
      lamp.position.y += (SWEEP.y - lamp.position.y) * caught;
      lamp.position.z += (SWEEP.z + CLOSED_Z - lamp.position.z) * caught;
      lamp.intensity =
        (left.lamp * (1 - settled) + WAVE_LAMP * pulse * pulse + CLASP_LAMP * clasped * (1 + caught)) * (1 - handed);
      wave.at.value = gilding && moment.wave < 1.1 ? moment.wave : 2;
      strap.value = strapShade(clasped);
      fill.color.copy(filled).lerp(warm, clasped);

      // The room and the lights go over to the open book's as the cover does.
      key.intensity = full.key * (1 - handed);
      fill.intensity = full.fill * (1 - handed);
      // The light from behind goes as the clasp does: on what turns to face it, it would glare
      // white off the brass and sparkle off the grain of the leather.
      back.intensity = full.back * (1 - clasped * 0.85) * (1 - handed);
      landing.intensity = 2.6 * handed;
      for (const material of lit3d) material.envMapIntensity = between(full.room, OPEN_ROOM, handed);
      shaded.value = 1 - moment.leave;
      under.visible = !night() && moment.leave < 1;
      unfold(moment.cover, moment.cover, moment.camera);
      fall(moment.clasp, moment.camera);
      for (const light of [key, lamp, landing]) light.updateMatrixWorld();
    },

    show,

    /** Back in its own stage, shut, and as it was before it was lent. */
    settle() {
      if (!lent) return;
      lent = false;
      stage.add(...lifted);
      for (const thing of [...lifted, ...movable]) thing.position.z -= CLOSED_Z;
      cover.traverse((thing) => void (thing.castShadow = false));
      unfold(0, 0, 0);
      fall(0, 0);
      show(true, true, true);
      held.rotation.set(0, 0, 0);
      lamp.position.set(BOOK.width / 2, 0, 0.55);
      lamp.intensity = 0;
      lamp.distance = 0;
      lamp.color.copy(pointed);
      fill.color.copy(filled);
      wave.at.value = 2;
      strap.value = 1;
      key.intensity = full.key;
      fill.intensity = full.fill;
      back.intensity = full.back;
      landing.intensity = 0;
      for (const material of lit3d) material.envMapIntensity = full.room;
      shaded.value = 1;
      under.visible = !night();
      for (const light of [key, lamp, landing]) light.updateMatrixWorld();
    },

    dress(canvas: HTMLCanvasElement) {
      const next = goldTexture(canvas);
      gold.value = next;
      sheet.dispose();
      sheet = next;
      release.front.value = -1;
      release.blank.value = 0;
    },

    theme: () => theme(),

    /**
     * Lights the room and builds the programs of everything either theme shows, ahead of the
     * first frame, a piece at a time.
     */
    async compile() {
      // Painting the room, linking its first program, and filtering it each take the
      // processor a while: they stand apart, so that the page answers between.
      const dark = night();
      const picture = studio(colourOf, dark);
      await breathe();
      await prefilter.compileEquirectangularShader();
      await breathe();
      theme(night() === dark ? picture : undefined);
      await breathe();
      // The program that brings a frame to the screen is built by the first drawing, and where
      // programs are built one after the other it waits for all drawn before it: an empty
      // stage is drawn first, so that it waits for nothing.
      renderer.render(new Stage(), camera);
      under.visible = true;
      // One mesh at a time: each takes the processor a while to write its programs.
      const meshes: Object3D[] = [];
      stage.traverse((thing) => void ((thing as Mesh).isMesh && meshes.push(thing)));
      for (const mesh of meshes) {
        await breathe();
        await renderer.compileAsync(mesh, camera, stage);
      }
      under.visible = !night();
    },

    /** The pointer is here and the book holds still: only the light goes to it. */
    light({ x, y }: Toward) {
      tilting = false;
      swaying = null;
      turn.aim(0, 0);
      glow.aim(x, y);
      lit.aim(1, 0);
    },

    /** The pointer is here: the face turns a little toward it, and the light with it. */
    tilt({ x, y }: Toward) {
      tilting = true;
      swaying = null;
      turn.aim(x, y);
      glow.aim(x, y);
      lit.aim(0.5, 0);
    },

    sway() {
      tilting = true;
      swaying = 0;
    },

    /** One frame's worth of movement; false once nothing moves. */
    step(passed: number) {
      if (swaying !== null) {
        swaying += passed;
        sway(swaying / SWAY, swung);
        turn.aim(swung.x, swung.y);
        if (swaying >= SWAY) swaying = null;
      }
      turn.step(passed);
      glow.step(passed);
      lit.step(passed);
      pose();
      return swaying !== null || !turn.resting || !glow.resting || !lit.resting;
    },

    still,

    get tilting() {
      return tilting;
    },

    dispose() {
      book.dispose();
      plane.dispose();
      shadeOf.dispose();
      Object.values(materials).forEach((material) => material.dispose());
      sheet.dispose();
      waved.dispose();
      room?.dispose();
      prefilter.dispose();
    },
  };
}
