/**
 * The canvas the living sky is drawn on (WebGL 2, no library). It takes its geometry from the
 * chart the page was served with, its place from where that chart lies, and its colours from
 * the styles; one frame is drawn from what it is told (sky.ts) and nothing else, so that the
 * same moment can be drawn again. Fetched after the first paint.
 */
import { CHART_BOX } from "./chart-box";
import { discOf, INKS, readChart } from "./disc";
import { DOT, grain, pack, STARS, stipple, STROKE, type Packed } from "./pack";
import { CUT_STARS, DOTS, FALL, LAY, MIST, STIPPLE, STROKES } from "./shaders";
import type { Frame, SkyCanvas, Told } from "./sky";
import { aFalling, angleOf, cloudsAt, falling, SHIFT, twoClouds } from "./time";

/** The mist's band on the plate, chart units: a great circle that passes by the pole, and its
    half breadth. On a wide window it crosses from the lower left to the upper right, behind the
    book; on a tall one it runs below the book, where the sky is seen. */
const BAND = {
  /** A point of its middle line, in the window's widths and heights, and by how much it rises. */
  wide: { x: 0.5, y: 0.5, rise: 0.8 },
  tall: { x: 0.5, y: 0.8, rise: 0.4 },
  radius: 4778,
  width: 270,
};
/** How fast the mist flows along itself, CSS px a second. */
const FLOW = 14;
/** The mist lies deeper than the lines: it shifts this far over the whole window, px. */
const MIST_SHIFT = 2;
/** Each step of quality: how much smaller than the canvas the mist is, and the most pixels to a CSS px. */
const STEPS = [
  { small: 4, ratio: 2 },
  { small: 6, ratio: 2 },
  { small: 6, ratio: 1.25 },
  { small: 8, ratio: 1 },
];
/** The most pixels the canvas is drawn at, for its memory's sake: a laptop, and a touch screen. */
const MOST = { fine: 2.9e6, touch: 1.7e6 };
/** Fine stars in the mist. */
const STIPPLED = { fine: 34_000, touch: 18_000 };
const GRAIN = 256;

/** How much of each is left behind the open book: lines half, mist three quarters, and the stars,
    by which the turning is seen first, a little more than the lines. */
const BEHIND = { lines: 1 / 2, mist: 3 / 4, stars: 0.6 };
const STARRY = new Set<string>(["star", "faint"]);

/** A pause, so that what is built does not hold up the page. */
const pause = (ms = 0) => new Promise((done) => setTimeout(done, ms));

type Program = { program: WebGLProgram; at: Record<string, WebGLUniformLocation | null> };

const SOURCES = { strokes: STROKES, dots: DOTS, stars: CUT_STARS, fall: FALL, mist: MIST, lay: LAY, stipple: STIPPLE };
type Name = keyof typeof SOURCES;

/** The compiled programs, waited for where the browser can compile beside the page. */
async function programs(gl: WebGL2RenderingContext) {
  const beside = gl.getExtension("KHR_parallel_shader_compile");
  const made = Object.entries(SOURCES).map(([name, source]) => {
    const program = gl.createProgram();
    for (const [type, text] of [
      [gl.VERTEX_SHADER, source.vertex],
      [gl.FRAGMENT_SHADER, source.fragment],
    ] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, text);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(program);
    return [name, program] as const;
  });
  if (beside)
    while (!gl.isContextLost() && !made.every(([, p]) => gl.getProgramParameter(p, beside.COMPLETION_STATUS_KHR)))
      await pause(8);
  const all = {} as Record<Name, Program>;
  for (const [name, program] of made) {
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
    const at: Program["at"] = {};
    for (let i = 0; i < gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS); i++) {
      const uniform = gl.getActiveUniform(program, i)!.name;
      at[uniform.replace("[0]", "")] = gl.getUniformLocation(program, uniform);
    }
    all[name as Name] = { program, at };
  }
  return all;
}

