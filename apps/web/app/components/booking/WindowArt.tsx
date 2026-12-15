import type { CleanWindow } from "@/lib/booking/plan";

/**
 * Drawings of the four kinds of window the cleaning counts, as they look in
 * a German home: the white tilt-and-turn window with its sill, the balcony
 * door, the floor-to-ceiling glass front or sliding door, and the roof
 * window in the sloping ceiling. Files in /public, so each keeps its own
 * gradients and nothing clashes on the page.
 */
export function WindowArt({ kind, className }: { kind: CleanWindow; className?: string }) {
  return <img src={`/images/planner/windows/${kind}.svg`} alt="" aria-hidden="true" loading="lazy" className={className} />;
}
