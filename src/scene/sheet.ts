/** The bending 3D page: one grid of points, a picture on each side of it. */
import { BackSide, BufferAttribute, BufferGeometry, DoubleSide, DynamicDrawUsage, Mesh, type Material } from "three/webgpu";
import { bendPoint, newBent, type Fold, type Sheet } from "./curl";

const ACROSS = 72;
const UP = 56;
/** A falling leaf: how far its free edge is behind the spine at half way, radians. */
const LAG = 1.05;
/** How the lag is shared out along its width: most of it toward the free edge. */
const SPREAD = 1.6;
/** By so much of a turn its foot goes ahead of its head: the free edge falls aslant. */
const AHEAD = 0.15;
/** The head, further from the hand, trails more than the foot: by this share of the lag. */
const TRAILS = 0.6;

/** `ACROSS` and `UP` are fine enough for a turn held in the hand; a passing leaf needs fewer. */
export function sheetMesh(front: Material, back: Material, [across, up]: readonly [number, number] = [ACROSS, UP]) {
  const points = (across + 1) * (up + 1);
  const geometry = new BufferGeometry();
  const position = new BufferAttribute(new Float32Array(points * 3), 3).setUsage(DynamicDrawUsage);
  const normal = new BufferAttribute(new Float32Array(points * 3), 3).setUsage(DynamicDrawUsage);
  const curl = new BufferAttribute(new Float32Array(points * 2), 2).setUsage(DynamicDrawUsage);
  const uv = new BufferAttribute(new Float32Array(points * 2), 2);
  const index: number[] = [];
  for (let j = 0; j <= up; j++) {
    for (let i = 0; i <= across; i++) uv.setXY(j * (across + 1) + i, i / across, j / up);
  }
  for (let j = 0; j < up; j++) {
    for (let i = 0; i < across; i++) {
      const a = j * (across + 1) + i;
      const b = a + across + 1;
      index.push(a, a + 1, b + 1, a, b + 1, b);
    }
  }
  geometry.setIndex(index);
  geometry.setAttribute("position", position);
  geometry.setAttribute("normal", normal);
  geometry.setAttribute("curl", curl);
  geometry.setAttribute("uv", uv);

  // Both sides lie on the pages at the ends of a turn, and win over them there.
  for (const material of [front, back]) {
    material.polygonOffset = true;
    material.polygonOffsetFactor = -2;
    material.polygonOffsetUnits = -4;
    material.shadowSide = DoubleSide;
  }
  back.side = BackSide;

  const faces = [new Mesh(geometry, front), new Mesh(geometry, back)];
  for (const face of faces) {
    face.frustumCulled = false;
    face.receiveShadow = true;
  }
  faces[0].castShadow = true;

  const bent = newBent();

  /**
   * Puts every point where the fold has it. Allocates nothing. With `falls` above 0 the
   * paper gives way, by that share, to a leaf falling over at `turned` of its way: the air
   * holds it up, so its free edge comes down after the paper at the spine, and it keeps its
   * length all the while.
   */
  const bend = (sheet: Sheet, fold: Fold, turned = 0, falls = 0) => {
    const reach = sheet.gutter + sheet.width;
    const step = sheet.width / across;
    const air = Math.sin(Math.PI * turned);
    for (let j = 0; j <= up; j++) {
      const y = (sheet.height * j) / up;
      const over = Math.PI * Math.min(1, Math.max(0, turned + AHEAD * (0.5 - j / up) * air));
      const lag = LAG * (1 + TRAILS * (j / up - 0.5)) * Math.sin(over);
      /** How far over the paper stands at `u` from the spine. */
      const stands = (u: number) => Math.max(0, over - lag * (u / reach) ** SPREAD);
      let x = 0;
      let z = 0;
      for (let i = 0; i <= across; i++) {
        const at = j * (across + 1) + i;
        const u = sheet.gutter + step * i;
        bendPoint(fold, u, y, bent);
        // Rolled right over, the paper lies on itself: a hair above, so they do not mix.
        const lift = bent.round === 1 ? 0.0015 * fold.strength : 0;
        if (falls <= 0) {
          position.setXYZ(at, bent.x, bent.y, bent.z + lift);
          normal.setXYZ(at, bent.nx, bent.ny, bent.nz);
          curl.setXY(at, bent.round, fold.strength);
          continue;
        }
        const angle = stands(i ? u - step / 2 : u);
        const long = i ? step : sheet.gutter;
        x += long * Math.cos(angle);
        z += long * Math.sin(angle);
        const held = 1 - falls;
        const here = stands(u);
        position.setXYZ(at, bent.x * held + x * falls, bent.y * held + y * falls, (bent.z + lift) * held + z * falls);
        const nx = bent.nx * held - Math.sin(here) * falls;
        const ny = bent.ny * held;
        const nz = bent.nz * held + Math.cos(here) * falls;
        const size = Math.hypot(nx, ny, nz) || 1;
        normal.setXYZ(at, nx / size, ny / size, nz / size);
        // The shade of a roll goes as the roll does.
        curl.setXY(at, bent.round, fold.strength * held);
      }
    }
    position.needsUpdate = normal.needsUpdate = curl.needsUpdate = true;
  };

  return { faces, bend, dispose: () => geometry.dispose() };
}