export async function makeCanvas(host: HTMLElement, told: Told): Promise<SkyCanvas | null> {
  // With forced colours the plate gives way to the system's ground (sky.css).
  if (matchMedia("(forced-colors: active)").matches) return null;
  const element = document.createElement("canvas");
  element.className = "sky-canvas";
  const context = element.getContext("webgl2", {
    alpha: true,
    premultipliedAlpha: true,
    antialias: false,
    depth: false,
    stencil: false,
    powerPreference: "low-power",
  });
  if (!context) return null;
  const gl = context;

  // ——— The chart's geometry ———

  const layers = () => [...host.querySelectorAll<SVGSVGElement>(".sky-depth:not(.sky-pages) > svg")];
  /** What the styles do to the drawing on a window of this shape: read again when it changes. */
  const shape = () =>
    [...host.querySelectorAll(".sky-depth:not(.sky-pages) :is(.quill, .fish, .lantern, .ph)")]
      .map((part) => {
        const style = getComputedStyle(part);
        return `${style.display}${style.transform}`;
      })
      .join();
  // Where React drew the page again, the chart comes a moment after it (plate.tsx).
  for (let wait = 0; wait < 100 && !layers().every((svg) => svg.firstChild); wait++) await pause(100);
  if (!layers().every((svg) => svg.firstChild)) return null;
  let shaped = shape();
  const marks = readChart(layers());
  await pause();
  let packed = pack(discOf(marks));
  await pause();

  // ——— The graphics ———

  const fine = matchMedia("(hover: hover) and (pointer: fine)").matches;
  const grains = grain(GRAIN);
  const stars = stipple(fine ? STIPPLED.fine : STIPPLED.touch);
  let level = 0;
  let made: Record<Name, Program>;
  let arrays: { strokes: WebGLVertexArrayObject; dots: WebGLVertexArrayObject; stars: WebGLVertexArrayObject; stipple: WebGLVertexArrayObject; none: WebGLVertexArrayObject };
  let buffers: WebGLBuffer[] = [];
  let grainTexture: WebGLTexture;
  let small: { frame: WebGLFramebuffer; texture: WebGLTexture; width: number; height: number };

  const buffer = (target: number, data: AllowSharedBufferSource) => {
    const one = gl.createBuffer();
    buffers.push(one);
    gl.bindBuffer(target, one);
    gl.bufferData(target, data, gl.STATIC_DRAW);
    return one;
  };
  const attribute = (at: number, size: number, stride: number, offset: number, divisor = 0) => {
    gl.enableVertexAttribArray(at);
    gl.vertexAttribPointer(at, size, gl.FLOAT, false, stride * 4, offset * 4);
    gl.vertexAttribDivisor(at, divisor);
  };
  const array = (fill: () => void) => {
    const one = gl.createVertexArray();
    gl.bindVertexArray(one);
    fill();
    gl.bindVertexArray(null);
    return one;
  };
  const geometry = (of: Packed) => {
    buffers.forEach((one) => gl.deleteBuffer(one));
    buffers = [];
    arrays = {
      strokes: array(() => {
        buffer(gl.ARRAY_BUFFER, of.vertices);
        attribute(0, 2, STROKE, 0);
        attribute(1, 2, STROKE, 2);
        attribute(2, 4, STROKE, 4);
        buffer(gl.ELEMENT_ARRAY_BUFFER, of.indices);
      }),
      dots: array(() => {
        buffer(gl.ARRAY_BUFFER, of.dots);
        attribute(0, 4, DOT, 0, 1);
        attribute(1, 2, DOT, 4, 1);
      }),
      stars: array(() => {
        buffer(gl.ARRAY_BUFFER, of.stars);
        attribute(0, 4, STARS, 0, 1);
        attribute(1, 4, STARS, 4, 1);
      }),
      stipple: array(() => {
        buffer(gl.ARRAY_BUFFER, stars);
        attribute(0, 3, 3, 0);
      }),
      none: gl.createVertexArray(),
    };
    gl.useProgram(made.stars.program);
    gl.uniform1fv(made.stars.at.u_rays, of.shapes.rays);
    gl.uniform1fv(made.stars.at.u_waist, of.shapes.waist);
    gl.uniform1fv(made.stars.at.u_points, of.shapes.points);
  };
  const texture = (wrap: number) => {
    const one = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, one);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    return one;
  };
  const build = async () => {
    const compiled = await programs(gl);
    if (!compiled) return false;
    made = compiled;
    geometry(packed);
    gl.activeTexture(gl.TEXTURE1);
    grainTexture = texture(gl.REPEAT);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, GRAIN, GRAIN, 0, gl.RGBA, gl.UNSIGNED_BYTE, grains);
    gl.activeTexture(gl.TEXTURE0);
    small = { frame: gl.createFramebuffer(), texture: texture(gl.CLAMP_TO_EDGE), width: 0, height: 0 };
    gl.useProgram(made.mist.program);
    gl.uniform1i(made.mist.at.u_grain, 1);
    return true;
  };
  if (!(await build())) return null;

  // ——— The colours ———

  const probe = document.createElement("span");
  probe.hidden = true;
  const swatch = document.createElement("canvas");
  swatch.width = swatch.height = 1;
  const paint = swatch.getContext("2d", { willReadFrequently: true });
  /** A colour of the styles, premultiplied: seen over black and over white. */
  const read = (name: string, into: Float32Array, at: number) => {
    probe.style.color = `var(${name})`;
    const value = getComputedStyle(probe).color;
    const over = (ground: string) => {
      paint!.fillStyle = ground;
      paint!.fillRect(0, 0, 1, 1);
      paint!.fillStyle = value;
      paint!.fillRect(0, 0, 1, 1);
      return paint!.getImageData(0, 0, 1, 1).data;
    };
    const black = over("#000");
    const white = over("#fff");
    for (let channel = 0; channel < 3; channel++) into[at + channel] = black[channel] / 255;
    into[at + 3] = 1 - (white[1] - black[1]) / 255;
  };
  const inks = new Float32Array(INKS.length * 4);
  /** The mist at its thinnest and thickest, the stippled stars, a cloud's shadow, a falling star,
      the mist's outline. */
  const tones = new Float32Array(6 * 4);
  let day = false;

  // ——— The place ———

  let width = 0;
  let height = 0;
  let ratio = 1;
  let scale = 0;
  /** The middle of the circle the band lies on, in the chart's units. */
  const middle = { x: 0, y: 0 };
  let originX = 0;
  let originY = 0;
  let stale = true;
  let drawn = 0;

  const layout = () => {
    host.append(probe);
    day = document.documentElement.dataset.theme === "light";
    INKS.forEach((ink, at) => read(`--sky-${ink}`, inks, at * 4));
    ["--sky-mist-deep", "--sky-mist", "--sky-stipple", "--sky-cloud", "--sky-fall", "--sky-mist-edge"].forEach(
      (name, at) => read(name, tones, at * 4),
    );
    probe.remove();

    if (shape() !== shaped) {
      shaped = shape();
      packed = pack(discOf(readChart(layers())));
      geometry(packed);
    }

    const from = host.getBoundingClientRect();
    const chart = layers()[0].getBoundingClientRect();
    width = from.width;
    height = from.height;
    const area = Math.max(1, width * height);
    ratio = Math.min(devicePixelRatio || 1, STEPS[level].ratio, Math.sqrt((fine ? MOST.fine : MOST.touch) / area));
    const across = Math.max(1, Math.round(width * ratio));
    const down = Math.max(1, Math.round(height * ratio));
    if (element.width !== across) element.width = across;
    if (element.height !== down) element.height = down;
    scale = chart.width / CHART_BOX.width;
    originX = chart.left - from.left - CHART_BOX.left * scale;
    originY = chart.top - from.top - CHART_BOX.top * scale;
    // The band rises to the right across the window, on a circle whose middle lies below it.
    const band = width < height ? BAND.tall : BAND.wide;
    const long = Math.hypot(width, band.rise * height);
    middle.x = (band.x * width - originX) / scale + ((band.rise * height) / long) * BAND.radius;
    middle.y = (band.y * height - originY) / scale + (width / long) * BAND.radius;

    const smallAcross = Math.ceil(across / STEPS[level].small);
    const smallDown = Math.ceil(down / STEPS[level].small);
    if (small.width !== smallAcross || small.height !== smallDown) {
      small.width = smallAcross;
      small.height = smallDown;
      gl.bindTexture(gl.TEXTURE_2D, small.texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, smallAcross, smallDown, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, small.frame);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, small.texture, 0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }
    stale = true;
  };

  // ——— One frame ———

  // Written over every frame, so that a frame makes nothing new.
  const turns = new Float32Array(6);
  const shifts = new Float32Array(6);
  const lit = new Float32Array(inks.length);
  const tone = new Float32Array(tones.length);
  const clouds = twoClouds();
  const cloudAt = new Float32Array(8);
  const star = aFalling();

  /** The uniforms every program that places the chart shares. */
  const place = (of: Program) => {
    gl.useProgram(of.program);
    gl.uniform2f(of.at.u_res, element.width, element.height);
    gl.uniform2f(of.at.u_origin, originX * ratio, originY * ratio);
    gl.uniform1f(of.at.u_scale, scale * ratio);
    gl.uniform1f(of.at.u_ratio, ratio);
    gl.uniform2fv(of.at.u_turn, turns);
    gl.uniform2fv(of.at.u_shift, shifts);
  };

  /** The uniforms the mist and its stars share. */
  const band = (of: Program, frame: Frame) => {
    gl.useProgram(of.program);
    gl.uniform2f(of.at.u_res, element.width, element.height);
    gl.uniform2f(of.at.u_origin, originX * ratio, originY * ratio);
    gl.uniform2f(of.at.u_shift, -frame.x * MIST_SHIFT * ratio, -frame.y * MIST_SHIFT * ratio);
    gl.uniform2f(of.at.u_centre, middle.x, middle.y);
    gl.uniform1f(of.at.u_scale, scale * ratio);
    gl.uniform1f(of.at.u_ratio, ratio);
    gl.uniform1f(of.at.u_time, frame.mist);
    gl.uniform1f(of.at.u_flow, FLOW / Math.max(0.05, scale) / BAND.radius);
    gl.uniform1f(of.at.u_radius, BAND.radius);
    gl.uniform1f(of.at.u_width, BAND.width);
  };

  const draw = (frame: Frame) => {
    if (gl.isContextLost() || !scale) return;
    for (let depth = 0; depth < 3; depth++) {
      const angle = angleOf(depth, frame.time);
      turns[depth * 2] = Math.cos(angle);
      turns[depth * 2 + 1] = Math.sin(angle);
      shifts[depth * 2] = -frame.x * SHIFT[depth] * ratio;
      shifts[depth * 2 + 1] = -frame.y * SHIFT[depth] * ratio;
    }
    const linesLeft = 1 - (1 - BEHIND.lines) * frame.dim;
    const starsLeft = 1 - (1 - BEHIND.stars) * frame.dim;
    const mistLeft = (1 - (1 - BEHIND.mist) * frame.dim) * frame.settled;
    for (let at = 0; at < inks.length; at++) lit[at] = inks[at] * (STARRY.has(INKS[at >> 2]) ? starsLeft : linesLeft);
    for (let at = 0; at < tones.length; at++) tone[at] = tones[at] * mistLeft;

    // The mist is drawn every other frame, and not at all while the book moves.
    if (stale || (!frame.busy && (drawn++ & 1) === 0)) {
      stale = false;
      gl.bindFramebuffer(gl.FRAMEBUFFER, small.frame);
      gl.viewport(0, 0, small.width, small.height);
      gl.disable(gl.BLEND);
      band(made.mist, frame);
      gl.uniform2f(made.mist.at.u_small, small.width, small.height);
      gl.uniform1f(made.mist.at.u_coarse, fine ? 1 : 1.25);
      gl.uniform1i(made.mist.at.u_day, day ? 1 : 0);
      if (day) {
        cloudsAt(frame.mist, width, height, clouds);
        for (let at = 0; at < 2; at++) {
          cloudAt[at * 4] = clouds[at].x * ratio;
          cloudAt[at * 4 + 1] = clouds[at].y * ratio;
          cloudAt[at * 4 + 2] = clouds[at].rx * ratio;
          cloudAt[at * 4 + 3] = clouds[at].ry * ratio;
        }
        gl.uniform4fv(made.mist.at.u_cloud, cloudAt);
      }
      gl.bindVertexArray(arrays.none);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }

    gl.viewport(0, 0, element.width, element.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    if (mistLeft > 0) {
      gl.useProgram(made.lay.program);
      gl.bindTexture(gl.TEXTURE_2D, small.texture);
      gl.uniform2f(made.lay.at.u_res, element.width, element.height);
      const deep = day ? 12 : 0;
      const high = day ? 12 : 4;
      gl.uniform4f(made.lay.at.u_deep, tone[deep], tone[deep + 1], tone[deep + 2], tone[deep + 3]);
      gl.uniform4f(made.lay.at.u_high, tone[high], tone[high + 1], tone[high + 2], tone[high + 3]);
      gl.uniform4f(made.lay.at.u_edge, tone[20], tone[21], tone[22], tone[23]);
      gl.uniform1f(made.lay.at.u_ratio, ratio);
      gl.bindVertexArray(arrays.none);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      if (!day) {
        band(made.stipple, frame);
        // The window's middle as the middle of the band's circle sees it.
        const across = (width / 2 - originX) / scale - middle.x;
        const down = (height / 2 - originY) / scale - middle.y;
        const long = Math.min(2 * Math.PI, (Math.hypot(width, height) / scale + 4 * BAND.width) / BAND.radius);
        gl.uniform2f(made.stipple.at.u_arc, Math.atan2(down, across) - long / 2, long);
        gl.uniform4f(made.stipple.at.u_color, tone[8], tone[9], tone[10], tone[11]);
        gl.bindVertexArray(arrays.stipple);
        gl.drawArrays(gl.POINTS, 0, stars.length / 3);
      }
    }

    place(made.strokes);
    gl.uniform4fv(made.strokes.at.u_ink, lit);
    gl.bindVertexArray(arrays.strokes);
    gl.drawElements(gl.TRIANGLES, packed.indices.length, gl.UNSIGNED_INT, 0);

    const twinkles = day ? 0 : 0.3 * frame.settled;
    place(made.dots);
    gl.uniform4fv(made.dots.at.u_ink, lit);
    gl.uniform1f(made.dots.at.u_time, frame.time);
    gl.uniform1f(made.dots.at.u_twinkle, twinkles);
    gl.bindVertexArray(arrays.dots);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, packed.dots.length / DOT);

    place(made.stars);
    gl.uniform4fv(made.stars.at.u_ink, lit);
    gl.uniform1f(made.stars.at.u_time, frame.time);
    gl.uniform1f(made.stars.at.u_twinkle, twinkles);
    gl.bindVertexArray(arrays.stars);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, packed.stars.length / STARS);

    if (frame.fall && falling(frame.fall, frame.time, star)) {
      gl.useProgram(made.fall.program);
      gl.uniform2f(made.fall.at.u_res, element.width, element.height);
      gl.uniform2f(made.fall.at.u_from, star.tailX * ratio, star.tailY * ratio);
      gl.uniform2f(made.fall.at.u_to, star.headX * ratio, star.headY * ratio);
      gl.uniform1f(made.fall.at.u_ratio, ratio);
      gl.uniform1f(made.fall.at.u_strength, star.strength);
      gl.uniform4f(made.fall.at.u_color, tones[16], tones[17], tones[18], tones[19]);
      gl.bindVertexArray(arrays.none);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    gl.bindVertexArray(null);
  };

  // ——— The graphics taken away, and given back ———

  const lost = (event: Event) => {
    event.preventDefault();
    told.lost();
  };
  const restored = () =>
    void build().then((built) => {
      if (!built) return;
      layout();
      told.restored();
    });
  element.addEventListener("webglcontextlost", lost);
  element.addEventListener("webglcontextrestored", restored);

  layout();

  return {
    element,
    size: () => ({ width, height }),
    layout,
    draw,
    lower() {
      if (level === STEPS.length - 1) return false;
      level++;
      layout();
      return true;
    },
    dispose() {
      element.removeEventListener("webglcontextlost", lost);
      element.removeEventListener("webglcontextrestored", restored);
      gl.deleteTexture(grainTexture);
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    },
  };
}
