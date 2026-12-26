/**
 * The light that comes from between the pages as the book opens (DESIGN.md, Effects: Light
 * from the pages): on a laptop a lamp in the gap, whose shadow the lifting leaves throw, a
 * sheet of its light on the pages, and another on the sky round the book; on a tablet and a
 * phone the one sheet on the pages, which reaches past the fore edge onto the sky. No fog and
 * no bloom: the sheets are flat gradients.
 */
import { Mesh, MeshBasicNodeMaterial, PlaneGeometry, SpotLight, type Color } from "three/webgpu";
import { float, length, mix, smoothstep, uniform, uv, vec2 } from "three/tsl";
import { HEIGHT } from "./binding";
import { colourOf } from "./tokens";
import { BOOK } from "./view";

/** How broad the sheet of light on the pages is, from the channel outward: a little past the fore edge. */
const SPILL = 1.16;
/** How far its light reaches to either side of where it is brightest. */
const REACH = 0.62;
/** How far toward the fore edge the light on the sky starts. */
const GAP = 1;
/** The lamp's strength at the light's height. */
const LAMP = 0.9;
/** The sheet of light on the sky: far past the window, so that no edge of it is ever seen. */
const SKY = { width: 16, height: 10 };
/** Half the breadth and height of the oval round the book in which the sky is lit. */
const OVAL = { x: 2.3, y: 1.48 };
/** How far behind the pages that sheet lies: beyond the clasp's strap, which swings well back. */
const BEHIND = 0.6;

const night = () => document.documentElement.dataset.theme !== "light";

/**
 * Where the light on the pages is brightest, in page widths from the channel, with the cover
 * `opened` this far (0 to 1): just past the cover's edge, where the page under it can be seen,
 * and along the channel once the cover is past upright.
 */
export const gapAt = (opened: number) => Math.min(1, Math.max(0, BOOK.width * Math.cos(Math.PI * opened)));

/** The lamp in the gap: made with the stage, so that its programs are, and dark until called. */
export function gapLamp() {
  // It stands over the right-hand page and looks across to the board as that swings, so that
  // the page under it gets no bright spot of its own.
  const lamp = new SpotLight(0xffffff, 0, 0, 0.9, 1, 2);
  lamp.position.set(0.55, -0.1, 0.36);
  lamp.target.position.set(-0.4, 0.05, 0.3);
  lamp.castShadow = true;
  lamp.shadow.mapSize.setScalar(512);
  lamp.shadow.camera.near = 0.04;
  lamp.shadow.camera.far = 2.5;
  lamp.shadow.radius = 6;
  lamp.shadow.bias = -0.0005;
  lamp.shadow.normalBias = 0.01;
  // Its shadow is drawn only while it shines.
  lamp.shadow.autoUpdate = false;
  lamp.shadow.needsUpdate = true;
  return lamp;
}

/** A sheet of light: `amount` of it shows, where its falloff says. */
function sheet(width: number, height: number, shape: (colour: ReturnType<typeof uniform<"color", Color>>) => void) {
  const material = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
  const colour = uniform(colourOf("gold")) as ReturnType<typeof uniform<"color", Color>>;
  shape(colour);
  const geometry = new PlaneGeometry(width, height);
  const mesh = new Mesh(geometry, material);
  mesh.visible = false;
  return { mesh, material, geometry, colour };
}

export function glowSheets(laptop: boolean) {
  const amount = uniform(0);
  const day = uniform(0);

  // On the pages: the whole of them warmed, and brightest where the light comes out, all down
  // the page, as light from a binding lies and no spot does.
  const pages = sheet(SPILL, HEIGHT * 1.06, () => {});
  const edge = uniform(1);
  const at = uv();
  const along = at.x.mul(SPILL);
  const out = float(1).sub(smoothstep(0, REACH, along.sub(edge).abs()));
  const wash = float(1).sub(smoothstep(0, SPILL, along)).mul(0.32);
  // It ends in nothing on every side but the channel, or the sheet itself would be seen.
  const rim = float(1).sub(smoothstep(0.98, SPILL, along));
  const within = float(1).sub(smoothstep(0.36, 0.5, at.y.sub(0.5).abs())).mul(rim);
  pages.material.colorNode = pages.colour;
  pages.material.opacityNode = out.mul(out).mul(0.68).add(wash).mul(within).mul(amount).mul(mix(float(0.74), float(0.96), day));
  pages.mesh.position.set(SPILL / 2, 0, 0.0022);

  // Round the book, on the sky: a warm breath of light. Ivory cannot be made much lighter, so by
  // day the surround sinks as well, and the breath is seen against it.
  const sky = laptop ? sheet(SKY.width, SKY.height, () => {}) : null;
  const dusk = uniform(colourOf("leather"));
  if (sky) {
    const far = length(at.sub(vec2(0.5, 0.5)).mul(vec2(SKY.width / OVAL.x, SKY.height / OVAL.y)));
    const breath = float(1).sub(smoothstep(0, 1, far));
    const sunk = smoothstep(0.34, 1.05, far);
    const lit = breath.mul(breath).mul(mix(float(0.5), float(0.85), day));
    sky.material.colorNode = mix(sky.colour, dusk, sunk.mul(day));
    sky.material.opacityNode = lit.add(sunk.mul(0.46).mul(day)).mul(amount);
    sky.mesh.position.set(0.1, 0, -BEHIND);
  }

  const theme = () => {
    const dark = night();
    day.value = dark ? 0 : 1;
    // Warm enough to be seen on ivory, which a pale gold is not. By day it is warmer and
    // stronger still: a tablet and a phone have no surround of their own to set it off.
    pages.colour.value.copy(dark ? colourOf("gold").lerp(colourOf("ochre"), 0.35) : colourOf("gold").lerp(colourOf("ochre"), 0.5));
    // Candle light on the night sky: the warmer of the two golds, or it turns olive on blue. On
    // the day's ivory it has to be paler than the paper to read as light and not as a stain.
    sky?.colour.value.copy(dark ? colourOf("ochre") : colourOf("gold").lerp(colourOf("white"), 0.55));
    dusk.value.copy(colourOf("leather").lerp(colourOf("ochre"), 0.4));
  };
  theme();

  const meshes = [pages.mesh, ...(sky ? [sky.mesh] : [])];

  return {
    meshes,
    /**
     * How bright the light is, 0 to 1, and the lamp with it. It comes out of the gap: while
     * the cover is still nearly shut, the light lies toward the fore edge.
     */
    set(glow: number, lamp: SpotLight | null, opened = 1) {
      amount.value = glow;
      edge.value = gapAt(opened);
      if (sky) sky.mesh.position.x = 0.1 + GAP * (1 - opened);
      for (const mesh of meshes) mesh.visible = glow > 0.002;
      if (lamp) {
        lamp.intensity = glow * LAMP;
        lamp.shadow.autoUpdate = glow > 0.002;
      }
    },
    theme,
    dispose() {
      for (const part of [pages, sky]) {
        part?.geometry.dispose();
        part?.material.dispose();
      }
    },
  };
}
