/**
 * The goatskin of the book, closed and open (DESIGN.md, Effects: Leather, Gold foil). One
 * material: the skin's grain and pores from the tiles made in code (grain.ts), its dye uneven,
 * darker in the joints and beside the bands, worn paler on corners and edges, smoother where a
 * hand holds it. Each point of a surface carries where it lies on the unrolled leather, in
 * scene units, and everything here is told by that. Where a sheet of gold is given, foil and
 * pressure are laid on the front board and the spine from it (src/cover/gold.ts).
 */
import {
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  MeshStandardNodeMaterial,
  RepeatWrapping,
  type Color,
  type Node,
  type Texture,
  type TextureNode,
  type UniformNode,
} from "three/webgpu";
import {
  abs,
  clamp,
  float,
  length,
  max,
  min,
  mix,
  neutralToneMapping,
  normalMap,
  output,
  select,
  sign,
  sin,
  smoothstep,
  texture,
  uv,
  vec2,
  vec3,
  vec4,
} from "three/tsl";
import { CLOSED_BOOK } from "@/book/closed-book";
import { PAGE_WIDTH } from "@/book/types";
import type { Tiles } from "./grain.worker";
import { RELEASE } from "./rising";

type Colour = (name: string) => Color;

/** How broad one repeat of the grain lies on the skin, in scene units. */
const TILE = 0.3;
/**
 * The least of its own colour that foil is seen in. Foil shows the room, and tilted to a dark
 * part of it would be lost against the skin; the title keeps 3:1 against it in every light.
 */
const KEPT = 0.38;
/** How far from a band's middle the line tooled beside it runs, in scene units. */
const FILLET = 0.031;

const tileOf = (data: Uint8Array<ArrayBuffer>, size: number) => {
  const made = new DataTexture(data, size, size);
  made.wrapS = made.wrapT = RepeatWrapping;
  made.magFilter = LinearFilter;
  made.minFilter = LinearMipmapLinearFilter;
  made.generateMipmaps = true;
  made.anisotropy = 8;
  made.needsUpdate = true;
  return made;
};

export type Skin = { grain: Texture; mottle: Texture };

export function skinOf({ grain, mottle, size, mottleSize }: Tiles): Skin & { dispose(): void } {
  const made = { grain: tileOf(grain, size), mottle: tileOf(mottle, mottleSize) };
  return { ...made, dispose: () => Object.values(made).forEach((one) => one.dispose()) };
}

/** Where a piece of leather ends: the fore edge and half its height, in scene units. */
export type Reach = { fore: number; half: number };

/** What the closed book's leather is told besides: its gold, and its joint and bands. */
export type Tooled = {
  /**
   * The sheet of gold, once over `CLOSED_BOOK.sheet`: metal in red, pressure in green. Another
   * may take its place by giving this node another picture.
   */
  sheet: TextureNode;
  /** Where the spine's true middle lies, and the bands' places up the book (closed-model.ts). */
  spine: number;
  bands: readonly number[];
  /** Where the clasp's brass lies on the front board, out to the fore edge. */
  clasp: { from: number; y: number; half: number };
  /** How much of the shade under that brass is there: none once the strap has left the board. */
  strap: UniformNode<"float", number>;
  /**
   * The gilding (src/cover/gold.ts, `drawWave`): in red when the wave comes to each part of the
   * figure, in green the thread that lies there until it does; and how far the wave has come,
   * past 1 once every part is foil.
   */
  wave: { map: TextureNode; at: UniformNode<"float", number> };
  /**
   * The new book's movement (rising.ts): how far down the cover the gold has come loose, -1
   * while none has; and how far the pressing has gone over to the blank cover's, which the sheet
   * then holds in blue (src/cover/gold.ts, `drawLeaving`).
   */
  release: { front: UniformNode<"float", number>; blank: UniformNode<"float", number> };
};

const units = (length_: number) => length_ / PAGE_WIDTH;
/** From 0 at `from` to 1 at `to`, whichever of them is the greater. */
const ramp = (from: number, to: number, value: Node<"float">) =>
  from < to ? smoothstep(from, to, value) : float(1).sub(smoothstep(to, from, value));

