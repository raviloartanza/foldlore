/**
 * What flies in the new book's movement (rising.ts): the scraps of leaf that lift off where the
 * foil lay, crumpled and torn so that their facets flash one after another as they turn, and the
 * points of light they go out as among the stars. Two instanced meshes over the closed book;
 * nothing is made while they fly.
 */
import {
  BufferGeometry,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshBasicNodeMaterial,
  Quaternion,
  Vector3,
} from "three/webgpu";
import { abs, dot, mix, normalize, normalWorld, pow, smoothstep, uniform, vec3, vec4 } from "three/tsl";
import { CLOSED_BOOK } from "@/book/closed-book";
import { createRisingFlecks, risingPose, spotsOf, type RisingScore, type Sky } from "./rising";
import { seeded } from "./textures";
import { colourOf } from "./tokens";

/**
 * A scrap of leaf, in scene units, about a fortieth of a page long: at places along it, how far
 * its torn edges reach above and below, and how far it is creased out of its plane there.
 */
const TORN = [
  { along: -0.0145, above: 0.0012, below: -0.001, crease: 0.0024 },
  { along: -0.0078, above: 0.0086, below: -0.0052, crease: -0.0022 },
  { along: 0.0004, above: 0.0046, below: -0.0084, crease: 0.003 },
  { along: 0.0079, above: 0.0071, below: -0.0031, crease: -0.0018 },
  { along: 0.0142, above: 0.0004, below: -0.0014, crease: 0.0014 },
];
/** Of so many scraps one ends as a star: of more where many fly. */
const STARS = { many: 5, few: 3 };
/** Where few fly, on a small window, each is larger. */
const GROWN = { many: 1, few: 1.25 };
/** A point of light: four rays, as long as this, and as thin at the waist. */
const RAY = 0.038;
const WAIST = 0.09;

/** A torn strip folded to and fro: a few broad faces, each catching the light in its own time. */
function scrap() {
  const above = (at: (typeof TORN)[number]) => [at.along, at.above, at.crease];
  // The lower edge is creased the other way and less, which twists every face out of true.
  const below = (at: (typeof TORN)[number]) => [at.along, at.below, -0.5 * at.crease];
  const at = TORN.slice(1).flatMap((to, i) => {
    const from = TORN[i];
    return [below(from), below(to), above(to), below(from), above(to), above(from)].flat();
  });
  const made = new BufferGeometry();
  made.setAttribute("position", new Float32BufferAttribute(at, 3));
  made.computeVertexNormals();
  return made;
}

/** A four-rayed star of one unit, as the sky's brightest are drawn. */
function ray() {
  const at: number[] = [];
  const point = (i: number) => {
    const turn = (i * Math.PI) / 4;
    const reach = i % 2 ? WAIST : i % 4 ? 0.72 : 1;
    return [Math.sin(turn) * reach, Math.cos(turn) * reach, 0];
  };
  for (let i = 0; i < 8; i++) at.push(0, 0, 0, ...point(i + 1), ...point(i));
  const made = new BufferGeometry();
  made.setAttribute("position", new Float32BufferAttribute(at, 3));
  made.computeVertexNormals();
  return made;
}

const night = () => document.documentElement.dataset.theme !== "light";

