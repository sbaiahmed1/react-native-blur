/** Copies of a looping list that keep the screen covered through the whole loop, with enough above the top that both ends of the loop show the same rows. Four, one above, until the list is measured. */
export function loopListSets(
  height: number,
  top: number,
  cycle: number
): { above: number; total: number } {
  if (cycle <= 0) return { above: 1, total: 4 };
  const above = Math.max(1, Math.ceil(top / cycle));
  const below = Math.ceil((height - top) / cycle) + 1;
  return { above, total: above + below };
}
