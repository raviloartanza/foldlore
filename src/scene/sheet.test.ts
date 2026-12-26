import { MeshBasicNodeMaterial, type Mesh } from "three/webgpu";
import { describe, expect, it } from "vitest";
import { foldFor, newFold, pathAt } from "./curl";
import { sheetMesh } from "./sheet";

const shape = { width: 1, height: 4 / 3, gutter: 0.03 };

/** The least and the greatest x of a face's points. */
const across = (face: Mesh) => {
  const at = face.geometry.getAttribute("position");
  const all = Array.from({ length: at.count }, (_, i) => at.getX(i));
  return [Math.min(...all), Math.max(...all)];
};
const close = (found: number[], wanted: number[]) => found.forEach((value, i) => expect(value).toBeCloseTo(wanted[i], 5));

describe("the sheet in the air", () => {
  it("lies on the right page before a turn and on the left one after it, both sides together", () => {
    const plain = new MeshBasicNodeMaterial();
    const leaf = sheetMesh(plain.clone(), plain.clone());
    const [front, back] = leaf.faces;
    expect(back.geometry).toBe(front.geometry);
    leaf.bend(shape, foldFor(shape, 0, { x: shape.gutter + shape.width, y: 0 }, newFold()));
    close(across(front), [shape.gutter, shape.gutter + shape.width]);
    leaf.bend(shape, foldFor(shape, 0, { x: -(shape.gutter + shape.width), y: 0 }, newFold()));
    close(across(front), [-(shape.gutter + shape.width), -shape.gutter]);
  });
});

describe("a leaf falling over, the air under it", () => {
  const across = 44;
  const leaf = () => {
    const plain = new MeshBasicNodeMaterial();
    return sheetMesh(plain.clone(), plain.clone(), [across, 30]);
  };
  const fold = (t: number) => foldFor(shape, 0, pathAt(shape, 0, t), newFold());
  /** The row at the page's foot (or `row` up), as points from the spine outward. */
  const row = (made: ReturnType<typeof leaf>, t: number, weight = 1, j = 15) => {
    made.bend(shape, fold(t), t, weight);
    const at = made.faces[0].geometry.getAttribute("position");
    return Array.from({ length: across + 1 }, (_, i) => {
      const n = j * (across + 1) + i;
      return [at.getX(n), at.getY(n), at.getZ(n)];
    });
  };
  /** How far over the stretch from point `i` stands: 0 flat to the right, pi flat to the left. */
  const stands = (points: number[][], i: number) =>
    Math.atan2(points[i + 1][2] - points[i][2], points[i + 1][0] - points[i][0]);

  it("lies flat on the right before and on the left after", () => {
    const made = leaf();
    for (const [t, side] of [
      [0, 1],
      [1, -1],
    ]) {
      const points = row(made, t);
      expect(points[0][0]).toBeCloseTo(side * shape.gutter, 5);
      expect(points[across][0]).toBeCloseTo(side * (shape.gutter + shape.width), 5);
      for (const [, , z] of points) expect(z).toBeCloseTo(0, 5);
    }
  });

  it("bends, its free edge coming down after the paper at the spine", () => {
    const made = leaf();
    for (const t of [0.3, 0.5, 0.75, 0.9]) {
      const points = row(made, t);
      for (let i = 1; i < across; i++) expect(stands(points, i)).toBeLessThanOrEqual(stands(points, i - 1) + 1e-6);
      expect(stands(points, 0)).toBeCloseTo(Math.PI * t, 1);
      expect(stands(points, 0) - stands(points, across - 1)).toBeGreaterThan(t > 0.8 ? 0.15 : 0.4);
      // Never below the pages.
      for (const [, , z] of points) expect(z).toBeGreaterThan(-1e-6);
    }
  });

  it("keeps the paper's width all the way", () => {
    const made = leaf();
    for (const t of [0.2, 0.6, 0.85]) {
      const points = row(made, t);
      let long = 0;
      for (let i = 1; i <= across; i++)
        long += Math.hypot(points[i][0] - points[i - 1][0], points[i][2] - points[i - 1][2]);
      expect(long).toBeCloseTo(shape.width, 3);
    }
  });

  it("goes a little ahead at its foot, where the hand took it", () => {
    const made = leaf();
    expect(stands(row(made, 0.6, 1, 0), 0)).toBeGreaterThan(stands(row(made, 0.6, 1, 30), 0));
  });

  it("is the turn by the corner until the fall takes over", () => {
    const made = leaf();
    made.bend(shape, fold(0.3));
    const plain = Array.from(made.faces[0].geometry.getAttribute("position").array);
    made.bend(shape, fold(0.3), 0.3, 0);
    expect(Array.from(made.faces[0].geometry.getAttribute("position").array)).toEqual(plain);
  });
});