export function createRenewal() {
  const few = window.innerWidth < 1024;
  const count = few ? 80 : 200;

  // Leaf is so thin and bright that its own colour is what is seen: dull, lit, or flashing,
  // by the way each facet faces.
  const tones = { dull: uniform(new Color()), gold: uniform(new Color()), flash: uniform(new Color()) };
  const leaf = new MeshBasicNodeMaterial({ side: DoubleSide });
  const faces = normalize(normalWorld);
  /** Halfway between the key, high on the left, and the eye (flecks.ts). */
  const flashes = pow(abs(dot(faces, normalize(vec3(-0.15, 0.35, 0.92)))), 16);
  const lit = smoothstep(0.15, 0.95, abs(dot(faces, normalize(vec3(-0.55, 0.75, 0.36)))));
  leaf.colorNode = vec4(mix(mix(tones.dull, tones.gold, lit), tones.flash, flashes), 1);
  const star = uniform(new Color());
  const light = new MeshBasicNodeMaterial({ side: DoubleSide });
  light.colorNode = vec4(star, 1);

  const [scraps, stars] = [new InstancedMesh(scrap(), leaf, count), new InstancedMesh(ray(), light, count)];
  const meshes = [scraps, stars];
  // Each scrap a little warmer or paler than the next, as leaf from one book of it is.
  const random = seeded(17);
  const shade = new Color();
  for (let i = 0; i < count; i++) {
    const bright = 0.82 + random() * 0.36;
    scraps.setColorAt(i, shade.setRGB(bright, bright * (0.94 + random() * 0.1), bright * (0.85 + random() * 0.25)));
  }
  for (const mesh of meshes) mesh.frustumCulled = false;

  const theme = () => {
    const dark = night();
    const gold = colourOf("gold");
    tones.dull.value.copy(colourOf("brass")).multiplyScalar(dark ? 0.55 : 0.42);
    tones.gold.value.copy(gold).multiplyScalar(dark ? 1.05 : 0.82).lerp(colourOf("brass"), dark ? 0 : 0.35);
    // By day a flash near white would be lost in the ivory: it stays a gold.
    tones.flash.value.copy(gold).lerp(colourOf("white"), dark ? 0.55 : 0.2).multiplyScalar(dark ? 1.7 : 1.15);
    // On the ivory chart a star is a point of brass; on the night's plate, of light.
    if (dark) star.value.copy(gold).lerp(colourOf("white"), 0.3).multiplyScalar(1.5);
    else star.value.copy(colourOf("brass")).lerp(gold, 0.3);
  };
  theme();

  let flecks: ReturnType<typeof createRisingFlecks> | null = null;
  const pose = risingPose();
  const [placed, turned, sized, spot, axis] = [new Matrix4(), new Quaternion(), new Vector3(), new Vector3(), new Vector3()];
  const none = new Matrix4().makeScale(0, 0, 0);
  const facing = new Quaternion();

  return {
    meshes,

    /**
     * Lays out one new book's flight: from the foil of the sheet (cover/gold.ts) into what the
     * window shows of the sky, with `share` of the flecks (quality.ts).
     */
    set(sheet: HTMLCanvasElement, sky: Sky, score: RisingScore, from: { x: number; y: number }, share: number) {
      // A quarter of the front board's size is fine enough to find foil by.
      const small = document.createElement("canvas");
      small.width = Math.round(CLOSED_BOOK.width / 4);
      small.height = Math.round(CLOSED_BOOK.height / 4);
      const context = small.getContext("2d", { willReadFrequently: true })!;
      const k = sheet.width / CLOSED_BOOK.sheet.width;
      context.drawImage(sheet, 0, 0, CLOSED_BOOK.width * k, CLOSED_BOOK.height * k, 0, 0, small.width, small.height);
      const { data } = context.getImageData(0, 0, small.width, small.height);
      const flying = Math.round(count * share);
      const spots = spotsOf(data, small.width, CLOSED_BOOK.width / small.width, flying);
      flecks = createRisingFlecks(spots, sky, score, from);
      for (const mesh of meshes) {
        mesh.count = flying;
        for (let i = 0; i < count; i++) mesh.setMatrixAt(i, none);
      }
    },

    /** Each scrap, and each point of light, where the time has it. */
    pose(ms: number) {
      if (!flecks) return;
      for (let i = 0; i < flecks.count; i++) {
        if (!flecks.place(i, ms, pose)) {
          scraps.setMatrixAt(i, none);
          stars.setMatrixAt(i, none);
          continue;
        }
        spot.set(pose.x, pose.y, pose.z);
        turned.setFromAxisAngle(axis.set(pose.ax, pose.ay, pose.az), pose.angle);
        // No two are torn alike: one long and thin, the next short and broad.
        const grown = few ? GROWN.few : GROWN.many;
        const [size, long] = [grown * pose.scale * (1 - 0.7 * pose.glint), 0.6 + ((i * 7) % 11) / 11];
        scraps.setMatrixAt(i, placed.compose(spot, turned, sized.set(size * long, size / Math.sqrt(long), size)));
        // Some end as stars, the large scraps as the brighter ones.
        const shines = i % (few ? STARS.few : STARS.many) ? 0 : pose.glint * pose.scale ** 1.4;
        stars.setMatrixAt(i, shines ? placed.compose(spot, facing, sized.setScalar(RAY * shines)) : none);
      }
      for (const mesh of meshes) mesh.instanceMatrix.needsUpdate = true;
    },

    theme,

    dispose() {
      for (const mesh of meshes) {
        mesh.geometry.dispose();
        mesh.dispose();
      }
      leaf.dispose();
      light.dispose();
    },
  };
}
