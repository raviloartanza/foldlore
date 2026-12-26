"use client";

import Pause from "lucide-react/icons/pause";
import Play from "lucide-react/icons/play";
import { useSyncExternalStore } from "react";
import { setSkyStill, skyStill, watchSkyStill } from "./sky-still";

const onTheServer = () => false;

/**
 * The control that holds the sky still (PRD FR-48): a round button in the corner of the sky,
 * on a phone a line in the menu beside the theme mode. Where the sky stands of itself (reduced
 * motion, no WebGL 2) the styles leave it out.
 */
export function SkyHoldControl({ inMenu = false }: { inMenu?: boolean }) {
  const still = useSyncExternalStore(watchSkyStill, skyStill, onTheServer);
  const says = still ? "Let the sky move" : "Hold the sky still";
  return (
    <button
      type="button"
      className={inMenu ? "sky-hold sky-hold-line" : "sky-hold sky-hold-round"}
      aria-label={inMenu ? undefined : says}
      title={inMenu ? undefined : says}
      data-keep-clear={inMenu ? undefined : true}
      onClick={() => setSkyStill(!still)}
    >
      {/* Both marks: the styles show the right one before the page is taken over. */}
      <Pause className="sky-hold-pause" size={18} strokeWidth={1.75} aria-hidden="true" />
      <Play className="sky-hold-play" size={18} strokeWidth={1.75} aria-hidden="true" />
      {inMenu ? says : null}
    </button>
  );
}
