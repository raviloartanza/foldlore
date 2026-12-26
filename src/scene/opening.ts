/**
 * The opening of the book as one timeline with one clock (docs/ARCHITECTURE.md, Motion): the
 * gilding, then the clasp, then the cover with its leaves, its light and the camera, then the
 * hand-over to the flat pages. Every value is a function of the time alone, so that the
 * movement can be placed at any moment, cut short, or played backwards. No Three.js and no
 * page, so that it is tested by itself.
 */
import { gsap } from "gsap";

/** Where every part of the movement stands. All 0 to 1, but the wave runs a little past 1. */
export type Moment = {
  /** How much of the figure the gilding's wave has passed. */
  wave: number;
  /** The clasp, from shut to fallen open. */
  clasp: number;
  /** The cover, from shut to lying flat. */
  cover: number;
  /** The camera, from where the closed book is seen to straight down. */
  camera: number;
  /** How far the first leaf has turned over. */
  turned: number;
  /** How far the second leaf is lifted: it falls back. */
  lift: number;
  /** The light from between the pages. */
  glow: number;
  /** The table and the interface of the open book. */
  arrive: number;
  /** What stood round the closed book, going. */
  leave: number;
  /** The pages from lit to their exact colours. */
  exact: number;
  /** The sky behind, from the closed book's to the open one's: dimmer and slower. */
  dim: number;
};

export type Times = {
  gilding: number;
  clasp: number;
  /** The clasp and the cover together. */
  cover: number;
  handover: number;
  /** A closing, from the flat pages to the shut clasp. */
  closing: number;
};

type Ease = (share: number) => number;
export type Curves = { clasp: Ease; cover: Ease; camera: Ease };

export type Score = ReturnType<typeof openingScore>;
export type Way = "open" | "close";

/** A short breath on the gold before the clasp gives. */
const BREATH = 80;
/** How far past the last star the wave runs, so that the last of the foil is wholly laid. */
const PAST = 1.1;
/** How high the second leaf goes, as a share of a whole turn. */
const LIFT = 0.24;
const waved: Ease = (share) => 1 - (1 - share) ** 1.5;
const straight: Ease = (share) => share;
const soft: Ease = (share) => share * share * (3 - 2 * share);

/** When the wave is at a share of the figure's length, in milliseconds from the first star. */
export const reachedAt = (share: number, gilding: number) => gilding * (1 - (1 - share / PAST) ** (1 / 1.5));

export function openingScore(times: Times, curves: Curves = { clasp: straight, cover: straight, camera: straight }) {
  /** The clasp starts to give: from here on a book that has its gold opens. */
  const clasp = times.gilding + BREATH;
  const arrives = clasp + times.cover;
  const total = arrives + times.handover;
  /** A moment within the clasp and cover, by the share of their time. */
  const within = (share: number) => clasp + share * times.cover;

  const state: Moment = { wave: 0, clasp: 0, cover: 0, camera: 0, turned: 0, lift: 0, glow: 0, arrive: 0, leave: 0, exact: 0, dim: 0 };
  // GSAP keeps its own things on what it moves: the moment that is handed out stays plain.
  const out: Moment = { ...state };
  const keys = Object.keys(out) as (keyof Moment)[];
  const timeline = gsap.timeline({ paused: true });
  const move = (key: keyof Moment, from: number, to: number, start: number, end: number, ease: Ease) =>
    timeline.fromTo(
      state,
      { [key]: from },
      { [key]: to, duration: (end - start) / 1000, ease, immediateRender: false, lazy: false },
      start / 1000,
    );

  /** The cover stirs as the clasp gives way, and lands before the camera arrives. */
  const [opens, lands] = [within(0.12), within(0.91)];
  const peak = opens + (lands - opens) / 3;

  move("wave", 0, PAST, 0, times.gilding, waved);
  move("clasp", 0, 1, clasp, clasp + times.clasp, curves.clasp);
  move("leave", 0, 1, clasp, within(0.33), soft);
  move("dim", 0, 1, clasp, arrives, soft);
  move("cover", 0, 1, opens, lands, curves.cover);
  move("glow", 0, 1, opens, peak, soft);
  move("glow", 1, 0, peak, arrives, soft);
  move("camera", 0, 1, within(0.23), arrives, curves.camera);
  move("turned", 0, 1, within(0.37), within(0.98), curves.cover);
  const [rises, falls] = [within(0.43), within(0.96)];
  move("lift", 0, LIFT, rises, (rises + falls) / 2, soft);
  move("lift", LIFT, 0, (rises + falls) / 2, falls, soft);
  move("arrive", 0, 1, within(0.57), arrives, soft);
  move("exact", 0, 1, arrives, total, straight);

  return {
    total,
    clasp,
    closing: times.closing,
    /** The movement as it stands `ms` after its start. The one object is written each time. */
    at(ms: number): Moment {
      timeline.time(Math.min(total, Math.max(0, ms)) / 1000, true);
      for (let i = 0; i < keys.length; i++) out[keys[i]] = state[keys[i]];
      return out;
    },
  };
}

