/**
 * Whether the sky is held still (DESIGN.md, "Hold the sky still"), remembered across visits.
 * <html> says it, and the sky reads it there (src/sky/sky.ts).
 */
export const SKY_STILL_KEY = "asterism.skyStill";
const STILL = "data-sky-still";

// It also runs as source text in <head>, before the first paint (skyStillScript), so it takes
// everything it needs as arguments.
function applySkyStill(key: string, attribute: string) {
  try {
    if (localStorage.getItem(key)) document.documentElement.setAttribute(attribute, "");
  } catch {
    // The browser refuses storage: the sky moves.
  }
}

/** The inline script that runs before the first paint. */
export function skyStillScript(): string {
  return `(${applySkyStill})(${JSON.stringify(SKY_STILL_KEY)}, ${JSON.stringify(STILL)})`;
}

export const skyStill = () => document.documentElement.hasAttribute(STILL);

export function setSkyStill(still: boolean) {
  document.documentElement.toggleAttribute(STILL, still);
  try {
    if (still) localStorage.setItem(SKY_STILL_KEY, "1");
    else localStorage.removeItem(SKY_STILL_KEY);
  } catch {
    // Not remembered, but so for this visit.
  }
}

/** Tells when it changes, by either control. */
export function watchSkyStill(told: () => void) {
  const watch = new MutationObserver(told);
  watch.observe(document.documentElement, { attributes: true, attributeFilter: [STILL] });
  return () => watch.disconnect();
}
