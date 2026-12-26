/**
 * The quality steps of the scene (docs/ARCHITECTURE.md, Quality steps): pixel ratio first,
 * then the shadow map, then the number of flecks; and the judging of frames that chooses among
 * them.
 */
export type Quality = {
  /** The most device pixels drawn for each CSS pixel. */
  ratio: number;
  /** The side of the shadow map. */
  shadow: number;
  /** The share of a movement's flecks that fly. */
  flecks: number;
};

export const QUALITY: readonly Quality[] = [
  { ratio: 2, shadow: 2048, flecks: 1 },
  { ratio: 1.5, shadow: 2048, flecks: 1 },
  { ratio: 1, shadow: 2048, flecks: 1 },
  { ratio: 1, shadow: 1024, flecks: 1 },
  { ratio: 1, shadow: 512, flecks: 1 },
  { ratio: 1, shadow: 512, flecks: 0.5 },
];

/** The device pixels drawn for each CSS pixel at a step, on a device with `device` of them. */
export const ratioAt = (step: number, device: number) => Math.min(device, QUALITY[step].ratio);

/** The time a frame may take: the frame rates of the workspace STACK.md, 60 on a laptop and 30 below. */
const budgetFor = (width: number) => (width >= 1024 ? 1000 / 60 : 1000 / 30);

/** A frame this slow, in milliseconds, means a device far under the bar. */
const HOPELESS = 100;
/** A stretch of frames is judged once it holds this many and this long, so that a stall or two in it say little. */
const FRAMES = 10;
const STRETCH = 600;
/** The frames left out after something unsettles the drawing: its buffers or programs are being made. */
const SETTLE = 4;

export type Judge = ReturnType<typeof createJudge>;

/**
 * What the frames of the scene's movements say of the step the device can hold. It steps down
 * where most of a stretch does not hold its frame rate. Where a stretch had clear room to
 * spare, one sharper step is tried; a step that was reached so and lost is not tried again, so
 * that quality never swings back and forth. A step changes only between movements (`take`).
 */
export function createJudge() {
  let step = 0;
  /** The step the scene draws at; until it takes up the judged one, no frame says anything. */
  let taken = 0;
  /** The sharpest step still allowed, and the steps reached by trying, one bit each. */
  let floor = 0;
  let tried = 0;
  /** A sharper step is to be tried at the next rest. */
  let due = false;
  let skip = 0;
  let pace: number | null = null;
  let [frames, total, slow, tight, hopeless] = [0, 0, 0, 0, 0];

  const clear = () => {
    [frames, total, slow, tight, hopeless] = [0, 0, 0, 0, 0];
  };
  const down = (to: number) => {
    // A step that was tried and is given up stays given up.
    if (tried & (1 << step)) floor = step + 1;
    step = to;
    due = false;
  };

  return {
    /** A frame of a steady movement, `elapsed` ms after the one before it, on a window this wide. */
    frame(elapsed: number, width: number) {
      if (step !== taken) return;
      if (skip > 0) return void (skip -= 1);
      const budget = budgetFor(width);
      // Room to spare: well within the time, or, where a 60 Hz screen allows no sooner a
      // frame, no refresh of it missed.
      const spare = Math.max(budget * 0.75, Math.min(1000 / 60, budget) * 1.2);
      frames += 1;
      total += elapsed;
      if (elapsed > budget * 1.3) slow += 1;
      if (elapsed > spare) tight += 1;
      if (elapsed > HOPELESS) hopeless += 1;
      if (frames < FRAMES || total < STRETCH) return;

      pace = total / frames;
      const last = QUALITY.length - 1;
      if (step < last && hopeless * 2 > frames) down(last);
      else if (step < last && slow * 3 > frames) down(step + 1);
      else due = step > floor && tight * 10 <= frames;
      clear();
    },

    /** What comes next is no steady movement: loading, building, or a change of size. */
    unsettle() {
      skip = SETTLE;
    },

    /** Nothing moves: the step to draw at from here on, a sharper one that is due taken on trial. */
    take() {
      if (due) {
        step -= 1;
        tried |= 1 << step;
        due = false;
      }
      if (step !== taken) {
        taken = step;
        clear();
        skip = SETTLE;
      }
      return step;
    },

    /** How long a frame of late took, in milliseconds; none yet. */
    pace: () => pace,
  };
}