/**
 * How much faster a closing sets off than it lands. Run backwards, the opening begins with its
 * own long, still tail: at an even pace a closing would seem not to have begun.
 */
const EAGER = 3;

/** The longest a single frame may stand for: a gap longer than this is a tab put aside. */
const LONGEST = 1000;

/** How long a movement takes to run on to its end once the visitor asks to be there. */
const HURRY = 440;
/**
 * The longest a single frame may stand for while it hurries, a frame at thirty a second: what
 * a longer gap would pass over is part of what is to be seen.
 */
const HURRIED = 34;

/**
 * One playing of the score, by the clock of whoever steps it. Opening goes to the open book;
 * closing comes back a little sooner and ends at the shut book, which keeps its gold. Asked
 * to hurry, it runs on to its end quickly and passes through all that lies between.
 */
export function createRun(score: Score, way: Way, { gilded }: { gilded: boolean }) {
  let going = way;
  let time = way === "close" ? score.total : gilded ? score.clasp : 0;
  const span = score.total - score.clasp;
  const end = () => (going === "open" ? score.total : score.clasp);

  /** The timeline's milliseconds in one of the clock's, as it goes now. */
  const speed = () => {
    if (going === "open" || time < score.clasp) return 1;
    // A closing's pace falls off with the way it has come, and the whole way takes `closing`.
    const left = EAGER / (EAGER - 1) - (score.total - time) / span;
    return (Math.log(EAGER) / score.closing) * left * span;
  };

  /** The hurry: from where, how long, how much of it is gone, and the speed it set off with. */
  let rush: { from: number; length: number; spent: number; setOff: number } | null = null;
  const hurry = () => {
    const far = end() - time;
    if (rush || !far) return;
    const length = Math.min(HURRY, Math.abs(far));
    // No more than three times the way itself, or it would run past its end and come back.
    rush = { from: time, length, spent: 0, setOff: Math.sign(far) * Math.min(speed() * length, 3 * Math.abs(far)) };
  };

  return {
    get time() {
      return time;
    },
    get way() {
      return going;
    },
    get done() {
      return time === end();
    },
    step(since: number) {
      if (rush) {
        rush.spent = Math.min(rush.length, rush.spent + Math.min(HURRIED, since));
        const share = rush.spent / rush.length;
        // A cubic from the speed it had to a standstill at the end.
        const eased = (end() - rush.from) * soft(share) + rush.setOff * share * (1 - share) ** 2;
        time = share < 1 ? rush.from + eased : end();
        return;
      }
      const passed = Math.min(LONGEST, since);
      if (going === "open") time = Math.min(score.total, time + passed);
      else time = Math.max(score.clasp, time - passed * speed());
    },
    /** The visitor wants to be there: the rest goes by quickly, and nothing of it is left out. */
    hurry,
    /** Ends it at once: the same state as the movement run out. */
    finish() {
      time = end();
    },
    /**
     * Goes the other way from where it stands, at that way's own pace. The gilding, once
     * begun, is not taken back: turned round during it, it is run out quickly.
     */
    turn(next: Way) {
      going = next;
      rush = null;
      if (next === "close" && time < score.clasp) hurry();
    },
  };
}