export function leather(colour: Colour, skin: Skin, { fore, half }: Reach, tooled?: Tooled) {
  const material = new MeshStandardNodeMaterial();
  const at = uv();
  const mottle = texture(skin.mottle, at.mul(1.13));
  // The tile's repeats are bent out of step, so that no pebble comes back in its place.
  const grain = texture(skin.grain, at.div(TILE).add(mottle.rg.sub(0.5).mul(0.16)));
  const broad = texture(skin.mottle, at.mul(0.79).add(vec2(0.37, 0.11)));
  const height = grain.b;

  // ——— Where hands have been ———

  const across = float(fore).sub(abs(at.x));
  const up = float(half).sub(abs(at.y));
  const edge = min(across, up);
  const corner = length(vec2(across, up));
  const hand = ramp(0.46, 0.04, length(vec2(at.x.sub(fore - 0.03), at.y.add(half * 0.34))));
  const uneven = broad.r.sub(0.5).mul(2.2).add(mottle.b.sub(0.5).mul(1.1)).add(1);
  let wear: Node<"float"> = ramp(0.03, -0.002, edge)
    .mul(0.56)
    .add(ramp(0.17, 0.012, corner).mul(0.92))
    .add(hand.mul(0.22));

  // ——— Where the light does not reach ———

  let shade: Node<"float"> = float(1);
  let lines: Node<"float"> = float(0);
  /** The foil's own colour, under which it is never seen (`KEPT`). */
  let kept: Node<"vec3"> | null = null;
  /** What the gilding's wave, or gold coming loose, adds over the lit surface. */
  let lit: { thread: Node<"float">; blaze: Node<"float"> } | null = null;
  if (tooled) {
    const joint = units(CLOSED_BOOK.spine.joint[0] + CLOSED_BOOK.spine.joint[1]) / 2;
    shade = shade.sub(ramp(0.026, 0.002, abs(at.x.sub(joint))).mul(0.42));
    // The spine lies left of the joint: its bands are rubbed on their crowns, dark beside them.
    const onSpine = ramp(joint - 0.012, joint - 0.03, at.x);
    for (const band of tooled.bands) {
      const off = abs(at.y.sub(band));
      // The light is from above: the flank under a band lies in its shade.
      const below = select(at.y.lessThan(band), float(0.52), float(0.2));
      shade = shade.sub(ramp(0.015, 0, abs(off.sub(0.022))).mul(onSpine).mul(below));
      wear = wear.add(ramp(0.014, 0.002, off).mul(onSpine).mul(0.66));
      // A line tooled blind along each side of the band.
      const out = off.sub(FILLET);
      const tooledLine = ramp(0.0046, 0.001, abs(out)).mul(onSpine);
      shade = shade.sub(tooledLine.mul(0.3));
      // Its two walls: the depth's slope, up the book.
      lines = lines.add(out.mul(tooledLine).mul(sign(at.y.sub(band))).mul(150));
    }
    wear = wear.add(ramp(0.075, 0.008, up).mul(onSpine).mul(0.5));
    // The brass stands off the board and keeps the light from it, most below and to the right.
    const { from, y, half: across } = tooled.clasp;
    const under = vec2(at.x.sub(0.006), at.y.add(0.008));
    const off = vec2(max(float(from).sub(under.x), 0), max(abs(under.y.sub(y)).sub(across * 0.72), 0));
    shade = shade.sub(ramp(0.026, 0, length(off)).mul(0.6).mul(tooled.strap));
  }
  // A few long faint scuffs, from shelves and sleeves.
  const scuff = texture(skin.mottle, vec2(at.x.add(at.y.mul(0.6)).mul(0.9), at.y.sub(at.x.mul(0.6)).mul(9)));
  wear = clamp(wear.mul(uneven).add(ramp(0.72, 0.82, scuff.b).mul(0.2)), 0, 1);
  // The crowns of the grain are rubbed first.
  const rubbed = wear.mul(height.mul(0.75).add(0.3)).clamp(0, 1);

  // ——— The dyed skin ———

  const dye = colour("leather");
  const pale = dye.clone().multiplyScalar(2.3).lerp(colour("ochre"), 0.16);
  const tone = broad.g
    .sub(0.5)
    .mul(0.5)
    .add(mottle.g.sub(0.5).mul(0.22))
    .add(1);
  const creased = mix(float(0.66), float(1.1), smoothstep(0.08, 0.86, height));
  const hide = mix(vec3(dye.r, dye.g, dye.b).mul(tone).mul(creased), vec3(pale.r, pale.g, pale.b).mul(creased), rubbed)
    .mul(hand.mul(-0.07).add(1))
    .mul(shade);
  const soft = clamp(
    float(0.55)
      .sub(hand.mul(0.17))
      .sub(rubbed.mul(0.08))
      .add(float(1).sub(height).mul(0.14))
      .add(broad.b.sub(0.5).mul(0.16)),
    0.34,
    0.82,
  );
  // In places the grain is all but burnished flat, in others it stands high.
  const stands = broad.r.sub(0.5).mul(1.3).add(1);
  const lean = grain.rg.mul(2).sub(1).mul(mix(float(0.66), float(0.4), wear)).mul(stands);

  if (!tooled) {
    material.colorNode = vec4(hide, 1);
    material.roughnessNode = soft;
    material.normalNode = normalMap(vec3(lean.mul(0.5).add(0.5), 1));
  } else {
    const { sheet } = CLOSED_BOOK;
    const joint = units(CLOSED_BOOK.spine.joint[0]);
    const spine = at.x.lessThan(joint);
    const x = select(
      spine,
      float((sheet.spine.x + sheet.spine.width / 2) / PAGE_WIDTH).add(at.x.sub(tooled.spine)),
      at.x,
    )
      .mul(PAGE_WIDTH / sheet.width);
    const where = vec2(x, at.y.add(half).mul(PAGE_WIDTH / sheet.height));
    // What has gone round an edge of the board is past the sheet's part for it. Nothing is
    // pressed where the reading jumps from the spine's part to the front's: a pixel astride
    // the jump reads the whole sheet's mean, a thin dashed line of dull gold.
    const onBoard = select(spine, float(1), ramp(fore + 0.001, fore - 0.001, at.x))
      .mul(ramp(-0.001, 0.001, up))
      .mul(ramp(0.002, 0.005, abs(at.x.sub(joint))));
    const drawn = tooled.sheet.sample(where);
    // Where the figure lies the foil and its pressure wait for the wave.
    const waved = tooled.wave.map.sample(where);
    const part = smoothstep(0.004, 0.012, waved.r);
    const passed = tooled.wave.at.sub(waved.r);
    const laidDown = mix(float(1), smoothstep(-0.03, 0.015, passed), part);
    const thread = waved.g.mul(float(1).sub(laidDown)).mul(onBoard);
    // The head of the wave: a band of light where it stands.
    const head = part.mul(smoothstep(0.075, 0, abs(passed.sub(0.005)))).mul(onBoard);
    // A new book: where the front has passed, the old gold has left the leather. It burns
    // bright for a moment as it comes loose.
    const [a, b, c, d] = RELEASE.waves;
    const px = where.x.mul(sheet.width);
    const py = float(1).sub(where.y).mul(sheet.height);
    const release = clamp(py.div(CLOSED_BOOK.height), 0, 1)
      .mul(RELEASE.down)
      .add(float(1).sub(clamp(px.div(CLOSED_BOOK.width), 0, 1)).mul(RELEASE.across))
      .add(sin(px.mul(a).add(py.mul(b))).mul(sin(py.mul(d).add(px.mul(c)))).mul(RELEASE.ripple));
    const past = tooled.release.front.sub(release);
    const held = float(1).sub(smoothstep(-0.012, 0.012, past));
    const loosening = smoothstep(0.075, 0, abs(past.add(0.012))).mul(drawn.r).mul(onBoard);
    const metal = drawn.r.mul(onBoard).mul(laidDown).mul(held);
    // On the gold and the thread only: on the skin the lamp that follows the wave shines, and
    // a light of its own there would show the edge of the wave's map round every star.
    const headed = head.mul(drawn.r.add(waved.g.mul(0.35)).clamp(0, 1));
    lit = { thread, blaze: headed.mul(headed).mul(0.75).add(loosening.mul(0.85)) };

    // The stamp's walls: the slope of its depth, a few page units either way.
    const near = 2.2;
    const depthOf = (at_: Node<"vec4">) => mix(at_.g, at_.b, tooled.release.blank);
    const depth = (dx: number, dy: number) => depthOf(drawn.sample(where.add(vec2(dx / sheet.width, dy / sheet.height))));
    const slope = vec2(depth(near, 0).sub(depth(-near, 0)), depth(0, near).sub(depth(0, -near)))
      .mul(0.0034 / (2 * units(near)))
      .mul(onBoard)
      .mul(laidDown);

    // Small gaps where the leaf did not take, and has since worn.
    const gap = ramp(0.66, 0.86, grain.a.mul(0.55).add(mottle.b.mul(0.55)));
    const foil = metal.mul(float(1).sub(gap.mul(0.8))).mul(ramp(0.04, 0.2, height).mul(0.35).add(0.65));
    const gold = colour("gold");
    const laid = vec3(gold.r, gold.g, gold.b)
      .mul(height.mul(0.12).add(0.95))
      .mul(broad.r.sub(0.5).mul(0.16).add(1));

    material.colorNode = vec4(mix(hide.mul(float(1).sub(depthOf(drawn).mul(onBoard).mul(laidDown).mul(0.3))), laid, foil), 1);
    material.metalnessNode = foil;
    kept = laid.mul(foil).mul(KEPT);
    material.roughnessNode = mix(
      // In the joint no light comes clean enough to shine, and a sharp line there would crawl.
      soft.add(ramp(0.9, 0.6, shade).mul(0.4)),
      clamp(float(0.22).add(broad.r.mul(0.11)).add(grain.a.mul(0.09)), 0.22, 0.38),
      foil,
    );
    // Foil pressed into the skin lies flatter than the skin round it.
    const bent = lean.mul(mix(float(1), float(0.42), metal)).add(slope).add(vec2(0, lines));
    material.normalNode = normalMap(vec3(bent.mul(0.5).add(0.5), 1));
  }
  material.aoNode = max(shade, 0.3);
  const mapped = neutralToneMapping(output.rgb, float(1)) as unknown as Node<"vec3">;
  const seen = kept ? max(mapped, kept) : mapped;
  if (lit) {
    // The thread as the drawing lays it, in its own colour whatever the light; and the light
    // of the wave on the thread and the gold under its head, or of gold coming loose.
    const lay = colour("brass").clone().lerp(colour("silver"), 0.38);
    const blaze = colour("gold").clone().lerp(colour("white"), 0.55);
    const strung = mix(seen, vec3(lay.r, lay.g, lay.b), lit.thread);
    material.outputNode = vec4(strung.add(vec3(blaze.r, blaze.g, blaze.b).mul(lit.blaze)), 1);
  } else {
    material.outputNode = vec4(seen, 1);
  }
  return material;
}
