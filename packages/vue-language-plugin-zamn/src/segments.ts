// Positions in the HTML that `compileForTooling` writes, moved back onto the
// zamn template.
import type { Segment } from "zamn";

/**
 * The offset in the template for an offset in the HTML. An offset that falls
 * between segments belongs to the end of the segment before it. Where a
 * segment starts exactly at the offset, `"start"` (for where something
 * begins) takes that segment, and `"end"` (for where something ends) the one
 * before it.
 * @param segments ordered by generated offset, as `compileForTooling` returns them
 */
export function toSourceOffset(
  segments: Segment[],
  offset: number,
  side: "start" | "end" = "start",
): number {
  // The last segment that starts at (for "start") or before the offset.
  let low = 0;
  let high = segments.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    const generated = segments[mid]![0];
    if (side === "start" ? generated <= offset : generated < offset) low = mid + 1;
    else high = mid;
  }
  if (low === 0) return side === "end" ? toSourceOffset(segments, offset) : 0;
  const [generated, source, length] = segments[low - 1]!;
  return source + Math.min(offset - generated, length);
}
