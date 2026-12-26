/**
 * The table the open book lies on. The page's own ground and the living sky show there, so all
 * that is drawn of it is the shade that falls on it.
 */
import { Mesh, PlaneGeometry, ShadowNodeMaterial, type Light } from "three/webgpu";
import { lights } from "three/tsl";
import { colourOf } from "./tokens";

const DEPTH = -0.056;
/** How much a shadow takes of the ground under it: more of a dark ground than of ivory. */
const SHADE = { night: 0.4, day: 0.22 };

/** `sun` is the one light whose shade it takes: the lamp in the gap is not one (light.ts). */
export function tableSheet(sun: Light) {
  const material = new ShadowNodeMaterial({ depthWrite: false });
  // A shadow-only surface takes all of another light's map as shade, also beyond its reach.
  material.lightsNode = lights([sun]);
  const strength = () => {
    const ground = colourOf("surface-dim");
    return ground.r + ground.g + ground.b < 0.3 ? SHADE.night : SHADE.day;
  };
  let most = 0;
  let shown = 0;
  const theme = () => {
    material.color.copy(colourOf("black"));
    most = strength();
    material.opacity = most * shown;
  };
  theme();
  const geometry = new PlaneGeometry(24, 24);
  const mesh = new Mesh(geometry, material);
  mesh.position.z = DEPTH;
  mesh.receiveShadow = true;
  // Behind everything that is clear, or the shade on it would be drawn over by it.
  mesh.renderOrder = -1;

  return {
    mesh,
    /** How much of the table is there, 0 to 1. */
    fade(amount: number) {
      shown = amount;
      material.opacity = most * amount;
      mesh.visible = amount > 0;
    },
    /** The shade takes the theme mode's strength. */
    theme,
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}
