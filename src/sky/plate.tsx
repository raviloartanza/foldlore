"use client";

/**
 * The chart of the first paint (DESIGN.md, Theme and Art Direction): three depths of it, the
 * light round the book, the plate's neatline, and the empty layer the page stars are put in.
 * The drawing is in the server's HTML and nowhere else: not in the scripts, and not a second
 * time in the data React takes over the page with.
 */
import { useEffect, useRef } from "react";
import { CHART } from "@/sky/drawing";
import { CHART_BOX } from "./chart-box";

const VIEW = `${CHART_BOX.left} ${CHART_BOX.top} ${CHART_BOX.width} ${CHART_BOX.height}`;

/** How far each depth moves as the pointer crosses the window, in CSS pixels (Effects). */
const DEPTHS = [
  { depth: 4, name: "far" },
  { depth: 10, name: "middle" },
  { depth: 22, name: "near" },
] as const;

export function SkyPlate() {
  const plate = useRef<(SVGSVGElement | null)[]>([]);

  // Where React had to draw the page again from nothing, the chart is not in it: fetched then.
  useEffect(() => {
    if (plate.current.every((chart) => chart?.firstChild)) return;
    void import("./chart-data").then((all) =>
      DEPTHS.forEach(({ name }, at) => {
        const chart = plate.current[at];
        // A constant of ours, written by scripts/draw-chart.mts.
        if (chart && !chart.firstChild) chart.innerHTML = all.CHART[name];
      }),
    );
  }, []);

  return (
    <>
      {/* The table behind the open book: under the lines, which step back on it. */}
      <div className="sky-dim" />
      {DEPTHS.map(({ depth, name }, at) => (
        <div key={depth} className="sky-depth" data-depth={depth}>
          {/* A constant of ours, written by scripts/draw-chart.mts. */}
          <svg
            ref={(chart) => void (plate.current[at] = chart)}
            className="sky-chart"
            viewBox={VIEW}
            focusable="false"
            suppressHydrationWarning
            dangerouslySetInnerHTML={{ __html: CHART[name] }}
          />
        </div>
      ))}
      <div className="sky-quiet" />
      <div className="sky-frame" />
      {/* Filled by the script of the first paint and by the sky: React leaves it be. */}
      <div className="sky-depth sky-pages" data-depth="10">
        <svg className="sky-chart" viewBox={VIEW} focusable="false" suppressHydrationWarning dangerouslySetInnerHTML={{ __html: "" }} />
      </div>
    </>
  );
}
